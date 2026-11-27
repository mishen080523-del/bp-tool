/**
 * normalizeNinjas.mjs — 用户死命令（2026-11-27 最终版）的唯一数据过滤规则
 *
 * ⚠️ 唯一规则：精准删除 SKIN_BLACKLIST 里的【皮肤名字眼】——卡片名字
 * （name 或 outfit 字段）只要带这些字眼就彻底删除，不做任何模糊匹配。
 *
 * ⚠️ 其他所有数据（包括带「新春限定」「夏日限定」「侠隐江湖」后缀的
 * 真正忍者）一律原样保留，不准隐藏、不准合并。
 */
export const SKIN_BLACKLIST = [
  '炽浪逸影', // 卡卡西夏日皮肤
  '暖阳悠憩', // 玩偶睡衣
  '夜影慵眠', // 玩偶睡衣
  '樱之愈梦', // 玩偶睡衣
  '烈土霓裳',
  '绯樱绽放',
  '太极灵韵',
  '千祥化福',
  '朱霞呈祥',
  '落霞秋水',
  '龙马精神',
  '妄虚之瞳',
  '骥玄凌霄',
  '浮光绮夏',
  '砾隐磐魂',
  '英姿飒爽',
  '幽森绮巡',
  '祥乌衔春',
  '绛雪迎春',
  '澜刃鎏光',
  '永夜逐光',
  '幽刃凌夜',
  '冥昼谕者',
  '晨昏神使',
  '怀刃玉郎',
  '渊刃凌光',
  '刹寂鬼人',
  '金蛇缔财',
  '诡刃寒芒',
  '血红辣椒',
  '晴浪礁歌',
  '烬影绝踪',
  '菁英忍者',
  '水之妖姬',
  '编织虚实',
  '刹那的艺术',
  '飞瀑流泉',
  '流沙腾龙',
  '月夜入侵者',
  '初代目火影',
  '武士之魂',
  '风灵素锦',
  '可爱睡衣',
];

/** 是否命中黑名单字眼（精确字面包含，无任何模糊匹配） */
export function isBlacklisted(ninja) {
  return SKIN_BLACKLIST.some((b) => ninja.name.includes(b) || (ninja.outfit ?? '').includes(b));
}

/**
 * 应用唯一规则：黑名单条目删除，其余全部原样保留（顺序不变）。
 * @param {Array<{id:string,name:string,outfit:string}>} raw
 * @returns {{ ninjas: Array, stats: object }}
 */
export function normalizeNinjas(raw) {
  const kept = [];
  const hidden = [];
  for (const n of raw) {
    if (isBlacklisted(n)) {
      hidden.push({ id: n.id, name: n.name, outfit: n.outfit });
    } else {
      kept.push(n);
    }
  }
  return {
    ninjas: kept,
    stats: {
      totalIn: raw.length,
      totalOut: kept.length,
      hiddenCount: hidden.length,
      hidden,
    },
  };
}
