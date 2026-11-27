import type { Mode, Side } from '../types';
import { useBpStore, useBpView } from '../store/bpStore';
import { isMatchOver, TARGET_WINS, useRoomStore } from '../store/roomStore';
import { useAblyRoom } from '../hooks/useAblyRoom';

function ScoreButton({ side, onClick, disabled }: { side: Side; onClick: () => void; disabled: boolean }) {
  const isBlue = side === 'blue';
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={disabled ? '完成本局 BP（Ban/Pick/秘卷/通灵）后可记录胜方' : `记录${isBlue ? '蓝' : '红'}方本局胜利`}
      className={`rounded-lg border px-2.5 py-1 text-xs font-black transition-colors disabled:cursor-not-allowed disabled:opacity-30 ${
        isBlue
          ? 'border-blue-500/60 bg-blue-950/50 text-blue-300 hover:bg-blue-900/60'
          : 'border-red-500/60 bg-red-950/50 text-red-300 hover:bg-red-900/60'
      }`}
    >
      {isBlue ? '🔵 蓝胜' : '🔴 红胜'}
    </button>
  );
}

export function TopBar({ onOpenHistory, onOpenRoom }: { onOpenHistory: () => void; onOpenRoom: () => void }) {
  const { isHost, mode, score, setRole, setMode, recordRound, endMatch, newMatch } = useRoomStore();
  const view = useBpView();
  const { undo, reset, journal } = useBpStore();
  const { status, roomCode, isHostInRoom, peerOnline } = useAblyRoom();
  const connected = status === 'connected';
  const over = isMatchOver(score, mode);
  const winner: Side | null =
    score.blue >= TARGET_WINS[mode] ? 'blue' : score.red >= TARGET_WINS[mode] ? 'red' : null;

  return (
    <header className="border-b border-ninja-line bg-ninja-panel/80 backdrop-blur">
      <div className="mx-auto flex max-w-[1700px] flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
        {/* 标题 */}
        <h1 className="mr-1 flex items-center gap-1.5 text-base font-black text-ninja-gold">
          <span className="text-lg">🍥</span>
          武斗赛 BP 助手
        </h1>

        {/* 赛制切换（仅房主） */}
        <div className="flex overflow-hidden rounded-lg border border-ninja-line" title={isHost ? '切换赛制（会重置当前 BP）' : '仅房主可切换赛制'}>
          {(['BO3', 'BO5'] as Mode[]).map((m) => (
            <button
              key={m}
              type="button"
              disabled={!isHost}
              onClick={() => setMode(m)}
              className={`px-2.5 py-1 text-xs font-black transition-colors disabled:cursor-not-allowed ${
                mode === m
                  ? 'bg-ninja-gold text-ninja-bg'
                  : 'bg-ninja-panel2 text-slate-300 hover:text-ninja-gold disabled:hover:text-slate-300'
              }`}
            >
              {m === 'BO3' ? 'BO3 常规' : 'BO5 职业'}
            </button>
          ))}
        </div>

        {/* 大比分 */}
        <div className="flex items-center gap-2 rounded-lg border border-ninja-line bg-ninja-panel2 px-3 py-1">
          <span className="text-[10px] font-bold text-slate-400">大比分</span>
          <span className="text-sm font-black text-blue-400">{score.blue}</span>
          <span className="text-xs text-slate-500">:</span>
          <span className="text-sm font-black text-red-400">{score.red}</span>
          <span className="text-[10px] text-slate-500">（先得 {TARGET_WINS[mode]} 胜）</span>
        </div>

        {/* 记录本局胜方（线上房间中仅房主可记分） */}
        <div className="flex items-center gap-1">
          <ScoreButton
            side="blue"
            disabled={!view.isDone || over || (connected && !isHostInRoom)}
            onClick={() => recordRound('blue')}
          />
          <ScoreButton
            side="red"
            disabled={!view.isDone || over || (connected && !isHostInRoom)}
            onClick={() => recordRound('red')}
          />
        </div>

        {/* 操作按钮 */}
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={undo}
            disabled={!journal.length}
            title="撤销上一步"
            className="rounded-lg border border-ninja-line bg-ninja-panel2 px-2.5 py-1 text-xs font-bold text-slate-300 transition-colors hover:border-ninja-gold/60 hover:text-ninja-gold disabled:cursor-not-allowed disabled:opacity-30"
          >
            ↩ 撤销
          </button>
          <button
            type="button"
            onClick={reset}
            disabled={!journal.length}
            title="清空当前 BP（保留比分）"
            className="rounded-lg border border-ninja-line bg-ninja-panel2 px-2.5 py-1 text-xs font-bold text-slate-300 transition-colors hover:border-ninja-gold/60 hover:text-ninja-gold disabled:cursor-not-allowed disabled:opacity-30"
          >
            重置BP
          </button>
          <button
            type="button"
            onClick={newMatch}
            disabled={!isHost}
            title={isHost ? '清空比分与 BP，开始新比赛' : '仅房主可操作'}
            className="rounded-lg border border-ninja-line bg-ninja-panel2 px-2.5 py-1 text-xs font-bold text-slate-300 transition-colors hover:border-ninja-gold/60 hover:text-ninja-gold disabled:cursor-not-allowed disabled:opacity-30"
          >
            新比赛
          </button>
          <button
            type="button"
            onClick={onOpenHistory}
            title="历史对局"
            className="rounded-lg border border-ninja-line bg-ninja-panel2 px-2.5 py-1 text-xs font-bold text-slate-300 transition-colors hover:border-ninja-gold/60 hover:text-ninja-gold"
          >
            🕘 历史
          </button>
          {/* 房主/客机切换（线上房间中身份由房间决定） */}
          <button
            type="button"
            onClick={() => setRole(!isHost)}
            disabled={connected}
            title={connected ? '线上房间中身份由房间决定' : '切换身份：房主（蓝方）↔ 客机（红方）'}
            className={`rounded-lg border px-2.5 py-1 text-xs font-black transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              isHost
                ? 'border-blue-500/60 bg-blue-950/50 text-blue-300'
                : 'border-red-500/60 bg-red-950/50 text-red-300'
            }`}
          >
            {isHost ? '我是房主 · 蓝方' : '我是客机 · 红方'}
          </button>

          {/* 线上房间入口（连接后显示房间码 + 对手在线状态） */}
          <button
            type="button"
            onClick={onOpenRoom}
            title={
              connected
                ? `房间 ${roomCode}（${peerOnline ? '对手在线' : '等待对手'}，点击管理）`
                : '创建 / 加入线上房间'
            }
            className={`rounded-lg border px-2.5 py-1 text-xs font-black transition-colors ${
              connected
                ? 'border-emerald-500/60 bg-emerald-950/50 text-emerald-300'
                : 'border-ninja-gold/60 bg-amber-950/30 text-ninja-gold hover:bg-amber-950/50'
            }`}
          >
            {connected ? `🌐 ${roomCode} ${peerOnline ? '🟢' : '🟠'}` : '🌐 线上房间'}
          </button>
        </div>
      </div>

      {/* 比赛结束横幅 */}
      {over && winner && (
        <div className="border-t border-ninja-gold/40 bg-amber-950/40 px-3 py-2 text-center">
          <span className={`text-sm font-black ${winner === 'blue' ? 'text-blue-400' : 'text-red-400'}`}>
            🏆 比赛结束！{winner === 'blue' ? '蓝方' : '红方'} {score.blue}:{score.red} 获胜（{mode}）
          </span>
          {isHost && (
            <span className="ml-3 inline-flex gap-2">
              <button
                type="button"
                onClick={endMatch}
                className="rounded-md bg-ninja-gold px-2.5 py-0.5 text-xs font-black text-ninja-bg hover:bg-ninja-gold2"
              >
                保存到历史并开新局
              </button>
              <button
                type="button"
                onClick={newMatch}
                className="rounded-md border border-ninja-gold/60 px-2.5 py-0.5 text-xs font-black text-ninja-gold hover:bg-amber-950/60"
              >
                直接开新局
              </button>
            </span>
          )}
        </div>
      )}
    </header>
  );
}
