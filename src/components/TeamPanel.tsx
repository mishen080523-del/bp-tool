import { useState } from 'react';
import type { ReactNode } from 'react';
import type { Item, Phase, Side } from '../types';
import { SIDE_NAME } from '../types';
import type { BpView } from '../store/bpLogic';
import { useBpStore } from '../store/bpStore';
import { useRoomStore } from '../store/roomStore';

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

/** 盲选未公开占位：对方已选但未互相公开前不可见 */
function HiddenSlot() {
  return (
    <div
      title="盲选阶段，对方选择尚未公开"
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-dashed border-slate-600/60 bg-ninja-bg/60"
    >
      <span className="text-[10px] font-black text-slate-500">？？？</span>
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
  hidden,
  activeText,
  footer,
}: {
  title: string;
  phase: Phase;
  total: number;
  items: Item[];
  active: boolean;
  tone: 'blue' | 'red';
  currentStep: number;
  hidden?: boolean;
  activeText?: string;
  footer?: ReactNode;
}) {
  const slots = hidden ? Array.from({ length: total }, () => null) : Array.from({ length: total }, (_, i) => items[i] ?? null);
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
          {active && (
            <span className="ml-1.5 rounded bg-ninja-gold px-1 py-px text-[10px] font-black text-ninja-bg">
              {activeText ?? `当前 · 第 ${currentStep + 1} 步`}
            </span>
          )}
          {hidden && <span className="ml-1.5 rounded bg-slate-700 px-1 py-px text-[10px] font-black text-slate-300">未公开</span>}
        </span>
        <span className="text-[10px] text-slate-500">
          {hidden ? '盲选中' : `${items.length}/${total}`}
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {slots.map((item, i) =>
          item ? (
            <SlotChip key={item.id} item={item} tone={tone} />
          ) : hidden ? (
            <HiddenSlot key={`hidden-${phase}-${i}`} />
          ) : (
            <div
              key={`empty-${phase}-${i}`}
              className="h-11 w-11 shrink-0 rounded-md border border-dashed border-slate-600/50 bg-ninja-bg/60"
            />
          ),
        )}
      </div>
      {footer}
    </div>
  );
}

/** 盲选阶段的就绪按钮 / 状态（仅在到达秘卷/通灵阶段后展示） */
function ReadyFooter({
  isLocal,
  count,
  ready,
  revealed,
  onReady,
}: {
  isLocal: boolean;
  count: number;
  ready: boolean;
  revealed: boolean;
  onReady: () => void;
}) {
  if (revealed) {
    return <div className="mt-1.5 text-center text-[10px] font-black text-emerald-400">🔓 已公开</div>;
  }
  if (!isLocal) {
    return (
      <div className="mt-1.5 text-center text-[10px] font-bold text-slate-500">
        {ready ? '✅ 对方已就绪' : '对方选择中…'}
      </div>
    );
  }
  if (count >= 3) {
    return ready ? (
      <div className="mt-1.5 rounded-md border border-amber-500/40 bg-amber-950/30 py-1.5 text-center text-[10px] font-black text-amber-400">
        ⏳ 已就绪 · 等待对方
      </div>
    ) : (
      <button
        type="button"
        onClick={onReady}
        className="mt-1.5 w-full rounded-md bg-ninja-gold py-1.5 text-xs font-black text-ninja-bg transition-colors hover:bg-ninja-gold2"
      >
        ✅ 准备就绪
      </button>
    );
  }
  return (
    <div className="mt-1.5 text-center text-[10px] text-slate-500">
      已选 {count}/3
    </div>
  );
}

export function TeamPanel({ side, view }: { side: Side; view: BpView }) {
  const isHost = useRoomStore((s) => s.isHost);
  const setReady = useBpStore((s) => s.setReady);
  const localSide: Side = isHost ? 'blue' : 'red';
  const isBlue = side === 'blue';
  const isLocal = side === localSide;
  const isTurn = view.currentSide === side && !view.isDone;
  const tone = isBlue ? 'blue' : 'red';

  // 盲选：秘卷/通灵在「对方」面板上隐藏，直到双方都点击“准备就绪”才互相公开
  const opponent = side !== localSide;
  const scrollHidden = opponent && !view.scrollsRevealed;
  const summonHidden = opponent && !view.summonsRevealed;

  // 盲选阶段该方是否已就绪（锁死）
  const sideReady = isBlue ? view.isBlueReady : view.isRedReady;
  const reachedAlt = view.phase === 'scroll' || view.phase === 'summon' || view.isDone;

  const scrollFooter = reachedAlt ? (
    <ReadyFooter
      isLocal={isLocal}
      count={view.scrolls[side].length}
      ready={sideReady}
      revealed={view.scrollsRevealed}
      onReady={() => setReady(side)}
    />
  ) : null;

  const summonFooter = reachedAlt ? (
    <ReadyFooter
      isLocal={isLocal}
      count={view.summons[side].length}
      ready={sideReady}
      revealed={view.summonsRevealed}
      onReady={() => setReady(side)}
    />
  ) : null;

  // 盲选阶段：本地方在自己的面板上高亮，直到其点下“就绪”
  const scrollActive = view.phase === 'scroll' && isLocal && !view.scrollsRevealed && !sideReady;
  const summonActive = view.phase === 'summon' && isLocal && !view.summonsRevealed && !sideReady;

  const headerHint = isTurn
    ? '⚡ 轮到本队行动'
    : scrollActive || summonActive
      ? '🔒 本队盲选中'
      : sideReady && !view.isDone
        ? '⏳ 已就绪 · 等待对方'
        : view.isDone
          ? '—'
          : opponent
            ? '等待对方…'
            : '等待中…';

  return (
    <aside
      className={`flex flex-col gap-3 rounded-xl border p-3 transition-all duration-200 ${
        isTurn
          ? isBlue
            ? 'border-blue-500/70 bg-ninja-panel turn-glow-blue'
            : 'border-red-500/70 bg-ninja-panel turn-glow-red'
          : scrollActive || summonActive
            ? isBlue
              ? 'border-blue-500/50 bg-ninja-panel'
              : 'border-red-500/50 bg-ninja-panel'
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
            <span className="ml-2 text-[10px] font-normal text-slate-500">
              {isLocal ? (isBlue ? '房主' : '客机') : '对方'}
            </span>
          </div>
          <div className="text-[10px] text-slate-500">{headerHint}</div>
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
        active={scrollActive}
        tone={tone}
        currentStep={view.step}
        activeText={`盲选中 · ${view.scrolls[side].length}/3`}
        hidden={scrollHidden}
        footer={scrollFooter}
      />
      <Section
        title="🐾 通灵"
        phase="summon"
        total={3}
        items={view.summons[side]}
        active={summonActive}
        tone={tone}
        currentStep={view.step}
        activeText={`盲选中 · ${view.summons[side].length}/3`}
        hidden={summonHidden}
        footer={summonFooter}
      />
    </aside>
  );
}
