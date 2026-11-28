import { useState } from 'react';
import type { CatalogKind, Rank } from '../types';
import { NEUTRAL_PLACEHOLDER_CLASS, RANK_BADGE_CLASS, RANK_PLACEHOLDER_CLASS } from '../lib/rankStyle';

export interface EntityCardProps {
  kind: CatalogKind;
  id: string;
  name: string;
  sub?: string;
  rank?: Rank | null;
  rare?: boolean;
  img: string;
  /** 已占用标签（已Ban/已选/已禁），非空则灰显 */
  usedLabel?: string;
  /** 不可点击原因提示 */
  disabledReason?: string;
  onClick?: () => void;
}

/**
 * 候选池通用卡片：
 *  - 图片加载失败 → 首字 + 稀有度颜色背景占位
 *  - 已占用 → 灰显 + 角标
 *  - 忍者显示稀有度徽章与「稀有」标记
 */
export function EntityCard({
  name,
  sub,
  rank,
  rare,
  img,
  usedLabel,
  disabledReason,
  onClick,
}: EntityCardProps) {
  const [imgError, setImgError] = useState(false);
  const used = Boolean(usedLabel);
  const clickable = !used && !disabledReason && Boolean(onClick);
  const placeholderClass = rank ? RANK_PLACEHOLDER_CLASS[rank] : NEUTRAL_PLACEHOLDER_CLASS;

  return (
    <button
      type="button"
      onClick={clickable ? onClick : undefined}
      disabled={!clickable}
      title={disabledReason ?? (used ? usedLabel : `${name}${sub ? ` · ${sub}` : ''}`)}
      className={`group relative flex flex-col items-center gap-1 rounded-lg border p-2 transition-all duration-150 text-left
        ${
          used
            ? 'border-ninja-line bg-ninja-panel opacity-40 grayscale cursor-not-allowed'
            : clickable
              ? 'border-ninja-line bg-ninja-panel hover:border-ninja-gold hover:-translate-y-0.5 hover:shadow-[0_0_14px_rgba(245,166,35,0.25)] cursor-pointer'
              : 'border-ninja-line bg-ninja-panel opacity-60 cursor-not-allowed'
        }`}
    >
      {/* 头像 / 占位 */}
      <div
        className={`relative aspect-square w-full overflow-hidden rounded-md ${placeholderClass} flex items-center justify-center`}
      >
        {!imgError ? (
          <img
            src={img}
            alt={name}
            loading="lazy"
            decoding="async"
            draggable={false}
            onError={() => setImgError(true)}
            className="h-full w-full object-cover"
          />
        ) : (
          <span className="text-2xl font-black">{name.charAt(0)}</span>
        )}
        {/* 稀有形态标记 */}
        {rare && !used && (
          <span className="absolute left-0.5 top-0.5 rounded-sm bg-amber-400 px-1 text-[10px] font-black leading-4 text-amber-950">
            ✦稀有
          </span>
        )}
        {/* 已占用角标 */}
        {used && (
          <span className="absolute inset-0 flex items-center justify-center bg-black/55">
            <span className="rotate-[-12deg] rounded border border-ninja-gold bg-ninja-bg/90 px-1.5 py-0.5 text-xs font-black text-ninja-gold">
              {usedLabel}
            </span>
          </span>
        )}
      </div>

      {/* 名称 + 形态 */}
      <div className="w-full min-w-0">
        <div className="truncate text-center text-xs font-bold leading-tight">{name}</div>
        {sub && <div className="truncate text-center text-[10px] leading-tight text-slate-400">{sub}</div>}
      </div>

      {/* 稀有度徽章 */}
      {rank && (
        <span
          className={`absolute right-1 top-1 rounded-sm px-1 text-[11px] font-black leading-4 shadow ${RANK_BADGE_CLASS[rank]}`}
        >
          {rank}
        </span>
      )}
    </button>
  );
}
