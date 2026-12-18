import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router';
import { Rnd } from 'react-rnd';
import { Button } from '../../components/ui/Button';
import { Loader, AlertCircle, Download, Trash2, Save } from 'lucide-react';
import type { LayoutTable, DetectionTable, Booking, MergedTableData } from '../../types';
import { API_CONFIG } from '../../types';
import { useAuth } from '../../contexts/AuthContext';

/** API Configuration */
const API = API_CONFIG.BASE_URL;
const MIN_SIZE = 24; // px

/** Types */
type TableStatus = 'available' | 'occupied' | 'reserved';

interface NewTable {
  tempId: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Utilities */
function mergeTableData(
  layoutTable: LayoutTable,
  detectionMap: Map<number, DetectionTable>,
  bookingMap: Map<number, Booking>
): MergedTableData {
  const detection = detectionMap.get(layoutTable.id);
  const booking = bookingMap.get(layoutTable.id);

  let status: TableStatus = 'available';
  if (detection?.isOccupied) {
    status = 'occupied';
  } else if (booking) {
    status = 'reserved';
  }

  return {
    ...layoutTable,
    status,
    statusComputed: status,
    isOccupied: detection?.isOccupied ?? false,
    isCurrentlyOccupied: detection?.isOccupied ?? false,
    booking,
    activeBooking: booking,
  };
}

function getStatusColor(status: TableStatus): string {
  switch (status) {
    case 'occupied':
      return 'border-red-500 bg-red-500/30';
    case 'reserved':
      return 'border-yellow-500 bg-yellow-500/30';
    case 'available':
    default:
      return 'border-green-500 bg-green-500/30';
  }
}

function getStatusLabel(status: TableStatus): string {
  switch (status) {
    case 'occupied':
      return '🔴 Occupied';
    case 'reserved':
      return '🟡 Reserved';
    case 'available':
    default:
      return '🟢 Available';
  }
}

function useImageNaturalSize(src: string) {
  const [size, setSize] = useState({ width: 1, height: 1, loaded: false, error: false });
  useEffect(() => {
    let cancelled = false;
    const img = new window.Image();
    img.onload = () => {
      if (!cancelled) setSize({ width: img.naturalWidth, height: img.naturalHeight, loaded: true, error: false });
    };
    img.onerror = () => {
      if (!cancelled) setSize({ width: 1, height: 1, loaded: false, error: true });
    };
    img.src = src;
    return () => { cancelled = true; };
  }, [src]);
  return size;
}

/** Main Component */
const CCTVTableMapping: React.FC = () => {
  const params = useParams<{ id?: string }>();
  const { user, token } = useAuth();
  const routeRestaurantId = Number(params.id);
  const selectedRestaurantId = Number.isFinite(routeRestaurantId) && routeRestaurantId > 0
    ? routeRestaurantId
    : (user?.restaurantId ?? null);

  // State - Tables
  const [tables, setTables] = useState<MergedTableData[]>([]);
  const [newTables, setNewTables] = useState<NewTable[]>([]);
  const [selectedNewTableId, setSelectedNewTableId] = useState<string | null>(null);
  const [selectedExistingTableId, setSelectedExistingTableId] = useState<number | null>(null);
  const [hasPendingChanges, setHasPendingChanges] = useState(false);

  // State - UI
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [drawStart, setDrawStart] = useState<{ x: number; y: number } | null>(null);
  const [drawRect, setDrawRect] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const [nextTableNumber, setNextTableNumber] = useState(1);

  // Image and container refs
  const containerRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [displayedSize, setDisplayedSize] = useState({ width: 1, height: 1 });
  const [imgTimestamp, setImgTimestamp] = useState(Date.now());
  const hasPendingChangesRef = useRef(false);

  const setPendingChanges = (value: boolean) => {
    hasPendingChangesRef.current = value;
    setHasPendingChanges(value);
  };

  // Image
  const CCTV_IMAGE_URL = selectedRestaurantId !== null ? `${API}/api/camera/frame/${selectedRestaurantId}/` : '';
  const imageUrl = CCTV_IMAGE_URL ? `${CCTV_IMAGE_URL}?t=${imgTimestamp}` : '';
  const { width: naturalWidth, height: naturalHeight, loaded: imageLoaded, error: imageError } = useImageNaturalSize(imageUrl);

  /** Fetch all table data and merge */
  const fetchAllTableData = useCallback(async () => {
    if (selectedRestaurantId === null) {
      setTables([]);
      return;
    }
    try {
      setLoading(true);
      setError(null);

      const [layoutRes, detectionRes, bookingsRes] = await Promise.all([
        fetch(`${API}/api/layout/${selectedRestaurantId}/`),
        fetch(`${API}/api/detection/${selectedRestaurantId}/`),
        fetch(`${API}/api/bookings/${selectedRestaurantId}/`),
      ]);

      const layoutData = layoutRes.ok ? await layoutRes.json() : { tables: [] };
      const detectionData = detectionRes.ok ? await detectionRes.json() : { zones: [] };
      const bookingsData = bookingsRes.ok ? await bookingsRes.json() : { bookings: [] };
      const detections = detectionData.zones ?? detectionData.detections ?? [];

      const detectionMap = new Map<number, DetectionTable>(
        detections.map((d: DetectionTable) => [d.tableId, d])
      );
      const bookingMap = new Map<number, Booking>(
        bookingsData.bookings.map((b: Booking) => [b.tableId, b])
      );

      // Merge data
      const merged = layoutData.tables.map((table: LayoutTable) =>
        mergeTableData(table, detectionMap, bookingMap)
      );
      // Do not replace locally edited geometry during the background refresh.
      // The original mapper kept the active interaction state until Save.
      if (!hasPendingChangesRef.current) {
        setTables(merged);
        const maxNum = Math.max(0, ...layoutData.tables.map((t: LayoutTable) => parseInt(t.name.replace(/\D/g, '')) || 0));
        setNextTableNumber(maxNum + 1);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load tables');
      console.error('Fetch error:', err);
    } finally {
      setLoading(false);
    }
  }, [selectedRestaurantId]);

  /** Save layout */
  const saveLayout = useCallback(async () => {
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      // Coords are already normalized (0–1) from getBoundingClientRect() drawing.
      // Merge existing saved tables with newly drawn tables so nothing is lost.
      const payload = {
        restaurantId: selectedRestaurantId,
        // imageWidth/imageHeight omitted → backend defaults to 1 (treats as already normalized)
        tables: [
          // Keep all existing saved zones
          ...tables.map(t => ({
            id: t.id,
            name: t.name,
            seats: t.seats,
            x: t.x,
            y: t.y,
            width: t.width,
            height: t.height,
          })),
          // Append newly drawn zones
          ...newTables.map(t => ({
            name: t.name,
            seats: 2,
            x: t.x,
            y: t.y,
            width: t.width,
            height: t.height,
          })),
        ],
      };
      console.log('[CCTVTableMapping] saveLayout payload:', payload);
      const res = await fetch(`${API}/api/layout/save/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error ?? `Save failed (${res.status})`);
      }
      setSuccess('Layout saved!');
      setNewTables([]);
      setSelectedNewTableId(null);
      setSelectedExistingTableId(null);
      setPendingChanges(false);
      setTimeout(() => setSuccess(null), 2000);
      await fetchAllTableData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save layout');
    } finally {
      setLoading(false);
    }
  }, [newTables, tables, fetchAllTableData, selectedRestaurantId]);

  /** Container resize listener */
  useEffect(() => {
    function updateSize() {
      if (imgRef.current) {
        setDisplayedSize({
          width: imgRef.current.offsetWidth,
          height: imgRef.current.offsetHeight,
        });
      }
    }
    updateSize();
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  /** Update displayed size when image loads */
  useEffect(() => {
    if (imgRef.current && imageLoaded) {
      setDisplayedSize({
        width: imgRef.current.offsetWidth,
        height: imgRef.current.offsetHeight,
      });
    }
  }, [imageLoaded, naturalWidth, naturalHeight]);

  /** Polling for data updates */
  useEffect(() => {
    if (selectedRestaurantId === null) {
      setLoading(false);
      return;
    }
    setPendingChanges(false);
    setSelectedExistingTableId(null);
    setSelectedNewTableId(null);
    fetchAllTableData();
    const interval = setInterval(fetchAllTableData, 5000);
    return () => clearInterval(interval);
  }, [fetchAllTableData, selectedRestaurantId]);

  /** Drawing logic */
  const handleMouseDown = (e: React.MouseEvent) => {
    if (!imageLoaded || !imgRef.current) return;
    // Rnd controls own pointer events. Let them select, drag and resize without
    // also starting a new drawing operation on the canvas beneath them.
    if ((e.target as HTMLElement).closest('.mapping-zone')) return;
    const rect = imgRef.current.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    setDrawStart({ x, y });
    setDrawRect({ x, y, width: 0, height: 0 });
    setSelectedExistingTableId(null);
    setSelectedNewTableId(null);
    setDrawing(true);
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!drawing || !drawStart || !imgRef.current) return;
    const rect = imgRef.current.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    setDrawRect({
      x: Math.min(drawStart.x, x),
      y: Math.min(drawStart.y, y),
      width: Math.abs(x - drawStart.x),
      height: Math.abs(y - drawStart.y),
    });
  };

  const handleMouseUp = () => {
    const minW = MIN_SIZE / displayedSize.width;
    const minH = MIN_SIZE / displayedSize.height;
    if (drawing && drawRect && drawRect.width > minW && drawRect.height > minH) {
      const tempId = `new-${Date.now()}`;
      setNewTables(prev => [...prev, {
        tempId,
        name: `Table ${nextTableNumber}`,
        x: drawRect.x,
        y: drawRect.y,
        width: drawRect.width,
        height: drawRect.height,
      }]);
      setNextTableNumber(prev => prev + 1);
      setSelectedNewTableId(tempId);
      setSelectedExistingTableId(null);
      setPendingChanges(true);
    }
    setDrawing(false);
    setDrawStart(null);
    setDrawRect(null);
  };

  /** New table management */
  const updateNewTable = (tempId: string, updates: Partial<NewTable>) => {
    setNewTables(prev => prev.map(t => (t.tempId === tempId ? { ...t, ...updates } : t)));
    setPendingChanges(true);
  };

  const deleteNewTable = (tempId: string) => {
    setNewTables(prev => prev.filter(t => t.tempId !== tempId));
    if (selectedNewTableId === tempId) setSelectedNewTableId(null);
    setPendingChanges(true);
  };

  const updateExistingTable = (tableId: number, updates: Pick<LayoutTable, 'x' | 'y' | 'width' | 'height'>) => {
    // A plain click also fires Rnd's onDragStop; only flag a change when the zone moved or resized.
    const current = tables.find(table => table.id === tableId);
    const EPS = 0.001; // ~0.1% of the image: below one pixel at typical sizes
    if (
      current &&
      Math.abs(current.x - updates.x) < EPS &&
      Math.abs(current.y - updates.y) < EPS &&
      Math.abs(current.width - updates.width) < EPS &&
      Math.abs(current.height - updates.height) < EPS
    ) return;
    setTables(prev => prev.map(table => table.id === tableId ? { ...table, ...updates } : table));
    setPendingChanges(true);
  };

  const deleteExistingTable = (tableId: number) => {
    setTables(prev => prev.filter(table => table.id !== tableId));
    setSelectedExistingTableId(null);
    setPendingChanges(true);
  };

  const autoFillZones = async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const response = await fetch(`${API}${API_CONFIG.ENDPOINTS.BIZ_AUTOFILL_ZONES}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({}),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? `Auto Fill failed (${response.status})`);
      setSuccess(`Auto-filled ${data.count ?? data.zones?.length ?? 0} zone${(data.count ?? data.zones?.length ?? 0) === 1 ? '' : 's'} from the layout.`);
      await fetchAllTableData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to auto-fill zones');
    } finally {
      setLoading(false);
    }
  };

  const refreshImage = () => setImgTimestamp(Date.now());

  if (selectedRestaurantId === null) {
    return (
      <div className="p-8 text-center text-gray-500">
        <AlertCircle size={40} className="mx-auto mb-3 opacity-40" />
        <p className="font-medium">No restaurant found. Complete onboarding first.</p>
      </div>
    );
  }

  // --- Render ---
  return (
    <div className="flex flex-col md:flex-row gap-6 p-4">
      {/* MAIN CCTV CANVAS */}
      <div className="flex-1 flex flex-col items-center">
        <div className="relative w-full max-w-3xl border border-gray-300 rounded-lg overflow-hidden bg-black">
          <div
            ref={containerRef}
            className="relative w-full cursor-crosshair"
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            style={{ userSelect: drawing ? 'none' : 'auto' }}
          >
            {/* Loading state */}
            {!imageLoaded && !imageError && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/80 z-10">
                <Loader size={32} className="animate-spin text-gray-400" />
              </div>
            )}

            {/* Error state */}
            {imageError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/80 z-10">
                <AlertCircle size={32} className="text-red-500 mb-2" />
                <span className="text-red-200 font-bold">Failed to load CCTV image</span>
                <Button className="mt-4" onClick={refreshImage}>Retry</Button>
              </div>
            )}

            {/* Image */}
            <img
              ref={imgRef}
              src={imageUrl}
              alt="CCTV"
              className="w-full h-auto select-none pointer-events-none"
              draggable={false}
              style={{ display: imageLoaded && !imageError ? 'block' : 'none' }}
            />

            {/* SAVED TABLES (with status) */}
            {imageLoaded &&
              !imageError &&
              tables.map(table => (
                <Rnd
                  key={table.id}
                  size={{
                    width: Math.max(MIN_SIZE, table.width * displayedSize.width),
                    height: Math.max(MIN_SIZE, table.height * displayedSize.height),
                  }}
                  position={{
                    x: table.x * displayedSize.width,
                    y: table.y * displayedSize.height,
                  }}
                  onDragStart={() => {
                    setSelectedExistingTableId(table.id);
                    setSelectedNewTableId(null);
                  }}
                  onResizeStart={() => {
                    setSelectedExistingTableId(table.id);
                    setSelectedNewTableId(null);
                  }}
                  onDragStop={(_, data) => updateExistingTable(table.id, {
                    x: data.x / displayedSize.width,
                    y: data.y / displayedSize.height,
                    width: table.width,
                    height: table.height,
                  })}
                  onResizeStop={(_, __, ref, ___, position) => updateExistingTable(table.id, {
                    x: position.x / displayedSize.width,
                    y: position.y / displayedSize.height,
                    width: ref.offsetWidth / displayedSize.width,
                    height: ref.offsetHeight / displayedSize.height,
                  })}
                  bounds="parent"
                  enableResizing={true}
                  disableDragging={false}
                  minWidth={MIN_SIZE}
                  minHeight={MIN_SIZE}
                  className={`mapping-zone border-2 ${getStatusColor(table.status ?? 'available')} ${
                    selectedExistingTableId === table.id ? 'ring-2 ring-blue-400' : ''
                  }`}
                >
                  <div className="absolute -top-6 left-0 bg-black/80 text-white px-2 py-1 rounded text-[10px] font-bold whitespace-nowrap">
                    {table.name}
                  </div>
                  <div
                    className="absolute inset-0 flex flex-col items-center justify-center text-xs font-bold text-white drop-shadow cursor-pointer"
                    onClick={event => {
                      event.stopPropagation();
                      setSelectedExistingTableId(table.id);
                      setSelectedNewTableId(null);
                    }}
                  >
                    <div>{getStatusLabel(table.status ?? 'available')}</div>
                    {table.booking && <div className="text-[9px] mt-1">{table.booking.customer}</div>}
                  </div>
                </Rnd>
              ))}

            {/* NEW TABLES (draggable) */}
            {imageLoaded &&
              !imageError &&
              newTables.map(table => (
                <Rnd
                  key={table.tempId}
                  size={{
                    width: table.width * displayedSize.width,
                    height: table.height * displayedSize.height,
                  }}
                  position={{
                    x: table.x * displayedSize.width,
                    y: table.y * displayedSize.height,
                  }}
                  onDragStart={() => {
                    setSelectedNewTableId(table.tempId);
                    setSelectedExistingTableId(null);
                  }}
                  onResizeStart={() => {
                    setSelectedNewTableId(table.tempId);
                    setSelectedExistingTableId(null);
                  }}
                  onDragStop={(_, d) => {
                    updateNewTable(table.tempId, {
                      x: d.x / displayedSize.width,
                      y: d.y / displayedSize.height,
                    });
                  }}
                  onResizeStop={(_, __, ref, ___, pos) => {
                    updateNewTable(table.tempId, {
                      x: pos.x / displayedSize.width,
                      y: pos.y / displayedSize.height,
                      width: ref.offsetWidth / displayedSize.width,
                      height: ref.offsetHeight / displayedSize.height,
                    });
                  }}
                  bounds="parent"
                  className={`mapping-zone border-2 border-blue-500 bg-blue-500/30 ${
                    selectedNewTableId === table.tempId ? 'ring-2 ring-blue-400' : ''
                  }`}
                  enableResizing={true}
                  disableDragging={false}
                  minWidth={MIN_SIZE}
                  minHeight={MIN_SIZE}
                >
                  <div
                    className="w-full h-full flex items-center justify-center text-xs font-bold text-blue-900 cursor-pointer"
                    onClick={event => {
                      event.stopPropagation();
                      setSelectedNewTableId(table.tempId);
                      setSelectedExistingTableId(null);
                    }}
                  >
                    ⭘ {table.name}
                  </div>
                </Rnd>
              ))}

            {/* DRAW RECTANGLE PREVIEW */}
            {drawing && drawRect && (
              <div
                className="absolute border-2 border-blue-400 bg-blue-200/30 pointer-events-none"
                style={{
                  left: `${drawRect.x * 100}%`,
                  top: `${drawRect.y * 100}%`,
                  width: `${drawRect.width * 100}%`,
                  height: `${drawRect.height * 100}%`,
                }}
              />
            )}
          </div>
        </div>

        {/* ACTIONS */}
        <div className="flex gap-2 mt-4">
          <Button
            className="gap-2 bg-green-600 hover:bg-green-700 text-sm"
            onClick={saveLayout}
            disabled={loading || !hasPendingChanges}
          >
            <Save size={16} /> Save Layout
          </Button>
          <Button className="gap-2 text-sm" onClick={() => void autoFillZones()} disabled={loading}>
            Auto Fill
          </Button>
          <Button className="gap-2 text-sm" onClick={refreshImage} disabled={loading}>
            Refresh Image
          </Button>
        </div>

        {/* LEGEND */}
        <div className="mt-2 text-xs text-gray-600 font-medium">
          🟢 Free | 🔴 Busy | 🟡 Reserved | ⭘ New (unsaved)
        </div>
      </div>

      {/* SIDE PANEL */}
      <div className="w-full md:w-80 bg-white rounded-lg shadow-lg border border-gray-200 flex flex-col overflow-hidden">
        <div className="bg-gray-50 border-b border-gray-200 p-4">
          <h2 className="font-bold text-gray-900">Tables ({tables.length})</h2>
        </div>

        {/* SAVED TABLES LIST */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {tables.length === 0 ? (
            <div className="text-center py-8 text-gray-400">
              <p className="text-sm font-medium">No tables saved yet</p>
            </div>
          ) : (
            tables.map(table => (
              <div
                key={table.id}
                role="button"
                tabIndex={0}
                onClick={() => {
                  setSelectedExistingTableId(table.id);
                  setSelectedNewTableId(null);
                }}
                onKeyDown={event => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    setSelectedExistingTableId(table.id);
                    setSelectedNewTableId(null);
                  }
                }}
                className={`p-3 rounded-lg border-2 ${getStatusColor(table.status ?? 'available')} transition-all cursor-pointer ${
                  selectedExistingTableId === table.id ? 'ring-2 ring-blue-400' : ''
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <p className="font-bold text-sm text-gray-900">{table.name}</p>
                  <p className="text-xs font-bold">{getStatusLabel(table.status ?? 'available')}</p>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs text-gray-600 mb-2">
                  <div>X: {(table.x * 100).toFixed(1)}%</div>
                  <div>Y: {(table.y * 100).toFixed(1)}%</div>
                  <div>W: {(table.width * 100).toFixed(1)}%</div>
                  <div>H: {(table.height * 100).toFixed(1)}%</div>
                </div>
                {selectedExistingTableId === table.id && (
                  <button
                    type="button"
                    onClick={event => {
                      event.stopPropagation();
                      deleteExistingTable(table.id);
                    }}
                    className="w-full px-2 py-1 bg-red-100 text-red-600 hover:bg-red-200 rounded text-xs font-bold transition-colors"
                  >
                    <Trash2 size={12} className="inline mr-1" /> Delete
                  </button>
                )}
                {table.booking && <div className="text-xs bg-white/50 p-1 rounded">
                    <div className="font-semibold text-gray-900">{table.booking.customer}</div>
                    <div className="text-gray-600">{table.booking.startTime}</div>
                  </div>}
              </div>
            ))
          )}
        </div>

        {/* NEW TABLES SECTION */}
        {newTables.length > 0 && (
          <>
            <div className="border-t border-gray-200 bg-gray-50 p-4">
              <h3 className="font-bold text-gray-900 text-sm mb-3">New Tables ({newTables.length})</h3>
            </div>
            <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 max-h-60">
              {newTables.map(table => (
                <div
                  key={table.tempId}
                  className={`p-3 rounded-lg border-2 border-blue-500 bg-blue-50 transition-all ${
                    selectedNewTableId === table.tempId ? 'ring-2 ring-blue-400' : ''
                  }`}
                >
                  <input
                    type="text"
                    value={table.name}
                    onChange={e => updateNewTable(table.tempId, { name: e.target.value })}
                    placeholder="Table name"
                    aria-label="Table name"
                    className="w-full mb-2 px-2 py-1 text-sm border border-gray-300 rounded bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <div className="grid grid-cols-2 gap-1 mb-2 text-xs text-gray-600">
                    <div>X: {(table.x * 100).toFixed(1)}%</div>
                    <div>Y: {(table.y * 100).toFixed(1)}%</div>
                    <div>W: {(table.width * 100).toFixed(1)}%</div>
                    <div>H: {(table.height * 100).toFixed(1)}%</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteNewTable(table.tempId)}
                    className="w-full px-2 py-1 bg-red-100 text-red-600 hover:bg-red-200 rounded text-xs font-bold transition-colors"
                  >
                    <Trash2 size={12} className="inline mr-1" /> Delete
                  </button>
                </div>
              ))}
            </div>
          </>
        )}

        {/* STATUS MESSAGES */}
        {(loading || error || success) && (
          <div className="border-t border-gray-200 p-4 space-y-2">
            {loading && (
              <div className="flex items-center gap-2 text-sm text-gray-600">
                <Loader size={16} className="animate-spin" /> Loading...
              </div>
            )}
            {error && (
              <div className="flex items-start gap-3 bg-red-50 border border-red-200 rounded-lg p-3">
                <AlertCircle size={16} className="text-red-600 mt-0.5 flex-shrink-0" />
                <p className="text-sm text-red-700 font-medium">{error}</p>
              </div>
            )}
            {success && (
              <div className="flex items-center gap-2 text-green-700 bg-green-50 border border-green-200 rounded-lg p-2 text-sm font-bold">
                <Download size={16} /> {success}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default CCTVTableMapping;
