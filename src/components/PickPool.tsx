import { useEffect, useMemo, useRef, useState } from 'react';
import type { CatalogKind, Rank, Side } from '../types';
import { SIDE_NAME } from '../types';
import { useCatalogStore } from '../store/catalogStore';
import { useBpStore, useBpView } from '../store/bpStore';
import { useRoomStore } from '../store/roomStore';
import { EntityCard } from './EntityCard';

const TABS: { kind: CatalogKind; label: string }[] = [
  { kind: 'ninja', label: '忍者' },
  { kind: 'scroll', label: '秘卷' },
  { kind: 'summon', label: '通灵' },
];

const EMPTY_SET = new Set<string>();

/** 移动端性能：候选池分批渲染，每次只挂载这么多张卡片（滚动触底继续加载） */
const PAGE_SIZE = 48;

/** 顶部轮次横幅：当前局 / 当前阶段 / 轮到哪一方 / 进度 */
function TurnBanner() {
  const view = useBpView();
  const side = view.currentTurn;
  const sideColor =
    side === 'blue' ? 'text-blue-400' : side === 'red' ? 'text-red-400' : 'text-ninja-gold';

  const blind =
    (view.phase === 'scroll' && !view.scrollsRevealed) ||
    (view.phase === 'summon' && !view.summonsRevealed);

  const actionText = (() => {
    if (view.phase === 'scroll' || view.phase === 'summon') {
      const label = view.phase === 'scroll' ? '秘卷' : '通灵';
      const items = view.phase === 'scroll' ? view.scrolls : view.summons;
      return `${label}盲选 · 蓝方 ${items.blue.length}/3 · 红方 ${items.red.length}/3（各自选满后点“准备就绪”）`;
    }
    if (!side) return 'BP 全部完成！可记录本局胜方';
    switch (view.phase) {
      case 'ban':
        return `${SIDE_NAME[side]} 禁用第 ${view.step + 1}/${view.total} 个忍者`;
      case 'pick':
        return `${SIDE_NAME[side]} 选择第 ${view.step + 1}/${view.total} 个忍者`;
      default:
        return 'BP 全部完成！可记录本局胜方';
    }
  })();

  return (
    <div
      className={`flex items-center justify-between gap-2 rounded-xl border px-4 py-2.5 ${
        side
          ? side === 'blue'
            ? 'border-blue-500/60 bg-blue-950/40'
            : 'border-red-500/60 bg-red-950/40'
          : 'border-ninja-gold/60 bg-amber-950/30'
      }`}
    >
      <span className="flex items-center gap-1.5 text-[11px] font-black tracking-widest text-ninja-gold">
        <span className="rounded bg-ninja-gold/15 px-1.5 py-0.5 text-[10px] text-ninja-gold">
          第 {view.roundIndex + 1} 局
        </span>
        {view.phaseLabel}
      </span>
      <span className={`text-sm font-black sm:text-base ${sideColor} ${side ? 'animate-pulse-glow' : ''}`}>
        {actionText}
      </span>
      {/* 阶段进度点（仅顺序回合阶段展示） */}
      {!view.isDone && side && (
        <span className="flex gap-1">
          {Array.from({ length: view.total }, (_, i) => (
            <span
              key={i}
              className={`h-2 w-2 rounded-full ${
                i < view.step ? 'bg-ninja-gold' : i === view.step ? 'bg-ninja-gold animate-pulse-glow' : 'bg-slate-600'
              }`}
            />
          ))}
        </span>
      )}
      {blind && (
        <span className="rounded border border-ninja-gold/40 bg-ninja-bg/60 px-1.5 py-0.5 text-[10px] font-black text-ninja-gold">
          🔒 盲选 · 双方就绪前互不可见
        </span>
      )}
    </div>
  );
}

export function PickPool() {
  const { ninjas, scrolls, summons, loaded, error } = useCatalogStore();
  const view = useBpView();
  const { ban, pick, selectScroll, selectSummon } = useBpStore();
  const isHost = useRoomStore((s) => s.isHost);
  const localSide: Side = isHost ? 'blue' : 'red';

  // 阶段变化时 Tab 自动跟随当前阶段；阶段内可自由手动切换浏览
  const [tab, setTab] = useState<CatalogKind>('ninja');
  const phaseKind: CatalogKind = view.phase === 'scroll' ? 'scroll' : view.phase === 'summon' ? 'summon' : 'ninja';
  useEffect(() => {
    setTab(phaseKind);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.phase]);

  const [search, setSearch] = useState('');
  const [rankFilter, setRankFilter] = useState<Rank | 'all'>('all');

  // 候选池分页：移动端 473 张忍者卡一次性渲染会白屏/卡死，改为滚动触底懒加载
  const [limit, setLimit] = useState(PAGE_SIZE);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    setLimit(PAGE_SIZE);
  }, [search, rankFilter, tab, view.phase]);

  const clickableKind = view.isDone ? null : phaseKind;

  // 盲选：秘卷/通灵为个人独立池，仅灰显「本地用户自己」已选过的（对方选过的不影响自己）
  const usedScrollIds =
    view.phase === 'scroll'
      ? localSide === 'blue'
        ? view.blueUsedScrollIds
        : view.redUsedScrollIds
      : EMPTY_SET;
  const usedSummonIds =
    view.phase === 'summon'
      ? localSide === 'blue'
        ? view.blueUsedSummonIds
        : view.redUsedSummonIds
      : EMPTY_SET;

  // 本地用户是否已锁死（就绪），锁死期间禁止再点候选池
  const localReady =
    (view.phase === 'scroll' || view.phase === 'summon') &&
    (localSide === 'blue' ? view.isBlueReady : view.isRedReady);

  /**
   * 忍者列表：搜索 + 稀有度筛选。
   * 每个形态是独立 BP 单位，全部平铺展示（不做任何按名字折叠）。
   */
  const filteredNinjas = useMemo(() => {
    const q = search.trim();
    return ninjas.filter((n) => {
      if (rankFilter !== 'all' && n.rank !== rankFilter) return false;
      if (q && !n.name.includes(q) && !n.outfit.includes(q)) return false;
      return true;
    });
  }, [ninjas, search, rankFilter]);

  const filteredScrolls = useMemo(() => {
    const q = search.trim();
    return q ? scrolls.filter((s) => s.name.includes(q)) : scrolls;
  }, [scrolls, search]);

  const filteredSummons = useMemo(() => {
    const q = search.trim();
    return q ? summons.filter((s) => s.name.includes(q)) : summons;
  }, [summons, search]);

  // 当前 Tab 的完整列表长度（用于判断是否还有更多可加载）
  const currentTotal =
    tab === 'ninja' ? filteredNinjas.length : tab === 'scroll' ? filteredScrolls.length : filteredSummons.length;

  // 分页可见切片：始终只渲染前 limit 张，滚动触底再追加
  const visibleNinjas = useMemo(() => filteredNinjas.slice(0, limit), [filteredNinjas, limit]);
  const visibleScrolls = useMemo(() => filteredScrolls.slice(0, limit), [filteredScrolls, limit]);
  const visibleSummons = useMemo(() => filteredSummons.slice(0, limit), [filteredSummons, limit]);

  // 触底懒加载：哨兵元素进入视口（含 360px 预加载余量）就追加一批。
  // root=null（视口）能同时覆盖桌面端内层滚动容器与移动端外层页面滚动两种滚动容器。
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || limit >= currentTotal) return;
    // 兜底：极老内核（部分旧微信 X5）可能没有 IntersectionObserver，直接全量渲染
    if (typeof IntersectionObserver === 'undefined') {
      setLimit(currentTotal);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setLimit((n) => Math.min(n + PAGE_SIZE, currentTotal));
        }
      },
      { rootMargin: '0px 0px 360px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [limit, currentTotal]);

  /**
   * 单张卡片点击 → 按当前阶段分发动作。
   *
   * 【逻辑A · 忍者】受回合限制：读取 currentTurn（view.currentTurn），
   *   仅当 currentTurn === 本地视角（localSide）时才允许，并把忍者加入该回合方阵容。
   *   currentTurn 由固定顺序表推导、连选时不变，绝不出现红方连点两个却串到蓝方。
   *
   * 【逻辑B · 秘卷/通灵】盲选独立：不使用 currentTurn，只写本地视角自己一方，
   *   与回合无关；遮挡逻辑由 TeamPanel 的 view.scrollsRevealed / summonsRevealed 控制。
   */
  const handleClick = (kind: CatalogKind, id: string) => {
    if (view.isDone || kind !== phaseKind) return;
    if (kind === 'ninja') {
      // 顺序回合：非本队回合直接忽略（入池归属由 commitEntry 死死盯住 currentTurn 决定）
      if (view.currentTurn !== localSide) return;
      const n = ninjas.find((x) => x.id === id);
      if (!n || view.usedNinjaIds.has(id)) return;
      if (view.phase === 'ban') ban(localSide, n);
      else if (view.phase === 'pick') pick(localSide, n);
    } else if (kind === 'scroll') {
      if (localReady || view.scrollsRevealed) return;
      const s = scrolls.find((x) => x.id === id);
      if (!s || usedScrollIds.has(id)) return;
      selectScroll(localSide, s);
    } else {
      if (localReady || view.summonsRevealed) return;
      const s = summons.find((x) => x.id === id);
      if (!s || usedSummonIds.has(id)) return;
      selectSummon(localSide, s);
    }
  };

  if (error) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-red-400">
        数据加载失败：{error}（请先运行 node scripts/scrape.js）
      </div>
    );
  }
  if (!loaded) {
    return <div className="flex flex-1 items-center justify-center text-sm text-slate-400">数据加载中…</div>;
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden rounded-xl border border-ninja-line bg-ninja-panel/60 p-2">
      <TurnBanner />

      {/* 控制条：Tab + 搜索 + 稀有度筛选 */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex overflow-hidden rounded-lg border border-ninja-line">
          {TABS.map((t) => (
            <button
              key={t.kind}
              type="button"
              onClick={() => setTab(t.kind)}
              className={`px-3 py-1 text-xs font-bold transition-colors ${
                tab === t.kind
                  ? 'bg-ninja-gold text-ninja-bg'
                  : 'bg-ninja-panel2 text-slate-300 hover:text-ninja-gold'
              }`}
            >
              {t.label}
              {phaseKind === t.kind && !view.isDone && (
                <span className={`ml-1 ${tab === t.kind ? 'text-ninja-bg' : 'text-ninja-gold'}`}>●</span>
              )}
            </button>
          ))}
        </div>

        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="搜索名称 / 形态…"
          className="min-w-0 flex-1 rounded-lg border border-ninja-line bg-ninja-panel2 px-3 py-1 text-xs text-slate-200 placeholder-slate-500 outline-none focus:border-ninja-gold/60"
        />

        {tab === 'ninja' && (
          <div className="flex gap-1">
            {(['all', 'S', 'A', 'B', 'C'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRankFilter(r)}
                className={`rounded-md px-2 py-1 text-[11px] font-black transition-colors ${
                  rankFilter === r
                    ? 'bg-ninja-gold text-ninja-bg'
                    : 'bg-ninja-panel2 text-slate-400 hover:text-ninja-gold'
                }`}
              >
                {r === 'all' ? '全部' : r}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 卡片网格 */}
      <div className="min-h-0 flex-1 overflow-y-auto pr-1">
        <div className="grid grid-cols-3 gap-2 pb-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 2xl:grid-cols-8">
          {tab === 'ninja' &&
            visibleNinjas.map((n) => {
              const banned = view.bannedNinjaIds.has(n.id);
              const used = view.usedNinjaIds.has(n.id);
              return (
                <EntityCard
                  key={n.id}
                  kind="ninja"
                  id={n.id}
                  name={n.name}
                  sub={n.outfit}
                  rank={n.rank}
                  rare={n.rare}
                  img={n.avatar}
                  usedLabel={used ? (banned ? '已Ban' : '已选') : undefined}
                  disabledReason={
                    view.isDone
                      ? 'BP 已结束'
                      : clickableKind !== 'ninja'
                        ? `当前是${view.phaseLabel}，不可操作忍者`
                        : view.currentTurn !== localSide
                          ? '非本队回合 · 等待对方'
                          : undefined
                  }
                  onClick={() => handleClick('ninja', n.id)}
                />
              );
            })}
          {tab === 'scroll' &&
            visibleScrolls.map((s) => {
              const used = usedScrollIds.has(s.id);
              return (
                <EntityCard
                  key={s.id}
                  kind="scroll"
                  id={s.id}
                  name={s.name}
                  img={s.icon}
                  usedLabel={used ? '已选' : undefined}
                  disabledReason={
                    view.isDone
                      ? 'BP 已结束'
                      : clickableKind !== 'scroll'
                        ? `当前是${view.phaseLabel}，不可操作秘卷`
                        : localReady
                          ? '已就绪，等待对方'
                          : undefined
                  }
                  onClick={() => handleClick('scroll', s.id)}
                />
              );
            })}
          {tab === 'summon' &&
            visibleSummons.map((s) => {
              const used = usedSummonIds.has(s.id);
              return (
                <EntityCard
                  key={s.id}
                  kind="summon"
                  id={s.id}
                  name={s.name}
                  img={s.art}
                  usedLabel={used ? '已选' : undefined}
                  disabledReason={
                    view.isDone
                      ? 'BP 已结束'
                      : clickableKind !== 'summon'
                        ? `当前是${view.phaseLabel}，不可操作通灵`
                        : localReady
                          ? '已就绪，等待对方'
                          : undefined
                  }
                  onClick={() => handleClick('summon', s.id)}
                />
              );
            })}
        </div>
        {limit < currentTotal && (
          <div
            ref={sentinelRef}
            className="flex h-10 items-center justify-center text-[10px] text-slate-500"
          >
            继续滚动加载更多…
          </div>
        )}
        {tab === 'ninja' && filteredNinjas.length === 0 && (
          <p className="py-8 text-center text-xs text-slate-500">没有匹配的忍者</p>
        )}
      </div>
    </section>
  );
}
