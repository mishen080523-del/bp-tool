import { create } from 'zustand';
import type { Mode, RoundRecord, Side } from '../types';
import { deriveView } from './bpLogic';
import { bpUiOf, useBpStore } from './bpStore';
import { useHistoryStore } from './historyStore';

/** 目标胜局数：BO3 先得 2 胜，BO5 先得 3 胜 */
export const TARGET_WINS: Record<Mode, number> = { BO3: 2, BO5: 3 };

interface RoomStore {
  /** true = 房主（蓝方）；false = 客机（红方）。仅房主可切赛制/记分/开新局 */
  isHost: boolean;
  mode: Mode;
  score: { blue: number; red: number };
  /** 已完成小局快照（大场累计池据此推导） */
  rounds: RoundRecord[];

  setRole: (isHost: boolean) => void;
  setMode: (mode: Mode) => void;
  /** 记录本局胜利方：快照当前 BP 计入 rounds，并累加比分 */
  recordRound: (winner: Side) => void;
  /** 比赛结束：整场存入历史并重置 */
  endMatch: () => void;
  /** 再来一局 / 新比赛：清空比分与 BP */
  newMatch: () => void;
  /** 远端房间状态（全量快照/增量）：直接覆盖本地 */
  hydrateRemote: (p: { mode: Mode; score: { blue: number; red: number }; rounds: RoundRecord[] }) => void;
}

export const useRoomStore = create<RoomStore>()((set, get) => ({
  isHost: true,
  mode: 'BO3',
  score: { blue: 0, red: 0 },
  rounds: [],

  setRole: (isHost) => set({ isHost }),

  setMode: (mode) => {
    if (get().mode === mode) return;
    // 切换赛制会重置 BP 流水（比分保留）
    useBpStore.getState().reset();
    set({ mode });
  },

  recordRound: (winner) => {
    const bp = useBpStore.getState();
    const { journal } = bp;
    const { rounds } = get();
    const view = deriveView(journal, rounds, bpUiOf(bp));
    // 秘卷/通灵同属本局 BP，须全部选完且双方都公开（isDone）才可记分
    if (!view.isDone) return;

    const round: RoundRecord = {
      winner,
      timestamp: Date.now(),
      bans: view.bans,
      picks: view.picks,
      scrolls: view.scrolls,
      summons: view.summons,
    };
    const score = { ...get().score, [winner]: get().score[winner] + 1 };
    set({ rounds: [...rounds, round], score });

    // 记完分自动清空当前局流水，进入下一小局（累计池由 rounds 自动推导）
    useBpStore.getState().reset();
  },

  endMatch: () => {
    const { mode, score, rounds } = get();
    const winner: Side | null =
      score.blue > score.red ? 'blue' : score.red > score.blue ? 'red' : null;
    useHistoryStore.getState().saveMatch({
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      mode,
      score,
      winner,
      rounds,
    });
    set({ score: { blue: 0, red: 0 }, rounds: [] });
    useBpStore.getState().reset();
  },

  newMatch: () => {
    set({ score: { blue: 0, red: 0 }, rounds: [] });
    useBpStore.getState().reset();
  },

  hydrateRemote: (p) => set({ mode: p.mode, score: p.score, rounds: p.rounds }),
}));

/** 比赛是否已分出胜负 */
export function isMatchOver(score: { blue: number; red: number }, mode: Mode): boolean {
  const target = TARGET_WINS[mode];
  return score.blue >= target || score.red >= target;
}
