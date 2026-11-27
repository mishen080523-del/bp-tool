import { create } from 'zustand';
import type { Item, JournalEntry, Ninja, Phase, Scroll, Side, SideItems, Summon } from '../types';
import { ninjaToItem, scrollToItem, summonToItem } from '../types';

/**
 * BP 状态机（严格规则）
 *  - Ban  ：蓝1 → 红2 → 蓝1          （共 4 个）
 *  - Pick ：蓝1 → 红2 → 蓝2 → 红1    （共 6 个）
 *  - 秘卷/通灵：蓝红交替，各 3 个    （共 6 步）
 *  - 已 Ban / 已选 的不可重复点击（忍者池全局去重，秘卷/通灵各自去重）
 *
 * 所有状态由 journal（动作流水）唯一推导，undo 即弹出末条。
 */
export const BAN_ORDER: Side[] = ['blue', 'red', 'red', 'blue'];
export const PICK_ORDER: Side[] = ['blue', 'red', 'red', 'blue', 'blue', 'red'];
export const ALT_ORDER: Side[] = ['blue', 'red', 'blue', 'red', 'blue', 'red'];
export const BAN_TOTAL = BAN_ORDER.length; // 4
export const PICK_TOTAL = PICK_ORDER.length; // 6
export const ALT_TOTAL = ALT_ORDER.length; // 6

export interface BpView {
  phase: Phase;
  step: number; // 当前阶段第几步（0 起）
  total: number; // 当前阶段总步数
  currentSide: Side | null;
  bans: SideItems;
  picks: SideItems;
  scrolls: SideItems;
  summons: SideItems;
  /** 忍者池已占用 id（ban+pick 共用池） */
  usedNinjaIds: Set<string>;
  usedScrollIds: Set<string>;
  usedSummonIds: Set<string>;
  isDone: boolean;
  picksComplete: boolean;
  /** 当前阶段描述，如「Ban 阶段」 */
  phaseLabel: string;
}

export const PHASE_LABEL: Record<Phase, string> = {
  ban: 'Ban 阶段',
  pick: 'Pick 阶段',
  scroll: '秘卷阶段',
  summon: '通灵阶段',
  done: 'BP 完成',
};

function bySide(entries: JournalEntry[]): SideItems {
  return {
    blue: entries.filter((e) => e.side === 'blue').map((e) => e.item),
    red: entries.filter((e) => e.side === 'red').map((e) => e.item),
  };
}

/**
 * 由动作流水推导出完整 BP 视图（纯函数）。
 *
 * ⚠️ 结果按 journal 的引用缓存：React 18/19 的 useSyncExternalStore 要求
 * getSnapshot 对相同输入返回「同一引用」，否则每次快照都不相等 → 无限重渲染。
 * journal 在 store 中是不可变更新的（每次动作生成新数组引用），
 * 因此以引用为缓存键是安全的：引用不变 → 内容必不变。
 */
let _cachedJournal: JournalEntry[] | null = null;
let _cachedView: BpView | null = null;

export function deriveView(journal: JournalEntry[]): BpView {
  if (journal === _cachedJournal && _cachedView) return _cachedView;
  _cachedJournal = journal;
  _cachedView = computeView(journal);
  return _cachedView;
}

function computeView(journal: JournalEntry[]): BpView {
  const banEntries = journal.filter((e) => e.phase === 'ban');
  const pickEntries = journal.filter((e) => e.phase === 'pick');
  const scrollEntries = journal.filter((e) => e.phase === 'scroll');
  const summonEntries = journal.filter((e) => e.phase === 'summon');

  let phase: Phase;
  let step = 0;
  let total = 0;
  let currentSide: Side | null = null;

  if (banEntries.length < BAN_TOTAL) {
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

  const bans = bySide(banEntries);
  const picks = bySide(pickEntries);
  const scrolls = bySide(scrollEntries);
  const summons = bySide(summonEntries);

  return {
    phase,
    step,
    total,
    currentSide,
    bans,
    picks,
    scrolls,
    summons,
    usedNinjaIds: new Set([...banEntries, ...pickEntries].map((e) => e.item.id)),
    usedScrollIds: new Set(scrollEntries.map((e) => e.item.id)),
    usedSummonIds: new Set(summonEntries.map((e) => e.item.id)),
    isDone: phase === 'done',
    picksComplete: pickEntries.length >= PICK_TOTAL,
    phaseLabel: PHASE_LABEL[phase],
  };
}

interface BpStore {
  journal: JournalEntry[];
  ban: (n: Ninja) => void;
  pick: (n: Ninja) => void;
  selectScroll: (s: Scroll) => void;
  selectSummon: (s: Summon) => void;
  undo: () => void;
  /** 仅清空 BP（不影响比分） */
  reset: () => void;
  /** 远端全量快照：整体替换流水 */
  hydrate: (journal: JournalEntry[]) => void;
  /** 远端单步动作：与本地动作同等校验（阶段/轮次方/去重）后写入 */
  applyRemoteEntry: (entry: JournalEntry) => void;
}

/** 提交一步动作：校验阶段匹配 + 未占用，通过则写入流水 */
function commit(
  journal: JournalEntry[],
  phase: Phase,
  item: Item,
  usedIds: Set<string>,
): JournalEntry[] | null {
  const view = deriveView(journal);
  if (view.phase !== phase || !view.currentSide) return null;
  if (usedIds.has(item.id)) return null;
  return [...journal, { phase, side: view.currentSide, item }];
}

export const useBpStore = create<BpStore>()((set) => ({
  journal: [],

  ban: (n) =>
    set((s) => {
      const view = deriveView(s.journal);
      const next = commit(s.journal, 'ban', ninjaToItem(n), view.usedNinjaIds);
      return next ? { journal: next } : s;
    }),

  pick: (n) =>
    set((s) => {
      const view = deriveView(s.journal);
      const next = commit(s.journal, 'pick', ninjaToItem(n), view.usedNinjaIds);
      return next ? { journal: next } : s;
    }),

  selectScroll: (sc) =>
    set((s) => {
      const view = deriveView(s.journal);
      const next = commit(s.journal, 'scroll', scrollToItem(sc), view.usedScrollIds);
      return next ? { journal: next } : s;
    }),

  selectSummon: (sm) =>
    set((s) => {
      const view = deriveView(s.journal);
      const next = commit(s.journal, 'summon', summonToItem(sm), view.usedSummonIds);
      return next ? { journal: next } : s;
    }),

  undo: () => set((s) => (s.journal.length ? { journal: s.journal.slice(0, -1) } : s)),

  reset: () => set({ journal: [] }),

  hydrate: (journal) => set({ journal }),

  applyRemoteEntry: (entry) =>
    set((s) => {
      const view = deriveView(s.journal);
      // 阶段与轮次方必须与本地推导一致，防止两端状态漂移
      if (view.phase !== entry.phase || view.currentSide !== entry.side) return s;
      const used =
        entry.item.kind === 'ninja'
          ? view.usedNinjaIds
          : entry.item.kind === 'scroll'
            ? view.usedScrollIds
            : view.usedSummonIds;
      const next = commit(s.journal, entry.phase, entry.item, used);
      return next ? { journal: next } : s;
    }),
}));

/** 组件侧使用的派生视图 selector */
export function useBpView(): BpView {
  return useBpStore((s) => deriveView(s.journal));
}
