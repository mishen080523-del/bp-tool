import { useMemo } from 'react';
import { create } from 'zustand';
import type { JournalEntry, Ninja, Scroll, Side, Summon } from '../types';
import { ninjaToItem, scrollToItem, summonToItem } from '../types';
import {
  commitAltEntry,
  commitEntry,
  deriveView,
  type BpUiState,
  type BpView,
  ALT_PER_SIDE,
} from './bpLogic';
import { useRoomStore } from './roomStore';

/**
 * BP 状态机 store：保存「当前局草稿 journal」+「盲选就绪/公开 UI 态」。
 * 大场累计池（Ban/已选忍者/各自秘卷通灵）由 bpLogic.deriveView(journal, rounds, ui)
 * 从 roomStore.rounds（已完成小局）与 journal 联合推导，无需重复存储、天然可同步。
 */
interface BpStore {
  journal: JournalEntry[];
  isBlueReady: boolean;
  isRedReady: boolean;
  scrollsRevealed: boolean;
  summonsRevealed: boolean;
  /** 顺序回合（ban/pick）：side 必须等于当前回合方，否则拒绝 */
  ban: (side: Side, n: Ninja) => void;
  pick: (side: Side, n: Ninja) => void;
  /** 盲选：由本地用户（side）选择秘卷/通灵，只改己方数据，绝不改对方 */
  selectScroll: (side: Side, s: Scroll) => void;
  selectSummon: (side: Side, s: Summon) => void;
  /** 点击「准备就绪」：锁死己方选择；双方都就绪后公开该阶段 */
  setReady: (side: Side) => void;
  undo: () => void;
  /** 清空当前局 BP（保留比分与大场累计池） */
  reset: () => void;
  /** 远端全量快照：整体替换当前局流水与盲选 UI 态 */
  hydrate: (journal: JournalEntry[], ui?: BpUiState) => void;
  /** 远端单步动作：与本地动作同等校验（阶段/轮次方/去重）后写入 */
  applyRemoteEntry: (entry: JournalEntry) => void;
  /** 远端盲选 UI 态快照（就绪/公开） */
  applyRemoteUi: (ui: BpUiState) => void;
}

/** 读取当前已完成小局（用于校验与推导，避免 store 内重复缓存累计池） */
const currentRounds = () => useRoomStore.getState().rounds;

/** 从 store 快照拼出盲选 UI 态（供 deriveView / 同步复用） */
export function bpUiOf(s: Pick<BpStore, 'isBlueReady' | 'isRedReady' | 'scrollsRevealed' | 'summonsRevealed'>): BpUiState {
  return {
    isBlueReady: s.isBlueReady,
    isRedReady: s.isRedReady,
    scrollsRevealed: s.scrollsRevealed,
    summonsRevealed: s.summonsRevealed,
  };
}

export const useBpStore = create<BpStore>()((set) => ({
  journal: [],
  isBlueReady: false,
  isRedReady: false,
  scrollsRevealed: false,
  summonsRevealed: false,

  ban: (side, n) =>
    set((s) => {
      const next = commitEntry(s.journal, currentRounds(), 'ban', side, ninjaToItem(n));
      return next ? { journal: next } : s;
    }),

  pick: (side, n) =>
    set((s) => {
      const next = commitEntry(s.journal, currentRounds(), 'pick', side, ninjaToItem(n));
      return next ? { journal: next } : s;
    }),

  selectScroll: (side, sc) =>
    set((s) => {
      // 已就绪（锁死）或已公开后，不再允许修改己方选择
      if ((side === 'blue' && s.isBlueReady) || (side === 'red' && s.isRedReady)) return s;
      if (s.scrollsRevealed) return s;
      const next = commitAltEntry(s.journal, currentRounds(), 'scroll', side, scrollToItem(sc));
      return next ? { journal: next } : s;
    }),

  selectSummon: (side, sm) =>
    set((s) => {
      if ((side === 'blue' && s.isBlueReady) || (side === 'red' && s.isRedReady)) return s;
      if (s.summonsRevealed) return s;
      const next = commitAltEntry(s.journal, currentRounds(), 'summon', side, summonToItem(sm));
      return next ? { journal: next } : s;
    }),

  setReady: (side) =>
    set((s) => {
      const rounds = currentRounds();
      const view = deriveView(s.journal, rounds, bpUiOf(s));
      if (view.phase !== 'scroll' && view.phase !== 'summon') return s;

      const entries = s.journal.filter((e) => e.phase === view.phase);
      if (entries.filter((e) => e.side === side).length < ALT_PER_SIDE) return s;

      const isBlueReady = side === 'blue' ? true : s.isBlueReady;
      const isRedReady = side === 'red' ? true : s.isRedReady;

      // 双方都就绪 → 公开该阶段，并复位就绪位供下一阶段（盲选）继续使用
      if (isBlueReady && isRedReady) {
        if (view.phase === 'scroll') {
          return { isBlueReady: false, isRedReady: false, scrollsRevealed: true };
        }
        return { isBlueReady: false, isRedReady: false, summonsRevealed: true };
      }

      return { isBlueReady, isRedReady };
    }),

  undo: () =>
    set((s) => {
      if (!s.journal.length) return s;
      const journal = s.journal.slice(0, -1);
      return {
        journal,
        isBlueReady: false,
        isRedReady: false,
        // 撤销后若某阶段条目不足，则回退该阶段的公开状态
        scrollsRevealed:
          s.scrollsRevealed && journal.filter((e) => e.phase === 'scroll').length >= ALT_PER_SIDE * 2,
        summonsRevealed:
          s.summonsRevealed && journal.filter((e) => e.phase === 'summon').length >= ALT_PER_SIDE * 2,
      };
    }),

  reset: () => set({ journal: [], isBlueReady: false, isRedReady: false, scrollsRevealed: false, summonsRevealed: false }),

  hydrate: (journal, ui) =>
    set({
      journal,
      isBlueReady: ui?.isBlueReady ?? false,
      isRedReady: ui?.isRedReady ?? false,
      scrollsRevealed: ui?.scrollsRevealed ?? false,
      summonsRevealed: ui?.summonsRevealed ?? false,
    }),

  applyRemoteEntry: (entry) =>
    set((s) => {
      const rounds = currentRounds();
      if (entry.phase === 'ban' || entry.phase === 'pick') {
        // 顺序回合：阶段 + 回合方必须匹配（commitEntry 内部校验 currentTurn === side，入池归属一律取 currentTurn）
        const next = commitEntry(s.journal, rounds, entry.phase, entry.side, entry.item);
        return next ? { journal: next } : s;
      }
      if (entry.phase === 'scroll' || entry.phase === 'summon') {
        // 盲选：显式 side，且该方未锁死
        if ((entry.side === 'blue' && s.isBlueReady) || (entry.side === 'red' && s.isRedReady)) return s;
        const next = commitAltEntry(s.journal, rounds, entry.phase, entry.side, entry.item);
        return next ? { journal: next } : s;
      }
      return s;
    }),

  applyRemoteUi: (ui) =>
    set({
      isBlueReady: ui.isBlueReady,
      isRedReady: ui.isRedReady,
      scrollsRevealed: ui.scrollsRevealed,
      summonsRevealed: ui.summonsRevealed,
    }),
}));

/** 组件侧使用的派生视图 selector（journal + rounds + 盲选 UI 态任一变化才重算，引用稳定） */
export function useBpView(): BpView {
  const journal = useBpStore((s) => s.journal);
  const rounds = useRoomStore((s) => s.rounds);
  const isBlueReady = useBpStore((s) => s.isBlueReady);
  const isRedReady = useBpStore((s) => s.isRedReady);
  const scrollsRevealed = useBpStore((s) => s.scrollsRevealed);
  const summonsRevealed = useBpStore((s) => s.summonsRevealed);
  return useMemo(
    () => deriveView(journal, rounds, { isBlueReady, isRedReady, scrollsRevealed, summonsRevealed }),
    [journal, rounds, isBlueReady, isRedReady, scrollsRevealed, summonsRevealed],
  );
}
