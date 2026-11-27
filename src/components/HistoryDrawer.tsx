import { useState } from 'react';
import type { Item, MatchRecord, SideItems } from '../types';
import { SIDE_NAME } from '../types';
import { useHistoryStore } from '../store/historyStore';

const fmtTime = (ts: number) => {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

function ItemChips({ items }: { items: SideItems }) {
  const render = (list: Item[]) =>
    list.map((it) => (
      <span
        key={it.id}
        title={`${it.name}${it.sub ? ` · ${it.sub}` : ''}`}
        className="rounded bg-ninja-panel2 px-1.5 py-0.5 text-[10px] text-slate-300 ring-1 ring-ninja-line"
      >
        {it.name}
        {it.sub && <span className="text-slate-500">·{it.sub}</span>}
      </span>
    ));
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-1">
        <span className="w-8 shrink-0 text-[10px] font-black text-blue-400">蓝方</span>
        {render(items.blue)}
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <span className="w-8 shrink-0 text-[10px] font-black text-red-400">红方</span>
        {render(items.red)}
      </div>
    </div>
  );
}

function MatchCard({ match, onRemove }: { match: MatchRecord; onRemove: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-lg border border-ninja-line bg-ninja-panel p-3">
      <div className="flex items-center gap-2">
        <span className="flex-1 text-xs font-black text-slate-200">
          {fmtTime(match.timestamp)}
          <span className="ml-2 rounded bg-ninja-panel2 px-1.5 py-0.5 text-[10px] text-ninja-gold">{match.mode}</span>
        </span>
        <span className="text-xs font-black">
          <span className="text-blue-400">{match.score.blue}</span>
          <span className="text-slate-500"> : </span>
          <span className="text-red-400">{match.score.red}</span>
        </span>
        <span className={`text-[10px] font-bold ${match.winner === 'blue' ? 'text-blue-400' : match.winner === 'red' ? 'text-red-400' : 'text-slate-500'}`}>
          {match.winner ? `${SIDE_NAME[match.winner]}胜` : '平局'}
        </span>
        <button
          type="button"
          onClick={() => setOpen(!open)}
          className="rounded border border-ninja-line px-1.5 py-0.5 text-[10px] text-slate-400 hover:text-ninja-gold"
        >
          {open ? '收起' : '详情'}
        </button>
        <button
          type="button"
          onClick={() => onRemove(match.id)}
          className="rounded border border-ninja-line px-1.5 py-0.5 text-[10px] text-slate-500 hover:border-red-500/60 hover:text-red-400"
        >
          ✕
        </button>
      </div>

      {open && (
        <div className="mt-2 space-y-3 border-t border-ninja-line pt-2">
          {match.rounds.map((r, i) => (
            <div key={r.timestamp + '-' + i} className="space-y-1.5">
              <div className={`text-[11px] font-black ${r.winner === 'blue' ? 'text-blue-400' : 'text-red-400'}`}>
                第 {i + 1} 局 · {SIDE_NAME[r.winner]}胜
              </div>
              <div className="text-[10px] text-slate-500">🚫 Ban</div>
              <ItemChips items={r.bans} />
              <div className="text-[10px] text-slate-500">⚔️ Pick</div>
              <ItemChips items={r.picks} />
              <div className="text-[10px] text-slate-500">📜 秘卷</div>
              <ItemChips items={r.scrolls} />
              <div className="text-[10px] text-slate-500">🐾 通灵</div>
              <ItemChips items={r.summons} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function HistoryDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { matches, removeMatch, clear } = useHistoryStore();
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-label="历史对局">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="relative flex h-full w-full max-w-md flex-col border-l border-ninja-line bg-ninja-bg shadow-2xl">
        <header className="flex items-center gap-2 border-b border-ninja-line px-4 py-3">
          <h2 className="flex-1 text-sm font-black text-ninja-gold">🕘 历史对局（{matches.length}）</h2>
          <button
            type="button"
            onClick={() => {
              if (window.confirm('确认清空全部历史记录？')) clear();
            }}
            disabled={!matches.length}
            className="rounded border border-ninja-line px-2 py-1 text-[10px] text-slate-400 hover:border-red-500/60 hover:text-red-400 disabled:opacity-30"
          >
            清空
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-ninja-line px-2 py-1 text-[10px] text-slate-400 hover:text-ninja-gold"
          >
            关闭
          </button>
        </header>
        <div className="flex-1 space-y-2 overflow-y-auto p-3">
          {matches.length === 0 && <p className="py-10 text-center text-xs text-slate-500">暂无历史记录</p>}
          {matches.map((m) => (
            <MatchCard key={m.id} match={m} onRemove={removeMatch} />
          ))}
        </div>
      </div>
    </div>
  );
}
