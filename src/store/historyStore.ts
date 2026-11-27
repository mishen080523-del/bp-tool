import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { MatchRecord } from '../types';

/** 历史对局：LocalStorage 持久化（最多保留 50 场） */
interface HistoryStore {
  matches: MatchRecord[];
  saveMatch: (m: MatchRecord) => void;
  removeMatch: (id: string) => void;
  clear: () => void;
}

const MAX_MATCHES = 50;

export const useHistoryStore = create<HistoryStore>()(
  persist(
    (set) => ({
      matches: [],
      saveMatch: (m) =>
        set((s) => ({ matches: [m, ...s.matches].slice(0, MAX_MATCHES) })),
      removeMatch: (id) =>
        set((s) => ({ matches: s.matches.filter((m) => m.id !== id) })),
      clear: () => set({ matches: [] }),
    }),
    { name: 'naruto-bp-history-v1' },
  ),
);
