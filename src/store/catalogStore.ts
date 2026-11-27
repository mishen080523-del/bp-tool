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
      // GitHub Pages 部署在子路径（如 /bp-tool/），绝对路径 /data、/img 都会 404。
      // import.meta.env.BASE_URL 在 base:'./' 下为 './'，据此把绝对路径转成相对路径。
      const BASE = import.meta.env?.BASE_URL ?? './';
      const toBase = (p: string) => (p.startsWith('/') ? BASE + p.slice(1) : p);

      const [ninjas, scrolls, summons] = await Promise.all([
        fetch(`${BASE}data/ninjas.json`).then((r) => r.json()),
        fetch(`${BASE}data/scrolls.json`).then((r) => r.json()),
        fetch(`${BASE}data/summons.json`).then((r) => r.json()),
      ]);
      set({
        ninjas: ninjas.ninjas.map((n: Ninja) => ({ ...n, avatar: toBase(n.avatar) })),
        scrolls: scrolls.scrolls.map((s: Scroll) => ({ ...s, icon: toBase(s.icon) })),
        summons: summons.summons.map((s: Summon) => ({ ...s, art: toBase(s.art) })),
        loaded: true,
      });
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) });
    }
  },
}));
