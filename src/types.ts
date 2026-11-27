/** 稀有度：S/A/B/C（秘卷/通灵无官方稀有度，为 null） */
export type Rank = 'S' | 'A' | 'B' | 'C';
/** 蓝方 = 房主，红方 = 客机 */
export type Side = 'blue' | 'red';
/** 赛制 */
export type Mode = 'BO3' | 'BO5';
/** BP 阶段 */
export type Phase = 'ban' | 'pick' | 'scroll' | 'summon' | 'done';
export type CatalogKind = 'ninja' | 'scroll' | 'summon';

export interface Ninja {
  id: string;
  name: string;
  outfit: string; // 形态名，原版为空字符串
  rank: Rank;
  rare: boolean; // 稀有形态（限定）
  avatar: string;
}

export interface Scroll {
  id: string;
  name: string;
  icon: string;
}

export interface Summon {
  id: string;
  name: string;
  art: string;
}

/** BP 流水条目（可序列化，含展示所需全部字段，用于实时同步与历史存档） */
export interface Item {
  kind: CatalogKind;
  id: string;
  name: string;
  sub: string;
  rank: Rank | null;
  rare: boolean;
  img: string;
}

export interface JournalEntry {
  phase: Phase;
  side: Side;
  item: Item;
}

export type SideItems = Record<Side, Item[]>;

/** 单小局记录 */
export interface RoundRecord {
  winner: Side;
  timestamp: number;
  bans: SideItems;
  picks: SideItems;
  scrolls: SideItems;
  summons: SideItems;
}

/** 整场比赛记录（存入 LocalStorage） */
export interface MatchRecord {
  id: string;
  timestamp: number;
  mode: Mode;
  score: { blue: number; red: number };
  winner: Side | null;
  rounds: RoundRecord[];
}

/* ---------- 类型转换工具 ---------- */
export function ninjaToItem(n: Ninja): Item {
  return { kind: 'ninja', id: n.id, name: n.name, sub: n.outfit, rank: n.rank, rare: n.rare, img: n.avatar };
}
export function scrollToItem(s: Scroll): Item {
  return { kind: 'scroll', id: s.id, name: s.name, sub: '', rank: null, rare: false, img: s.icon };
}
export function summonToItem(s: Summon): Item {
  return { kind: 'summon', id: s.id, name: s.name, sub: '', rank: null, rare: false, img: s.art };
}

export const SIDE_NAME: Record<Side, string> = { blue: '蓝方', red: '红方' };
