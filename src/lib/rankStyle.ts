import type { Rank } from '../types';

/** 火影手游稀有度配色：S 金橙 / A 紫 / B 蓝 / C 绿 */
export const RANK_BADGE_CLASS: Record<Rank, string> = {
  S: 'bg-gradient-to-br from-amber-300 via-amber-500 to-orange-500 text-amber-950',
  A: 'bg-gradient-to-br from-purple-500 to-violet-500 text-white',
  B: 'bg-gradient-to-br from-blue-500 to-sky-400 text-white',
  C: 'bg-gradient-to-br from-emerald-500 to-green-400 text-emerald-950',
};

/** 图片加载失败占位：首字 + 稀有度色背景 */
export const RANK_PLACEHOLDER_CLASS: Record<Rank, string> = {
  S: 'bg-gradient-to-br from-amber-600 to-amber-400 text-amber-950',
  A: 'bg-gradient-to-br from-purple-700 to-purple-500 text-white',
  B: 'bg-gradient-to-br from-blue-700 to-blue-500 text-white',
  C: 'bg-gradient-to-br from-emerald-700 to-emerald-500 text-emerald-950',
};

/** 秘卷/通灵（无稀有度）占位背景 */
export const NEUTRAL_PLACEHOLDER_CLASS = 'bg-gradient-to-br from-slate-700 to-slate-500 text-slate-200';

/** 稀有度描边（小徽章用） */
export const RANK_TEXT_CLASS: Record<Rank, string> = {
  S: 'text-amber-400',
  A: 'text-purple-400',
  B: 'text-blue-400',
  C: 'text-emerald-400',
};
