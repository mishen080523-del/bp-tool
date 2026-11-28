import { create } from 'zustand';
import type { JournalEntry, Mode, RoundRecord } from '../types';
import type { BpUiState } from '../store/bpLogic';
import { bpUiOf, useBpStore } from '../store/bpStore';
import { useRoomStore } from '../store/roomStore';

/* =========================================================================
 * Ably 线上房间控制器
 *
 * 同步模型：
 *  - 每个房间对应一个 Ably channel：`naruto-bp:room:<6位房间码>`
 *  - 本地所有操作经 zustand store 订阅自动广播（action / room 事件），
 *    远端收到后写入本地 store；`applyingRemote` 标志防止回环广播
 *  - 新玩家加入（presence enter）或断线重连成功后，房主发布全量状态快照
 *    （full-state 事件），保证新加入方立即对齐 Ban/Pick/比分/赛制
 *  - Ably 自带断线自动重连；重连成功后重新进 presence 并重新同步
 *
 * 事件约定（对应原 src/lib/realtime.ts 的预留设计）：
 *   action     : { type: 'entry' | 'undo' | 'reset', entry? }
 *   room       : { mode, score, rounds }
 *   bp-ui      : { isBlueReady, isRedReady, scrollsRevealed, summonsRevealed }
 *   full-state : { journal, mode, score, rounds, bpUi }
 * ========================================================================= */

export const ROOM_EVENTS = {
  ACTION: 'action',
  ROOM: 'room',
  BP_UI: 'bp-ui',
  FULL_STATE: 'full-state',
} as const;

export type WireAction =
  | { type: 'entry'; entry: JournalEntry }
  | { type: 'undo' }
  | { type: 'reset' };

export interface WireRoom {
  mode: Mode;
  score: { blue: number; red: number };
  rounds: RoundRecord[];
}

export interface WireFullState extends WireRoom {
  journal: JournalEntry[];
  bpUi?: BpUiState;
}

export type ConnectionStatus = 'idle' | 'connecting' | 'connected' | 'error';

/* ---------- 纯函数（可单测） ---------- */

/** 6 位房间码字母表：去掉易混淆的 I/O/0/1 */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(): string {
  const chars = new Uint8Array(6);
  crypto.getRandomValues(chars);
  return Array.from(chars, (c) => CODE_ALPHABET[c % CODE_ALPHABET.length]).join('');
}

/** 归一化用户输入的房间码：去空格、转大写、过滤非法字符 */
export function normalizeRoomCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/\s+/g, '')
    .split('')
    .filter((c) => CODE_ALPHABET.includes(c))
    .join('')
    .slice(0, 6);
}

/** 流水 diff → 线上动作消息（供 store 订阅广播用） */
export function diffJournal(prev: JournalEntry[], next: JournalEntry[]): WireAction | null {
  if (next.length === prev.length + 1) return { type: 'entry', entry: next[next.length - 1] };
  if (next.length === prev.length - 1) return { type: 'undo' };
  if (prev.length > 0 && next.length === 0) return { type: 'reset' };
  return null;
}

/* ---------- 连接状态（供 UI 响应式读取） ---------- */

interface AblyRoomStatus {
  status: ConnectionStatus;
  error: string | null;
  roomCode: string | null;
  /** 我在房间中的角色：true = 房主（蓝方） */
  isHostInRoom: boolean;
  /** 对方是否在线 */
  peerOnline: boolean;
}

/** 连接状态 store（组件经 useAblyRoom() 读取；Node 测试可直接 getState/subscribe） */
export const useAblyRoomStore = create<AblyRoomStatus>()(() => ({
  status: 'idle',
  error: null,
  roomCode: null,
  isHostInRoom: false,
  peerOnline: false,
}));

const setStatus = (patch: Partial<AblyRoomStatus>) => useAblyRoomStore.setState(patch);

/* ---------- 模块级运行时状态 ---------- */

let ably: import('@ably/pubsub-device').PubSubClient | null = null;
let channel: import('@ably/pubsub-device').RealtimeChannel | null = null;
let myClientId = '';
/** 正在应用远端消息时置 true，抑制本地广播回环 */
let applyingRemote = false;
let initDone = false;

function getOrCreateClientId(): string {
  if (myClientId) return myClientId;
  try {
    // sessionStorage 按标签页隔离：同一浏览器开多个标签页联机时，房主/客机各自身份独立，
    // 避免共用 localStorage 的同一个 clientId 触发 Ably「单 clientId 并发上限」而互相挤下线。
    myClientId = sessionStorage.getItem('naruto-bp-ably-client-id') ?? '';
  } catch {
    myClientId = '';
  }
  if (!myClientId) {
    myClientId = crypto.randomUUID ? crypto.randomUUID() : `c-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    try {
      sessionStorage.setItem('naruto-bp-ably-client-id', myClientId);
    } catch {
      /* 忽略 */
    }
  }
  return myClientId;
}

/* ---------- 广播 ---------- */

/** 广播当前操作（Ban/Pick/秘卷/通灵/撤销/重置） */
export async function broadcastAction(action: WireAction): Promise<void> {
  if (!channel) return;
  try {
    await channel.publish(ROOM_EVENTS.ACTION, action);
  } catch (e) {
    console.warn('[ably] 广播 action 失败:', e);
  }
}

async function publishRoom(room: WireRoom): Promise<void> {
  if (!channel) return;
  try {
    await channel.publish(ROOM_EVENTS.ROOM, room);
  } catch (e) {
    console.warn('[ably] 广播 room 失败:', e);
  }
}

async function publishBpUi(bpUi: BpUiState): Promise<void> {
  if (!channel) return;
  try {
    await channel.publish(ROOM_EVENTS.BP_UI, bpUi);
  } catch (e) {
    console.warn('[ably] 广播 bp-ui 失败:', e);
  }
}

async function publishFullState(): Promise<void> {
  if (!channel) return;
  const bp = useBpStore.getState();
  const { journal } = bp;
  const { mode, score, rounds } = useRoomStore.getState();
  try {
    await channel.publish(ROOM_EVENTS.FULL_STATE, {
      journal,
      mode,
      score,
      rounds,
      bpUi: bpUiOf(bp),
    } satisfies WireFullState);
  } catch (e) {
    console.warn('[ably] 发布全量状态失败:', e);
  }
}

/* ---------- 远端消息应用 ---------- */

const actionListeners = new Set<(a: WireAction) => void>();

/** 监听对方的操作（内置处理器会先更新本地 Zustand store，随后回调附加监听器） */
export function onAction(callback: (action: WireAction) => void): () => void {
  actionListeners.add(callback);
  return () => actionListeners.delete(callback);
}

function applyWireAction(action: WireAction): void {
  applyingRemote = true;
  try {
    const bp = useBpStore.getState();
    if (action.type === 'entry') {
      bp.applyRemoteEntry(action.entry); // 与本地动作同等校验，防状态漂移
    } else if (action.type === 'undo') {
      bp.undo();
    } else {
      bp.reset();
    }
  } finally {
    applyingRemote = false;
  }
  actionListeners.forEach((cb) => {
    try {
      cb(action);
    } catch (e) {
      console.warn('[ably] action 监听器异常:', e);
    }
  });
}

function applyWireRoom(room: WireRoom): void {
  applyingRemote = true;
  try {
    useRoomStore.getState().hydrateRemote(room);
  } finally {
    applyingRemote = false;
  }
}

function applyWireBpUi(bpUi: BpUiState): void {
  applyingRemote = true;
  try {
    useBpStore.getState().applyRemoteUi(bpUi);
  } finally {
    applyingRemote = false;
  }
}

function applyWireFullState(fs: WireFullState): void {
  applyingRemote = true;
  try {
    if (Array.isArray(fs.journal)) useBpStore.getState().hydrate(fs.journal, fs.bpUi);
    useRoomStore.getState().hydrateRemote({
      mode: fs.mode,
      score: fs.score ?? { blue: 0, red: 0 },
      rounds: Array.isArray(fs.rounds) ? fs.rounds : [],
    });
  } finally {
    applyingRemote = false;
  }
}

/* ---------- 本地 → 线上：store 订阅自动广播 ---------- */

/** 注册本地 store → 线上广播的订阅（幂等；React 经 useAblyRoom() 触发，Node 测试可直接调用） */
export function initAblyRoom(): void {
  if (initDone) return;
  initDone = true;

  // BP 流水变化 → diff 成 action 消息广播
  useBpStore.subscribe((s, prev) => {
    if (applyingRemote || !channel) return;
    if (s.journal === prev.journal) return;
    const msg = diffJournal(prev.journal, s.journal);
    if (msg) void broadcastAction(msg);
    else void publishFullState(); // 异常差异兜底：全量同步
  });

  // 房间状态变化 → 全量快照广播（体量小，简单可靠）
  useRoomStore.subscribe((s, prev) => {
    if (applyingRemote || !channel || s === prev) return;
    void publishRoom({ mode: s.mode, score: s.score, rounds: s.rounds });
  });

  // 盲选就绪/公开 UI 态变化 → 全量快照广播（双方各自锁死与公开状态需实时同步）
  useBpStore.subscribe((s, prev) => {
    if (applyingRemote || !channel) return;
    if (
      s.isBlueReady === prev.isBlueReady &&
      s.isRedReady === prev.isRedReady &&
      s.scrollsRevealed === prev.scrollsRevealed &&
      s.summonsRevealed === prev.summonsRevealed
    ) {
      return;
    }
    void publishBpUi(bpUiOf(s));
  });
}

/* ---------- 加入 / 离开房间 ---------- */

async function connectAndJoin(code: string, role: 'host' | 'client'): Promise<boolean> {
  // GitHub Pages 读不到 .env，Ably Key 直接硬编码（部署后无需环境变量）
  const key = 'WvoKbA.6x-slQ:l38JNWJsfmwEYMf0kwPl62fV69bmDi_4bm4YVyyTHeQ';

  setStatus({ status: 'connecting', error: null });
  try {
    // MAU 计费账户要求使用 @ably/pubsub-device（v3，工厂 createClient），
    // 兼容 CJS 互操作时挂在 default 上的情况
    const mod = (await import('@ably/pubsub-device')) as {
      createClient?: (opts: {
        key: string;
        clientId: string;
      }) => import('@ably/pubsub-device').PubSubClient;
      default?: {
        createClient?: (opts: {
          key: string;
          clientId: string;
        }) => import('@ably/pubsub-device').PubSubClient;
      };
    };
    const createClient = mod.createClient ?? mod.default?.createClient;
    if (!createClient) throw new Error('无法加载 Ably SDK');
    ably = createClient({ key, clientId: getOrCreateClientId() });
    channel = ably.channels.get(`naruto-bp:room:${code}`);
    await channel.attach();

    registerMessageHandlers();
    registerPresenceHandlers(role);

    await channel.presence.enter({ role });
    useRoomStore.getState().setRole(role === 'host'); // 房主=蓝方，客机=红方

    const members = await channel.presence.get();
    setStatus({
      status: 'connected',
      error: null,
      roomCode: code,
      isHostInRoom: role === 'host',
      peerOnline: members.some((m) => m.clientId !== myClientId),
    });

    // 房主兜底：任何时刻自己在线上，就广播全量状态（新客机加入后立刻对齐）
    if (role === 'host') void publishFullState();
    return true;
  } catch (e) {
    cleanupConnection();
    setStatus({
      status: 'error',
      error: `连接失败：${e instanceof Error ? e.message : String(e)}`,
    });
    return false;
  }
}

function registerMessageHandlers(): void {
  if (!channel) return;
  channel.subscribe(ROOM_EVENTS.ACTION, (msg) => applyWireAction(msg.data as WireAction));
  channel.subscribe(ROOM_EVENTS.ROOM, (msg) => applyWireRoom(msg.data as WireRoom));
  channel.subscribe(ROOM_EVENTS.BP_UI, (msg) => applyWireBpUi(msg.data as BpUiState));
  channel.subscribe(ROOM_EVENTS.FULL_STATE, (msg) => applyWireFullState(msg.data as WireFullState));
}

function registerPresenceHandlers(role: 'host' | 'client'): void {
  if (!channel || !ably) return;

  // 新玩家加入 → 房主发送全量状态快照
  channel.presence.subscribe('enter', (member) => {
    if (member.clientId === myClientId) return;
    setStatus({ peerOnline: true });
    if (role === 'host') void publishFullState();
  });

  // 对方离开
  channel.presence.subscribe('leave', (member) => {
    if (member.clientId === myClientId) return;
    setStatus({ peerOnline: false });
  });

  // 断线重连（Ably 自动重连；恢复后重新进 presence 并重新同步）
  ably.connection.on((stateChange) => {
    const cur = stateChange.current;
    if (cur === 'connected' && stateChange.previous !== 'connecting' && stateChange.previous !== 'initialized') {
      void (async () => {
        try {
          await channel?.presence.enter({ role });
          const members = await channel?.presence.get();
          setStatus({ peerOnline: Boolean(members?.some((m) => m.clientId !== myClientId)) });
          if (role === 'host') void publishFullState();
        } catch (e) {
          console.warn('[ably] 重连后 presence 恢复失败:', e);
        }
      })();
    }
    if (cur === 'disconnected' || cur === 'suspended') {
      setStatus({ peerOnline: false });
    }
  });
}

function cleanupConnection(): void {
  try {
    ably?.close();
  } catch {
    /* 忽略 */
  }
  ably = null;
  channel = null;
}

/** 房主（蓝方）：创建房间，返回 6 位房间码；失败返回 null */
export async function createRoom(): Promise<string | null> {
  const code = generateRoomCode();
  const ok = await connectAndJoin(code, 'host');
  return ok ? code : null;
}

/** 客机（红方）：输入房间码加入 */
export async function joinRoom(rawCode: string): Promise<boolean> {
  const code = normalizeRoomCode(rawCode);
  if (code.length !== 6) {
    setStatus({ status: 'error', error: '房间码须为 6 位（字母/数字，不含 I/O/0/1）' });
    return false;
  }
  return connectAndJoin(code, 'client');
}

/** 离开房间（双方身份保留，退回本地单机模式） */
export function leaveRoom(): void {
  void (async () => {
    try {
      if (channel) await channel.presence.leave();
    } catch {
      /* 忽略 */
    }
    cleanupConnection();
    setStatus({ status: 'idle', error: null, roomCode: null, isHostInRoom: false, peerOnline: false });
  })();
}

/**
 * React Hook：返回线上房间连接状态，并在首次使用时注册 store 订阅。
 * （组件中直接 useAblyRoom() 即可，订阅注册是幂等的）
 */
export function useAblyRoom(): AblyRoomStatus {
  initAblyRoom();
  return useAblyRoomStore();
}
