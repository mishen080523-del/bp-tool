import type { Item, JournalEntry, Phase, RoundRecord, Side, SideItems } from '../types';

/**
 * BP 状态机纯函数（BO3/BO5 大场规则，无 store 依赖，可单测）。
 *
 * 规则（火影武斗赛 BO3 真实规则）：
 *  - 【Ban】只有第 1 局 Ban（蓝1 → 红2 → 蓝1，共 4 个），
 *    这 4 个被 Ban 忍者在整场 BO3 永久不可选；第 2/3 局直接跳过 Ban 进入 Pick。
 *  - 【忍者池】全局共用：任何人选走/Ban 掉某忍者后，双方在整场都不可再选。
 *  - 【秘卷/通灵】双方各自独立池：自己选过的，本人大场后续小局不可再选，
 *    但对方仍可选用同一秘卷/通灵。盲选：双方各自独立选满 3 个，双方都点击
 *    “准备就绪”后才互相公开（对方未就绪前，其面板一律显示为隐藏）。
 *
 * 视图由「已完成小局流水 rounds」+「当前局草稿 journal」+「盲选就绪/公开 UI 态」共同推导。
 *  - roundIndex = rounds.length（0 = 第 1 局）。
 *  - 累计池 = 已完成 rounds 的并集 ∪ 当前 journal 的并集。
 *  - 记录一局胜方时仅把当前 journal 快照进 rounds 并清空 journal，
 *    累计池随之自动累加，无需额外同步字段。
 */

/**
 * 【绝对回合制】Ban/Pick 的当前回合方由固定顺序表按「已完成步数 step」严格推导，
 * 同一方连选时顺序表中会出现连续的同一 side（如红方连选 2 个），此时 currentTurn
 * 保持不变，绝不按「上一步是谁 → 下一步切给对方」交替切换。
 */
export const BAN_ORDER: Side[] = ['blue', 'red', 'red', 'blue'];
export const PICK_ORDER: Side[] = ['blue', 'red', 'red', 'blue', 'blue', 'red'];
/** 盲选阶段双方各选 3 个（蓝/红各自独立，不再轮流） */
export const ALT_ORDER: Side[] = ['blue', 'red', 'blue', 'red', 'blue', 'red'];
export const BAN_TOTAL = BAN_ORDER.length; // 4
export const PICK_TOTAL = PICK_ORDER.length; // 6
export const ALT_TOTAL = ALT_ORDER.length; // 6（双方各 3）
export const ALT_PER_SIDE = ALT_TOTAL / 2; // 3

export const PHASE_LABEL: Record<Phase, string> = {
  ban: 'Ban 阶段',
  pick: 'Pick 阶段',
  scroll: '秘卷阶段',
  summon: '通灵阶段',
  done: 'BP 完成',
};

/**
 * 盲选相关的 UI 态（随当前小局变化，需随全量状态一起同步）：
 *  - isBlueReady / isRedReady：双方各自是否已点“准备就绪”（锁死己方选择）。
 *  - scrollsRevealed / summonsRevealed：该阶段是否已双向公开（双方都就绪后才变 true）。
 */
export interface BpUiState {
  isBlueReady: boolean;
  isRedReady: boolean;
  scrollsRevealed: boolean;
  summonsRevealed: boolean;
}

export const DEFAULT_UI_STATE: BpUiState = {
  isBlueReady: false,
  isRedReady: false,
  scrollsRevealed: false,
  summonsRevealed: false,
};

export interface BpView {
  phase: Phase;
  step: number; // 当前阶段第几步（0 起）
  total: number; // 当前阶段总步数
  /** 当前回合方（currentTurn）：顺序回合（ban/pick）的唯一行动方；盲选阶段为 null。
   *  由 BAN_ORDER / PICK_ORDER[step] 严格推导，连选时保持不变，绝不按上一步交替。 */
  currentTurn: Side | null;
  /** 当前局（本局草稿）的 Ban/Pick/秘卷/通灵 */
  bans: SideItems;
  picks: SideItems;
  scrolls: SideItems;
  summons: SideItems;
  /** 整场被 Ban 的忍者 id（全局，第 1 局确定） */
  bannedNinjaIds: Set<string>;
  /** 整场已被选走的忍者 id（全局共用池） */
  pickedNinjaIds: Set<string>;
  /** 忍者池已占用 id（ban ∪ pick，全局共用） */
  usedNinjaIds: Set<string>;
  /** 蓝/红各自已用秘卷 id（独立池，整场累计） */
  blueUsedScrollIds: Set<string>;
  redUsedScrollIds: Set<string>;
  blueUsedSummonIds: Set<string>;
  redUsedSummonIds: Set<string>;
  isDone: boolean;
  /** 当前是第几局（0 = 第 1 局，1 = 第 2 局…） */
  roundIndex: number;
  /** 本局是否包含 Ban 阶段（仅第 1 局） */
  hasBan: boolean;
  /** 本局秘卷盲选是否已互相公开（双方各 3 选完且都 Ready） */
  scrollsRevealed: boolean;
  /** 本局通灵盲选是否已互相公开 */
  summonsRevealed: boolean;
  /** 蓝方是否已就绪（锁死） */
  isBlueReady: boolean;
  /** 红方是否已就绪（锁死） */
  isRedReady: boolean;
  phaseLabel: string;
}

function bySide(entries: JournalEntry[]): SideItems {
  return {
    blue: entries.filter((e) => e.side === 'blue').map((e) => e.item),
    red: entries.filter((e) => e.side === 'red').map((e) => e.item),
  };
}

/** 仅按流水条目数推导的「客观阶段」，用于提交/校验（与盲选 UI 态无关）。 */
function entryPhase(journal: JournalEntry[], rounds: RoundRecord[]): Phase {
  const roundIndex = rounds.length;
  const hasBan = roundIndex === 0;
  const banN = journal.filter((e) => e.phase === 'ban').length;
  const pickN = journal.filter((e) => e.phase === 'pick').length;
  const scrollN = journal.filter((e) => e.phase === 'scroll').length;
  const summonN = journal.filter((e) => e.phase === 'summon').length;
  if (hasBan && banN < BAN_TOTAL) return 'ban';
  if (pickN < PICK_TOTAL) return 'pick';
  if (scrollN < ALT_TOTAL) return 'scroll';
  if (summonN < ALT_TOTAL) return 'summon';
  return 'done';
}

/** 由「已完成小局 rounds」+「当前局 journal」+「盲选 UI 态」推导完整视图（纯函数）。 */
export function deriveView(
  journal: JournalEntry[],
  rounds: RoundRecord[],
  ui: BpUiState = DEFAULT_UI_STATE,
): BpView {
  const roundIndex = rounds.length;
  const hasBan = roundIndex === 0;

  const banEntries = journal.filter((e) => e.phase === 'ban');
  const pickEntries = journal.filter((e) => e.phase === 'pick');
  const scrollEntries = journal.filter((e) => e.phase === 'scroll');
  const summonEntries = journal.filter((e) => e.phase === 'summon');

  let phase: Phase;
  let step = 0;
  let total = 0;
  let currentTurn: Side | null = null;

  if (hasBan && banEntries.length < BAN_TOTAL) {
    phase = 'ban';
    step = banEntries.length;
    total = BAN_TOTAL;
    currentTurn = BAN_ORDER[step];
  } else if (pickEntries.length < PICK_TOTAL) {
    phase = 'pick';
    step = pickEntries.length;
    total = PICK_TOTAL;
    currentTurn = PICK_ORDER[step];
  } else if (scrollEntries.length < ALT_TOTAL || !ui.scrollsRevealed) {
    // 秘卷盲选：双方各自独立选 3 个；双方都 Ready 前停留在此阶段（互不可见）
    phase = 'scroll';
    step = scrollEntries.length;
    total = ALT_TOTAL;
    currentTurn = null;
  } else if (summonEntries.length < ALT_TOTAL || !ui.summonsRevealed) {
    phase = 'summon';
    step = summonEntries.length;
    total = ALT_TOTAL;
    currentTurn = null;
  } else {
    phase = 'done';
  }

  const bannedNinjaIds = new Set<string>();
  const pickedNinjaIds = new Set<string>();
  const blueUsedScrollIds = new Set<string>();
  const redUsedScrollIds = new Set<string>();
  const blueUsedSummonIds = new Set<string>();
  const redUsedSummonIds = new Set<string>();

  for (const r of rounds) {
    for (const it of r.bans.blue) bannedNinjaIds.add(it.id);
    for (const it of r.bans.red) bannedNinjaIds.add(it.id);
    for (const it of r.picks.blue) pickedNinjaIds.add(it.id);
    for (const it of r.picks.red) pickedNinjaIds.add(it.id);
    for (const it of r.scrolls.blue) blueUsedScrollIds.add(it.id);
    for (const it of r.scrolls.red) redUsedScrollIds.add(it.id);
    for (const it of r.summons.blue) blueUsedSummonIds.add(it.id);
    for (const it of r.summons.red) redUsedSummonIds.add(it.id);
  }

  for (const e of banEntries) bannedNinjaIds.add(e.item.id);
  for (const e of pickEntries) pickedNinjaIds.add(e.item.id);
  for (const e of scrollEntries) (e.side === 'blue' ? blueUsedScrollIds : redUsedScrollIds).add(e.item.id);
  for (const e of summonEntries) (e.side === 'blue' ? blueUsedSummonIds : redUsedSummonIds).add(e.item.id);

  return {
    phase,
    step,
    total,
    currentTurn,
    bans: bySide(banEntries),
    picks: bySide(pickEntries),
    scrolls: bySide(scrollEntries),
    summons: bySide(summonEntries),
    bannedNinjaIds,
    pickedNinjaIds,
    usedNinjaIds: new Set([...bannedNinjaIds, ...pickedNinjaIds]),
    blueUsedScrollIds,
    redUsedScrollIds,
    blueUsedSummonIds,
    redUsedSummonIds,
    isDone: phase === 'done',
    roundIndex,
    hasBan,
    scrollsRevealed: ui.scrollsRevealed,
    summonsRevealed: ui.summonsRevealed,
    isBlueReady: ui.isBlueReady,
    isRedReady: ui.isRedReady,
    phaseLabel: PHASE_LABEL[phase],
  };
}

/** 当前阶段 + 当前行动方，用于去重校验时应查看哪一个池。 */
export function usedIdsFor(view: BpView, phase: Phase, side: Side): Set<string> {
  switch (phase) {
    case 'ban':
    case 'pick':
      return view.usedNinjaIds;
    case 'scroll':
      return side === 'blue' ? view.blueUsedScrollIds : view.redUsedScrollIds;
    case 'summon':
      return side === 'blue' ? view.blueUsedSummonIds : view.redUsedSummonIds;
    default:
      return new Set();
  }
}

/**
 * 提交一步「顺序回合」动作（ban/pick）：忍者全局唯一，受当前回合方（currentTurn）限制。
 *
 * 绝对回合制：入池归属**死死盯住 currentTurn**，绝不读取上一步/交替推演。
 *  - 调用方传入的 side 仅作为「该方是否有权在本回合行动」的校验（side 必须 === currentTurn，否则拒绝）；
 *  - 真正写入 journal 的 side 一律取 `view.currentTurn`，从源头杜绝「红方连选第 2 个却写进蓝方」的串台。
 *  - currentTurn 由固定顺序表 BAN_ORDER / PICK_ORDER[step] 推导：同一方连选时 currentTurn 保持不变，
 *    只有该方选满顺序表规定的连续数量后，currentTurn 才会切给对方。
 */
export function commitEntry(
  journal: JournalEntry[],
  rounds: RoundRecord[],
  phase: 'ban' | 'pick',
  side: Side,
  item: Item,
): JournalEntry[] | null {
  const view = deriveView(journal, rounds);
  if (view.phase !== phase || view.currentTurn !== side) return null;
  if (usedIdsFor(view, phase, view.currentTurn).has(item.id)) return null;
  return [...journal, { phase, side: view.currentTurn, item }];
}

/**
 * 提交一步「盲选」动作（scroll/summon）：由调用方显式指定己方 side。
 * 校验：阶段匹配 + 该方尚未选满 3 个 + 该方独立池内未占用。
 */
export function commitAltEntry(
  journal: JournalEntry[],
  rounds: RoundRecord[],
  phase: 'scroll' | 'summon',
  side: Side,
  item: Item,
): JournalEntry[] | null {
  if (entryPhase(journal, rounds) !== phase) return null;
  const entries = journal.filter((e) => e.phase === phase);
  if (entries.filter((e) => e.side === side).length >= ALT_PER_SIDE) return null;
  const view = deriveView(journal, rounds);
  if (usedIdsFor(view, phase, side).has(item.id)) return null;
  return [...journal, { phase, side, item }];
}
