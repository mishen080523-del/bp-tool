import { useState } from 'react';
import { createRoom, joinRoom, leaveRoom, normalizeRoomCode, useAblyRoom } from '../hooks/useAblyRoom';

/** 线上房间：创建（房主·蓝方）/ 输入房间码加入（客机·红方） */
export function RoomModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { status, error, roomCode, isHostInRoom, peerOnline } = useAblyRoom();
  const [joinInput, setJoinInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const connected = status === 'connected';
  const connecting = status === 'connecting';

  const handleCreate = async () => {
    setBusy(true);
    await createRoom();
    setBusy(false);
  };

  const handleJoin = async () => {
    setBusy(true);
    await joinRoom(joinInput);
    setBusy(false);
  };

  const handleCopy = async () => {
    if (!roomCode) return;
    try {
      await navigator.clipboard.writeText(roomCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* 剪贴板不可用时忽略 */
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-label="线上房间">
      <div className="absolute inset-0 bg-black/70" onClick={connected ? undefined : onClose} />
      <div className="relative w-full max-w-sm rounded-xl border border-ninja-line bg-ninja-bg p-5 shadow-2xl">
        <header className="mb-4 flex items-center gap-2">
          <h2 className="flex-1 text-base font-black text-ninja-gold">🌐 线上房间</h2>
          {!connecting && (
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-ninja-line px-2 py-0.5 text-[10px] text-slate-400 hover:text-ninja-gold"
            >
              ✕
            </button>
          )}
        </header>

        {error && (
          <div className="mb-3 rounded-lg border border-red-500/40 bg-red-950/40 px-3 py-2 text-xs text-red-300">
            {error}
          </div>
        )}

        {!connected ? (
          <div className="space-y-4">
            {/* 创建房间 */}
            <div className="rounded-lg border border-blue-500/40 bg-blue-950/20 p-3">
              <div className="mb-1 text-xs font-black text-blue-300">创建房间 · 我是房主（蓝方）</div>
              <p className="mb-2 text-[10px] text-slate-400">生成 6 位房间码，分享给客机（红方）加入</p>
              <button
                type="button"
                onClick={handleCreate}
                disabled={busy || connecting}
                className="w-full rounded-lg bg-blue-600 py-2 text-xs font-black text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {connecting ? '连接中…' : '创建房间'}
              </button>
            </div>

            {/* 加入房间 */}
            <div className="rounded-lg border border-red-500/40 bg-red-950/20 p-3">
              <div className="mb-1 text-xs font-black text-red-300">加入房间 · 我是客机（红方）</div>
              <div className="mb-2 flex gap-2">
                <input
                  value={joinInput}
                  onChange={(e) => setJoinInput(normalizeRoomCode(e.target.value))}
                  onKeyDown={(e) => e.key === 'Enter' && !busy && !connecting && handleJoin()}
                  placeholder="输入 6 位房间码"
                  maxLength={6}
                  className="min-w-0 flex-1 rounded-lg border border-ninja-line bg-ninja-panel2 px-3 py-2 text-center font-mono text-sm font-black uppercase tracking-[0.3em] text-ninja-gold outline-none placeholder:text-xs placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-500 focus:border-red-500/60"
                />
                <button
                  type="button"
                  onClick={handleJoin}
                  disabled={busy || connecting || joinInput.length !== 6}
                  className="rounded-lg bg-red-600 px-3 py-2 text-xs font-black text-white transition-colors hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {connecting ? '…' : '加入'}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="rounded-lg border border-ninja-gold/50 bg-amber-950/20 p-4 text-center">
              <div className="mb-1 text-[10px] text-slate-400">房间码</div>
              <div className="flex items-center justify-center gap-2">
                <span className="font-mono text-3xl font-black tracking-[0.35em] text-ninja-gold">
                  {roomCode}
                </span>
                <button
                  type="button"
                  onClick={handleCopy}
                  title="复制房间码"
                  className="rounded border border-ninja-line px-1.5 py-0.5 text-[10px] text-slate-400 hover:text-ninja-gold"
                >
                  {copied ? '已复制 ✓' : '复制'}
                </button>
              </div>
              <div className="mt-2 text-xs font-black">
                <span className={isHostInRoom ? 'text-blue-400' : 'text-red-400'}>
                  {isHostInRoom ? '房主 · 蓝方' : '客机 · 红方'}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 rounded-lg border border-ninja-line bg-ninja-panel px-3 py-2">
              <span
                className={`h-2 w-2 rounded-full ${
                  peerOnline ? 'bg-emerald-400 animate-pulse-glow' : 'bg-slate-600'
                }`}
              />
              <span className="flex-1 text-xs text-slate-300">
                {peerOnline
                  ? isHostInRoom
                    ? '客机已加入，可以开始 BP！'
                    : '房主在线，可以开始 BP！'
                  : isHostInRoom
                    ? '等待客机加入…'
                    : '等待房主…'}
              </span>
            </div>

            <button
              type="button"
              onClick={leaveRoom}
              className="w-full rounded-lg border border-red-500/50 py-2 text-xs font-black text-red-400 transition-colors hover:bg-red-950/40"
            >
              离开房间
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
