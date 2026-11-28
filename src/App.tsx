import { useEffect, useState } from 'react';
import { useCatalogStore } from './store/catalogStore';
import { useBpView } from './store/bpStore';
import { useAblyRoom } from './hooks/useAblyRoom';
import { TopBar } from './components/TopBar';
import { TeamPanel } from './components/TeamPanel';
import { PickPool } from './components/PickPool';
import { HistoryDrawer } from './components/HistoryDrawer';
import { RoomModal } from './components/RoomModal';

export default function App() {
  const load = useCatalogStore((s) => s.load);
  const view = useBpView();
  useAblyRoom(); // 注册线上房间的 store 订阅（幂等）
  const [historyOpen, setHistoryOpen] = useState(false);
  const [roomOpen, setRoomOpen] = useState(false);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="flex h-full flex-col">
      <TopBar onOpenHistory={() => setHistoryOpen(true)} onOpenRoom={() => setRoomOpen(true)} />

      <main className="mx-auto grid w-full max-w-[1700px] flex-1 grid-cols-1 gap-2 overflow-y-auto overflow-x-hidden p-2 lg:grid-cols-[minmax(240px,1fr)_minmax(440px,2fr)_minmax(240px,1fr)] lg:overflow-hidden">
        <div className="order-2 lg:order-1 lg:min-h-0 lg:overflow-y-auto">
          <TeamPanel side="blue" view={view} />
        </div>
        <div className="order-1 flex min-h-0 lg:order-2 lg:h-full">
          <PickPool />
        </div>
        <div className="order-3 lg:min-h-0 lg:overflow-y-auto">
          <TeamPanel side="red" view={view} />
        </div>
      </main>

      <HistoryDrawer open={historyOpen} onClose={() => setHistoryOpen(false)} />
      <RoomModal open={roomOpen} onClose={() => setRoomOpen(false)} />
    </div>
  );
}
