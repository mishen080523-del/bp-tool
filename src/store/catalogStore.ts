import { create } from 'zustand';
import type { Ninja, Scroll, Summon } from '../types';

/**
 * 候选池目录：从 public/data/*.json 加载。
 *
 * ⚠️ 数据规则（用户死命令，见 scripts/normalizeNinjas.mjs）：
 *  - 唯一过滤：名字带 SKIN_BLACKLIST 字眼的皮肤卡被精准删除；
 *  - 其余全部原样保留——每个形态（秽土转生/青年/新春限定/夏日限定/
 *    侠隐江湖/百战…）都是可单独 Ban/Pick 的独立忍者，禁止合并或隐藏。
 */
interface CatalogStore {
  ninjas: Ninja[];
  scrolls: Scroll[];
  summons: Summon[];
  loaded: boolean;
  error: string | null;
  load: () => Promise<void>;
}

export const useCatalogStore = create<CatalogStore>()((set, get) => ({
  ninjas: [],
  scrolls: [],
  summons: [],
  loaded: false,
  error: null,

  load: async () => {
    if (get().loaded) return;
    try {
      const [ninjas, scrolls, summons] = await Promise.all([
        fetch('/data/ninjas.json').then((r) => r.json()),
        fetch('/data/scrolls.json').then((r) => r.json()),
        fetch('/data/summons.json').then((r) => r.json()),
      ]);
      set({ ninjas: ninjas.ninjas, scrolls: scrolls.scrolls, summons: summons.summons, loaded: true });
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) });
    }
  },
}));
