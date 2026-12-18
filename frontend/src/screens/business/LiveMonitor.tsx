import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Settings, Maximize, Clock, ShieldAlert, WifiOff } from 'lucide-react';
import { TableElement } from '../../components/ui/TableElement';
import { Button } from '../../components/ui/Button';
import { API_CONFIG } from '../../types';
import { useAuth } from '../../contexts/AuthContext';

const DEFAULT_TABLE_SIZE = 72;
const BKK = 'Asia/Bangkok';

interface MonitorTable {
  tableId: number;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  seats: number;
  status: 'available' | 'occupied' | 'reserved';
  yoloOccupied?: boolean;
  reservedByBooking?: boolean;
}

// Camera health reported by /api/monitor/ (added for the Mock Safie camera work).
interface MonitorCamera {
  status: 'online' | 'offline' | 'stale' | 'unknown' | 'not_configured';
  provider?: string;
  isMock?: boolean;
  lastFrameAt?: string | null;
  lastError?: string | null;
}

const API_BASE = API_CONFIG.BASE_URL;
const POLL_MS = 5000;

const BizLiveMonitor = () => {
  const { user, token } = useAuth();
  const navigate = useNavigate();
  const restaurantId = user?.restaurantId;
  const [selectedTable, setSelectedTable] = useState<number | null>(null);
  const [tables, setTables] = useState<MonitorTable[]>([]);
  const [loading, setLoading] = useState(true);
  const [connError, setConnError] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [camera, setCamera] = useState<MonitorCamera | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const canvasRef   = useRef<HTMLDivElement>(null);
  const [canvasDims, setCanvasDims] = useState({ w: 800, h: 520 });

  const fetchMonitor = useCallback(async () => {
    if (!restaurantId) return;
    try {
      const res = await fetch(`${API_BASE}${API_CONFIG.ENDPOINTS.MONITOR(restaurantId)}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setTables(data.tables || []);
      setCamera(data.camera || null);
      setLastUpdated(new Date());
      setConnError(false);
    } catch {
      setConnError(true);
    } finally {
      setLoading(false);
    }
  }, [restaurantId, token]);

  useEffect(() => {
    fetchMonitor();
    intervalRef.current = setInterval(fetchMonitor, POLL_MS);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [fetchMonitor]);

  // Track canvas pixel size so we can scale normalized coords correctly
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const w = el.offsetWidth  || 800;
      const h = el.offsetHeight || 520;
      setCanvasDims({ w, h });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const selectedData = tables.find(t => t.tableId === selectedTable);

  if (!restaurantId) {
    return (
      <div className="flex items-center justify-center h-screen text-gray-500">
        <p>No restaurant found. Please complete onboarding.</p>
      </div>
    );
  }

  return (
    <>
      <div className="bg-[#17231c] border-b border-white/10 flex items-center justify-between px-5 py-4 sm:px-8 sticky top-0 z-50 text-white shadow-md">
        <h1 className="font-bold text-lg flex items-center gap-2">
          <div className={`w-2 h-2 rounded-full ${connError ? 'bg-red-500' : 'bg-green-400 animate-pulse'}`}></div>
          Live Monitor
        </h1>
        <div className="flex items-center gap-2">
          {lastUpdated && !connError && (
            <span className="text-[10px] text-gray-400 font-medium">
              {lastUpdated.toLocaleTimeString('en-US', { timeZone: BKK, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })}
            </span>
          )}
          {connError && (
            <span className="flex items-center gap-1 text-[10px] text-red-400 font-medium">
              <WifiOff size={12} /> No signal
            </span>
          )}
          <button
            className="bg-white/10 p-2 rounded-full hover:bg-white/20"
            onClick={() => navigate('/biz/layout')}
            title="Setup Floor Plan"
          >
            <Settings size={20} />
          </button>
        </div>
      </div>

      {camera && (camera.isMock || (camera.status !== 'online' && camera.status !== 'not_configured')) && (
        <div
          className={`px-5 sm:px-8 py-2 text-xs font-medium flex flex-wrap items-center gap-2 ${
            camera.status === 'online' ? 'bg-sky-50 text-sky-800' : 'bg-amber-50 text-amber-800'
          }`}
          role="status"
        >
          {camera.isMock && (
            <span className="rounded bg-sky-600 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">Simulated camera</span>
          )}
          {camera.status === 'online'
            ? <span>Camera online{camera.isMock ? ' (Mock Safie, playing a recorded video)' : ''}.</span>
            : <span className="flex items-center gap-1">
                <WifiOff size={12} />
                Camera {camera.status === 'unknown' ? 'not checked yet' : camera.status}
                {camera.lastError ? ` (${camera.lastError.replace(/_/g, ' ')})` : ''}.
                {' '}AI occupancy is unknown; tables show their last known state.
              </span>}
        </div>
      )}

      <div
        ref={canvasRef}
        className="relative bg-[#1c2921] overflow-hidden"
        style={{ height: 'calc(100vh - 280px)', minHeight: 320 }}
      >
        <div className="absolute inset-0 bg-[radial-gradient(#4a5d50_1px,transparent_1px)] [background-size:24px_24px] opacity-40"></div>

        <div className="absolute top-4 right-4 flex gap-2 z-10">
          <button className="bg-white/10 backdrop-blur-md p-2 rounded-xl border border-white/20 text-white hover:bg-white/20">
            <Maximize size={18} />
          </button>
        </div>

        <div className="absolute inset-0 p-8">
          {loading && (
            <div className="absolute inset-0 flex items-center justify-center text-white/60 text-sm">
              Loading floor plan...
            </div>
          )}
          {tables.map(table => {
            const px = table.x * canvasDims.w;
            const py = table.y * canvasDims.h;
            const sz = Math.round((table.width || DEFAULT_TABLE_SIZE / canvasDims.w) * canvasDims.w);
            return (
              <div
                key={table.tableId}
                className="absolute transition-all duration-300 cursor-pointer"
                style={{ left: px, top: py }}
                onClick={() => setSelectedTable(prev => prev === table.tableId ? null : table.tableId)}
              >
                <TableElement
                  id={table.name}
                  seats={table.seats}
                  status={table.status}
                  selected={selectedTable === table.tableId}
                  size={sz || DEFAULT_TABLE_SIZE}
                />
              </div>
            );
          })}
        </div>
      </div>

      <div className="bg-white -mt-6 rounded-t-3xl shadow-[0_-8px_30px_-15px_rgba(0,0,0,0.1)] p-6 sm:px-8 relative z-20 flex-1 pb-24">
        {selectedData ? (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row justify-between gap-4 sm:items-center bg-gray-50 border border-gray-100 p-4 rounded-2xl mb-4">
              <div>
                <h2 className="font-bold text-lg text-gray-900 mb-1">{selectedData.name}</h2>
                <div className="flex items-center gap-2 text-sm font-medium text-gray-500">
                  <Clock size={14} /> {selectedData.seats} seats
                </div>
              </div>
              <div className="text-right">
                <span className={`text-[10px] font-bold px-3 py-1 rounded-full ${
                  selectedData.status === 'available' ? 'bg-green-100 text-green-700' :
                  selectedData.status === 'occupied'  ? 'bg-red-100 text-red-700'   : 'bg-yellow-100 text-yellow-700'
                }`}>
                  {selectedData.status.toUpperCase()}
                </span>
                <p className="text-[10px] text-gray-400 font-bold mt-2 flex items-center gap-1 justify-end">
                  <ShieldAlert size={10} /> Live Status
                  {selectedData.yoloOccupied && <span className="text-red-400 ml-1">· AI detected</span>}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className={`rounded-xl border p-3 ${selectedData.yoloOccupied ? 'border-red-100 bg-red-50' : 'border-emerald-100 bg-emerald-50'}`}>
                <p className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Physical occupancy · AI observation</p>
                <p className={`mt-1 text-sm font-bold ${selectedData.yoloOccupied ? 'text-red-700' : 'text-emerald-700'}`}>{selectedData.yoloOccupied ? 'Occupied detected' : 'No occupancy detected'}</p>
              </div>
              <div className={`rounded-xl border p-3 ${selectedData.reservedByBooking ? 'border-amber-100 bg-amber-50' : 'border-gray-200 bg-gray-50'}`}>
                <p className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Reservation schedule</p>
                <p className={`mt-1 text-sm font-bold ${selectedData.reservedByBooking ? 'text-amber-700' : 'text-gray-700'}`}>{selectedData.reservedByBooking ? 'Reserved in booking system' : 'No active reservation'}</p>
              </div>
            </div>

            <Button variant="secondary" fullWidth onClick={() => setSelectedTable(null)}>
              Clear Selection
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-center">
            <div className="bg-green-50 rounded-2xl p-4 border border-green-100">
              <p className="text-green-600 text-2xl font-bold mb-1">{tables.filter(t => t.status === 'available').length}</p>
              <p className="text-green-800 text-xs font-bold uppercase tracking-wider">Available</p>
            </div>
            <div className="bg-red-50 rounded-2xl p-4 border border-red-100">
              <p className="text-red-600 text-2xl font-bold mb-1">{tables.filter(t => t.status === 'occupied').length}</p>
              <p className="text-red-800 text-xs font-bold uppercase tracking-wider">Observed occupied</p>
            </div>
            <div className="bg-yellow-50 rounded-2xl p-4 border border-yellow-100">
              <p className="text-yellow-600 text-2xl font-bold mb-1">{tables.filter(t => t.status === 'reserved').length}</p>
              <p className="text-yellow-800 text-xs font-bold uppercase tracking-wider">Booked</p>
            </div>
          </div>
        )}
      </div>
    </>
  );
};

export default BizLiveMonitor;
