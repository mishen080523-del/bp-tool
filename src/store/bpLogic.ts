import type { Item, JournalEntry, Phase, RoundRecord, Side, SideItems } from '../types';

/**
 * BP 状态机纯函数（BO3/BO5 大场规则，无 store 依赖，可单测）。
 *
 * 规则（火影武斗赛 BO3 真实规则）：
 *  - 【Ban】只有第 1 局 Ban（蓝1 → 红2 → 蓝1，共 4 个），
 *    这 4 个被 Ban 忍者在整场 BO3 永久不可选；第 2/3 局直接跳过 Ban 进入 Pick。
 *  - 【忍者池】全局共用：任何人选走/Ban 掉某忍者后，双方在整场都不可再选。
 *  - 【秘卷/通灵】双方各自独立池：自己选过的，本人大场后续小局不可再选，
 *    但对方仍可选用同一秘卷/通灵。盲选：本局双方各选完 3 个后才互相公开。
 *
 * 视图由「已完成小局流水 rounds」+「当前局草稿 journal」共同推导：
 *  - roundIndex = rounds.length（0 = 第 1 局）。
 *  - 累计池 = 已完成 rounds 的并集 ∪ 当前 journal 的并集。
 *  - 记录一局胜方时仅把当前 journal 快照进 rounds 并清空 journal，
 *    累计池随之自动累加，无需额外同步字段。
 */
export const BAN_ORDER: Side[] = ['blue', 'red', 'red', 'blue'];
export const PICK_ORDER: Side[] = ['blue', 'red', 'red', 'blue', 'blue', 'red'];
export const ALT_ORDER: Side[] = ['blue', 'red', 'blue', 'red', 'blue', 'red'];
export const BAN_TOTAL = BAN_ORDER.length; // 4
export const PICK_TOTAL = PICK_ORDER.length; // 6
export const ALT_TOTAL = ALT_ORDER.length; // 6

export const PHASE_LABEL: Record<Phase, string> = {
  ban: 'Ban 阶段',
  pick: 'Pick 阶段',
  scroll: '秘卷阶段',
  summon: '通灵阶段',
  done: 'BP 完成',
};

export interface BpView {
  phase: Phase;
  step: number; // 当前阶段第几步（0 起）
  total: number; // 当前阶段总步数
  currentSide: Side | null;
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
  /** 本局秘卷盲选是否已互相公开（双方各 3 选完） */
  scrollsRevealed: boolean;
  /** 本局通灵盲选是否已互相公开 */
  summonsRevealed: boolean;
  phaseLabel: string;
}

function bySide(entries: JournalEntry[]): SideItems {
  return {
    blue: entries.filter((e) => e.side === 'blue').map((e) => e.item),
    red: entries.filter((e) => e.side === 'red').map((e) => e.item),
  };
}

/** 由「已完成小局 rounds」+「当前局 journal」推导完整视图（纯函数）。 */
export function deriveView(journal: JournalEntry[], rounds: RoundRecord[]): BpView {
  const roundIndex = rounds.length;
  const hasBan = roundIndex === 0;

  const banEntries = journal.filter((e) => e.phase === 'ban');
  const pickEntries = journal.filter((e) => e.phase === 'pick');
  const scrollEntries = journal.filter((e) => e.phase === 'scroll');
  const summonEntries = journal.filter((e) => e.phase === 'summon');

  let phase: Phase;
  let step = 0;
  let total = 0;
  let currentSide: Side | null = null;

  if (hasBan && banEntries.length < BAN_TOTAL) {
    phase = 'ban';
    step = banEntries.length;
    total = BAN_TOTAL;
    currentSide = BAN_ORDER[step];
  } else if (pickEntries.length < PICK_TOTAL) {
    phase = 'pick';
    step = pickEntries.length;
    total = PICK_TOTAL;
    currentSide = PICK_ORDER[step];
  } else if (scrollEntries.length < ALT_TOTAL) {
    phase = 'scroll';
    step = scrollEntries.length;
    total = ALT_TOTAL;
    currentSide = ALT_ORDER[step];
  } else if (summonEntries.length < ALT_TOTAL) {
    phase = 'summon';
    step = summonEntries.length;
    total = ALT_TOTAL;
    currentSide = ALT_ORDER[step];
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
    currentSide,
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
    scrollsRevealed: scrollEntries.length >= ALT_TOTAL,
    summonsRevealed: summonEntries.length >= ALT_TOTAL,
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

/** 提交一步动作：校验阶段匹配 + 池内未占用，通过则返回新流水。 */
export function commitEntry(
  journal: JournalEntry[],
  rounds: RoundRecord[],
  phase: Phase,
  item: Item,
): JournalEntry[] | null {
  const view = deriveView(journal, rounds);
  if (view.phase !== phase || !view.currentSide) return null;
  if (usedIdsFor(view, phase, view.currentSide).has(item.id)) return null;
  return [...journal, { phase, side: view.currentSide, item }];
}
