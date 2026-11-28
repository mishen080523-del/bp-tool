/**
 * Ably 双端联调测试 worker（由 scripts/test-ably.mjs 打包并派生出 房主/客机 两个进程）。
 *
 * 用真实 Ably 服务验证 useAblyRoom 的完整同步链路：
 *   1. 房主创建房间 → 6 位房间码
 *   2. 客机凭码加入 → 房主 presence 检测到新玩家 → 自动下发全量状态快照
 *   3. 双向动作同步（ban → 对方收到）
 *   4. undo 同步
 * 进程退出码 0=通过；stdout 打印 CODE=xxx / HOST_OK / CLIENT_OK 等标记供编排脚本解析。
 */
import { useBpStore } from '../src/store/bpStore';
import { useRoomStore } from '../src/store/roomStore';
import { createRoom, initAblyRoom, joinRoom, useAblyRoomStore } from '../src/hooks/useAblyRoom';
import type { Ninja } from '../src/types';

const role = process.argv[2] as 'host' | 'client';
const roomCodeArg = process.argv[3] ?? '';

const NINJA = (i: number): Ninja => ({
  id: `itest-${i}`,
  name: `测试忍者${i}`,
  outfit: '',
  rank: 'A',
  rare: false,
  avatar: `/img/ninjas/itest-${i}.webp`,
});

let passed = 0;
const mark = (ok: boolean, label: string) => {
  console.log(`${ok ? '✓' : '✗'} [${role}] ${label}`);
  if (ok) passed++;
};

async function waitFor(cond: () => boolean, label: string, timeoutMs = 15000): Promise<boolean> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (cond()) {
      mark(true, label);
      return true;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  mark(false, `${label}（超时）`);
  return false;
}

async function hostFlow(): Promise<number> {
  // 1. 预置本地状态（进入房间前的历史状态）
  useBpStore.getState().ban('blue', NINJA(1)); // 蓝方第1ban
  useBpStore.getState().ban('red', NINJA(2)); // 红方第1ban
  useRoomStore.setState({ mode: 'BO5', score: { blue: 1, red: 0 } });

  // 2. 创建房间
  const roomCode = await createRoom();
  if (!roomCode) {
    mark(false, '创建房间失败');
    return 1;
  }
  console.log(`CODE=${roomCode}`);
  mark(true, `创建房间 ${roomCode}`);

  // 3. 等待客机加入（presence enter）
  const joined = await waitFor(() => useAblyRoomStore.getState().peerOnline, '检测到客机加入');
  if (!joined) return 1;

  // 4. 客机加入后，房主再执行一步操作（应实时广播给客机）
  await new Promise((r) => setTimeout(r, 800)); // 留出全量快照下发时间
  useBpStore.getState().ban('red', NINJA(3)); // 红方第2ban

  // 5. 等待客机的操作到达（第4个 ban，由客机发起）
  const gotClientAction = await waitFor(
    () => useBpStore.getState().journal.length === 4,
    '收到客机的 ban 动作',
  );
  if (!gotClientAction) return 1;

  // 6. 房主撤销一步 → 客机应同步收到 undo
  useBpStore.getState().undo();
  await new Promise((r) => setTimeout(r, 1000)); // 等待消息送达
  mark(true, '房主撤销一步');

  console.log(passed >= 4 ? 'HOST_OK' : 'HOST_FAIL');
  return passed >= 4 ? 0 : 1;
}

async function clientFlow(): Promise<number> {
  // 1. 凭码加入
  const joined = await joinRoom(roomCodeArg);
  if (!joined) {
    mark(false, '加入房间失败');
    return 1;
  }
  mark(true, `凭码加入房间 ${roomCodeArg}`);

  // 2. 全量状态快照：流水2个ban + BO5 + 比分1:0
  const synced = await waitFor(() => {
    const bp = useBpStore.getState();
    const rm = useRoomStore.getState();
    return bp.journal.length === 2 && rm.mode === 'BO5' && rm.score.blue === 1 && rm.score.red === 0;
  }, '收到房主全量状态快照（journal/mode/score 对齐）');
  if (!synced) return 1;

  // 3. 房主的第3个 ban 实时到达
  const gotHostAction = await waitFor(
    () => useBpStore.getState().journal.length === 3,
    '收到房主的 ban 动作',
  );
  if (!gotHostAction) return 1;

  // 4. 客机发起第4个 ban → 广播给房主
  useBpStore.getState().ban('blue', NINJA(4));
  mark(true, '客机执行 ban 并广播');

  // 5. 房主的 undo 到达 → 流水回落
  const gotUndo = await waitFor(
    () => useBpStore.getState().journal.length === 3,
    '收到房主的 undo',
  );
  if (!gotUndo) return 1;

  console.log(passed >= 5 ? 'CLIENT_OK' : 'CLIENT_FAIL');
  return passed >= 5 ? 0 : 1;
}

initAblyRoom(); // Node 环境无 React，手动注册本地→线上广播订阅
const code = role === 'host' ? await hostFlow() : await clientFlow();
process.exit(code);
