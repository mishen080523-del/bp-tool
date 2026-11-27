import { useMemo } from 'react';
import { create } from 'zustand';
import type { JournalEntry, Ninja, Scroll, Summon } from '../types';
import { ninjaToItem, scrollToItem, summonToItem } from '../types';
import { commitEntry, deriveView, type BpView } from './bpLogic';
import { useRoomStore } from './roomStore';

/**
 * BP 状态机 store：只保存「当前局草稿 journal」。
 * 大场累计池（Ban/已选忍者/各自秘卷通灵）由 bpLogic.deriveView(journal, rounds)
 * 从 roomStore.rounds（已完成小局）与 journal 联合推导，无需重复存储、天然可同步。
 */
interface BpStore {
  journal: JournalEntry[];
  ban: (n: Ninja) => void;
  pick: (n: Ninja) => void;
  selectScroll: (s: Scroll) => void;
  selectSummon: (s: Summon) => void;
  undo: () => void;
  /** 清空当前局 BP（保留比分与大场累计池） */
  reset: () => void;
  /** 远端全量快照：整体替换当前局流水 */
  hydrate: (journal: JournalEntry[]) => void;
  /** 远端单步动作：与本地动作同等校验（阶段/轮次方/去重）后写入 */
  applyRemoteEntry: (entry: JournalEntry) => void;
}

/** 读取当前已完成小局（用于校验与推导，避免 store 内重复缓存累计池） */
const currentRounds = () => useRoomStore.getState().rounds;

export const useBpStore = create<BpStore>()((set) => ({
  journal: [],

  ban: (n) =>
    set((s) => {
      const next = commitEntry(s.journal, currentRounds(), 'ban', ninjaToItem(n));
      return next ? { journal: next } : s;
    }),

  pick: (n) =>
    set((s) => {
      const next = commitEntry(s.journal, currentRounds(), 'pick', ninjaToItem(n));
      return next ? { journal: next } : s;
    }),

  selectScroll: (sc) =>
    set((s) => {
      const next = commitEntry(s.journal, currentRounds(), 'scroll', scrollToItem(sc));
      return next ? { journal: next } : s;
    }),

  selectSummon: (sm) =>
    set((s) => {
      const next = commitEntry(s.journal, currentRounds(), 'summon', summonToItem(sm));
      return next ? { journal: next } : s;
    }),

  undo: () => set((s) => (s.journal.length ? { journal: s.journal.slice(0, -1) } : s)),

  reset: () => set({ journal: [] }),

  hydrate: (journal) => set({ journal }),

  applyRemoteEntry: (entry) =>
    set((s) => {
      const rounds = currentRounds();
      const view = deriveView(s.journal, rounds);
      // 阶段与轮次方必须与本地推导一致，防止两端状态漂移
      if (view.phase !== entry.phase || view.currentSide !== entry.side) return s;
      const next = commitEntry(s.journal, rounds, entry.phase, entry.item);
      return next ? { journal: next } : s;
    }),
}));

/** 组件侧使用的派生视图 selector（journal + rounds 任一变化才重算，引用稳定） */
export function useBpView(): BpView {
  const journal = useBpStore((s) => s.journal);
  const rounds = useRoomStore((s) => s.rounds);
  return useMemo(() => deriveView(journal, rounds), [journal, rounds]);
}
