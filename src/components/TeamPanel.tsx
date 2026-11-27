import { useState } from 'react';
import type { Item, Phase, Side } from '../types';
import { SIDE_NAME } from '../types';
import type { BpView } from '../store/bpStore';

/** 已选条目小卡（含首字占位） */
function SlotChip({ item, tone }: { item: Item; tone: 'blue' | 'red' }) {
  const [imgError, setImgError] = useState(false);
  const toneRing = tone === 'blue' ? 'ring-blue-500/60' : 'ring-red-500/60';
  const fallbackBg = tone === 'blue' ? 'bg-blue-800' : 'bg-red-800';
  return (
    <div
      title={`${item.name}${item.sub ? ` · ${item.sub}` : ''}`}
      className={`relative h-11 w-11 shrink-0 overflow-hidden rounded-md ring-2 ${toneRing}`}
    >
      {!imgError ? (
        <img src={item.img} alt={item.name} loading="lazy" onError={() => setImgError(true)} className="h-full w-full object-cover" />
      ) : (
        <div className={`flex h-full w-full items-center justify-center ${fallbackBg}`}>
          <span className="text-sm font-black text-white">{item.name.charAt(0)}</span>
        </div>
      )}
      {item.rare && (
        <span className="absolute right-0 top-0 bg-amber-400 px-0.5 text-[8px] font-black leading-3 text-amber-950">✦</span>
      )}
    </div>
  );
}

function Section({
  title,
  phase,
  total,
  items,
  active,
  tone,
  currentStep,
}: {
  title: string;
  phase: Phase;
  total: number;
  items: Item[];
  active: boolean;
  tone: 'blue' | 'red';
  currentStep: number;
}) {
  const slots = Array.from({ length: total }, (_, i) => items[i] ?? null);
  const toneText = tone === 'blue' ? 'text-blue-400' : 'text-red-400';
  const toneBorder = tone === 'blue' ? 'border-blue-500/40' : 'border-red-500/40';
  return (
    <div
      className={`rounded-lg border p-2 transition-all duration-200 ${
        active
          ? `${toneBorder} bg-ninja-panel2 animate-pulse-glow`
          : 'border-ninja-line bg-ninja-panel'
      }`}
    >
      <div className="mb-1.5 flex items-center justify-between">
        <span className={`text-xs font-black tracking-wide ${toneText}`}>
          {title}
          {active && <span className="ml-1.5 rounded bg-ninja-gold px-1 py-px text-[10px] font-black text-ninja-bg">当前 · 第 {currentStep + 1} 步</span>}
        </span>
        <span className="text-[10px] text-slate-500">
          {items.length}/{total}
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {slots.map((item, i) =>
          item ? (
            <SlotChip key={item.id} item={item} tone={tone} />
          ) : (
            <div
              key={`empty-${phase}-${i}`}
              className="h-11 w-11 shrink-0 rounded-md border border-dashed border-slate-600/50 bg-ninja-bg/60"
            />
          ),
        )}
      </div>
    </div>
  );
}

export function TeamPanel({ side, view }: { side: Side; view: BpView }) {
  const isBlue = side === 'blue';
  const isTurn = view.currentSide === side && !view.isDone;
  const tone = isBlue ? 'blue' : 'red';

  return (
    <aside
      className={`flex flex-col gap-3 rounded-xl border p-3 transition-all duration-200 ${
        isTurn
          ? isBlue
            ? 'border-blue-500/70 bg-ninja-panel turn-glow-blue'
            : 'border-red-500/70 bg-ninja-panel turn-glow-red'
          : 'border-ninja-line bg-ninja-panel/70'
      }`}
    >
      {/* 头部 */}
      <header className="flex items-center gap-2">
        <span
          className={`flex h-8 w-8 items-center justify-center rounded-md text-base font-black text-white ${
            isBlue ? 'bg-blue-600' : 'bg-red-600'
          }`}
        >
          {isBlue ? '蓝' : '红'}
        </span>
        <div className="flex-1">
          <div className={`text-base font-black ${isBlue ? 'text-blue-400' : 'text-red-400'}`}>
            {SIDE_NAME[side]}
            <span className="ml-2 text-[10px] font-normal text-slate-500">{isBlue ? '房主' : '客机'}</span>
          </div>
          <div className="text-[10px] text-slate-500">
            {isTurn ? '⚡ 轮到本队行动' : view.isDone ? '—' : '等待中…'}
          </div>
        </div>
      </header>

      <Section
        title="🚫 禁用 Ban"
        phase="ban"
        total={4}
        items={view.bans[side]}
        active={view.phase === 'ban' && isTurn}
        tone={tone}
        currentStep={view.step}
      />
      <Section
        title="⚔️ 选择 Pick"
        phase="pick"
        total={6}
        items={view.picks[side]}
        active={view.phase === 'pick' && isTurn}
        tone={tone}
        currentStep={view.step}
      />
      <Section
        title="📜 秘卷"
        phase="scroll"
        total={3}
        items={view.scrolls[side]}
        active={view.phase === 'scroll' && isTurn}
        tone={tone}
        currentStep={view.step}
      />
      <Section
        title="🐾 通灵"
        phase="summon"
        total={3}
        items={view.summons[side]}
        active={view.phase === 'summon' && isTurn}
        tone={tone}
        currentStep={view.step}
      />
    </aside>
  );
}
