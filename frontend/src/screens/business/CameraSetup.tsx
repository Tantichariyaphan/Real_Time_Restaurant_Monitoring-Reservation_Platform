import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Video, AlertCircle, Edit2, Loader, Plus, X, Wand2, Check } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { API_CONFIG } from '../../types';
import { useAuth } from '../../contexts/AuthContext';

const API_BASE = API_CONFIG.BASE_URL;

// ── Types ────────────────────────────────────────────────────────────────────

interface TableInfo { id: number; name: string; seats: number; }

/** ALL coordinates stored as NORMALIZED [0..1] */
interface Zone {
  tableId: number;
  tableName: string;
  x: number; y: number; width: number; height: number;
}

interface DetectedBox {
  x: number; y: number; width: number; height: number;
  confidence: number;
  suggestedTableId: number | null;
  assignedTableId: number | null;
}

type PendingZone = Pick<Zone, 'x' | 'y' | 'width' | 'height'>;
type DetectedBoxResponse = Omit<DetectedBox, 'suggestedTableId' | 'assignedTableId'>;

type ResizeHandle = 'nw' | 'ne' | 'sw' | 'se';
type DragState =
  | { type: 'idle' }
  | { type: 'drawing'; sx: number; sy: number; cx: number; cy: number }
  | { type: 'moving';  idx: number; ox: number; oy: number; mx: number; my: number }
  | { type: 'resizing'; idx: number; handle: ResizeHandle; origZone: Zone; mx: number; my: number };

// ── Constants ─────────────────────────────────────────────────────────────────

const HANDLE_R = 6;
const MIN_N    = 0.02;
const PALETTE  = ['#3b82f6','#10b981','#f59e0b','#ef4444','#8b5cf6','#ec4899','#14b8a6','#f97316'];
const clr = (i: number) => PALETTE[i % PALETTE.length];

// ── Helpers ───────────────────────────────────────────────────────────────────

function clamp01(v: number) { return Math.max(0, Math.min(1, v)); }
function imgRect(el: HTMLImageElement | null) {
  if (!el) return { left: 0, top: 0, w: 1, h: 1 };
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, w: r.width || 1, h: r.height || 1 };
}
function toN(px: number, dim: number) { return clamp01(px / dim); }
function toPx(n: number, dim: number) { return n * dim; }

function hitHandle(px: number, py: number, dx: number, dy: number, dw: number, dh: number): ResizeHandle | null {
  const corners: [ResizeHandle, number, number][] = [
    ['nw', dx, dy], ['ne', dx+dw, dy], ['sw', dx, dy+dh], ['se', dx+dw, dy+dh]
  ];
  for (const [h, hx, hy] of corners)
    if (Math.abs(px-hx) <= HANDLE_R+2 && Math.abs(py-hy) <= HANDLE_R+2) return h;
  return null;
}
function hitZone(px: number, py: number, dx: number, dy: number, dw: number, dh: number) {
  return px >= dx && px <= dx+dw && py >= dy && py <= dy+dh;
}
function centerDist(ax: number, ay: number, bx: number, by: number) {
  return Math.hypot(ax-bx, ay-by);
}

// ── Canvas Renderer ───────────────────────────────────────────────────────────

function drawCanvas(
  canvas: HTMLCanvasElement,
  zones: Zone[],
  detected: DetectedBox[],
  w: number,
  h: number,
  selected: number | null,
  hovered: number | null,
  drag: DragState,
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  canvas.width  = w;
  canvas.height = h;
  ctx.clearRect(0, 0, w, h);

  // Draw confirmed zones
  zones.forEach((z, i) => {
    const dx = toPx(z.x, w), dy = toPx(z.y, h);
    const dw = toPx(z.width, w), dh = toPx(z.height, h);
    const color = clr(i);
    const isHov = hovered === i;
    const isSel = selected === i;

    ctx.strokeStyle = isSel ? '#fff' : color;
    ctx.lineWidth   = isSel ? 2.5 : 2;
    ctx.setLineDash([]);
    ctx.fillStyle   = color + (isHov ? '40' : '28');
    ctx.fillRect(dx, dy, dw, dh);
    ctx.strokeRect(dx, dy, dw, dh);

    // Label
    ctx.fillStyle = color;
    ctx.fillRect(dx, dy - 20, ctx.measureText(z.tableName).width + 12, 20);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 11px system-ui';
    ctx.fillText(z.tableName, dx + 6, dy - 6);

    // Handles
    if (isSel || isHov) {
      [[dx, dy],[dx+dw, dy],[dx, dy+dh],[dx+dw, dy+dh]].forEach(([hx, hy]) => {
        ctx.fillStyle = '#fff';
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(hx, hy, HANDLE_R, 0, Math.PI*2);
        ctx.fill(); ctx.stroke();
      });
    }
  });

  // Draw unconfirmed detected boxes
  detected.forEach((d) => {
    const dx = toPx(d.x, w), dy = toPx(d.y, h);
    const dw = toPx(d.width, w), dh = toPx(d.height, h);
    const confirmed = d.assignedTableId !== null;
    ctx.strokeStyle = confirmed ? '#22c55e' : '#facc15';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.fillStyle = confirmed ? '#22c55e18' : '#facc1518';
    ctx.fillRect(dx, dy, dw, dh);
    ctx.strokeRect(dx, dy, dw, dh);
    ctx.setLineDash([]);

    const label = confirmed ? `Assigned` : `Detected ${Math.round(d.confidence*100)}%`;
    ctx.fillStyle = confirmed ? '#22c55e' : '#facc15';
    const tw = ctx.measureText(label).width + 12;
    ctx.fillRect(dx, dy - 20, tw, 20);
    ctx.fillStyle = '#000';
    ctx.font = 'bold 11px system-ui';
    ctx.fillText(label, dx + 6, dy - 6);
  });

  // Draw in-progress drag rect
  if (drag.type === 'drawing') {
    const { sx, sy, cx, cy } = drag;
    const rx = Math.min(sx, cx), ry = Math.min(sy, cy);
    const rw = Math.abs(cx-sx), rh = Math.abs(cy-sy);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 3]);
    ctx.fillStyle = '#ffffff18';
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.setLineDash([]);
  }
}

// ── Main Component ────────────────────────────────────────────────────────────

const BizCameraSetup = () => {
  const navigate = useNavigate();
  const { user, token } = useAuth();
  const restaurantId = user?.restaurantId ?? '';

  const [cameraUrl, setCameraUrl]   = useState('');
  const [editingUrl, setEditingUrl] = useState(false);
  const [urlInput, setUrlInput]     = useState('');
  const [streamError, setStreamError] = useState(false);
  const [snapshotTimestamp, setSnapshotTimestamp] = useState(Date.now());

  const [tables, setTables] = useState<TableInfo[]>([]);
  const [zones, setZones]   = useState<Zone[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving]   = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Auto-detect state
  const [detected, setDetected]       = useState<DetectedBox[]>([]);
  const [detecting, setDetecting]     = useState(false);
  const [detectError, setDetectError] = useState<string | null>(null);
  const [confirmMode, setConfirmMode] = useState(false);
  const [clickedBox, setClickedBox]   = useState<number | null>(null);

  // Add zone
  const [addingZone, setAddingZone]       = useState(false);
  const [newZoneTableId, setNewZoneTableId] = useState<number | ''>('');

  // Canvas interaction
  const imgRef       = useRef<HTMLImageElement>(null);
  const canvasRef    = useRef<HTMLCanvasElement>(null);
  const dragRef      = useRef<DragState>({ type: 'idle' });
  const zonesRef     = useRef<Zone[]>([]);
  const selectedRef  = useRef<number | null>(null);
  const [selected, setSelected_] = useState<number | null>(null);
  const [hovered, setHovered]    = useState<number | null>(null);
  const hoveredRef = useRef<number | null>(null);
  const saveTimer  = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingZoneRef = useRef<PendingZone | null>(null);

  const setSelected = (v: number | null) => { selectedRef.current = v; setSelected_(v); };
  useEffect(() => { zonesRef.current = zones; }, [zones]);
  useEffect(() => { hoveredRef.current = hovered; }, [hovered]);

  const authHeaders = useCallback((): Record<string, string> => {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) h['Authorization'] = `Bearer ${token}`;
    return h;
  }, [token]);

  // ── Load ────────────────────────────────────────────────────────────────────

  useEffect(() => {
    if (!restaurantId) { setLoading(false); return; }
    (async () => {
      try {
        const [lRes, cRes] = await Promise.all([
          fetch(`${API_BASE}${API_CONFIG.ENDPOINTS.BIZ_LAYOUT}`, { headers: authHeaders() }),
          fetch(`${API_BASE}${API_CONFIG.ENDPOINTS.BIZ_CAMERA}`, { headers: authHeaders() }),
        ]);
        if (!lRes.ok) throw new Error(`Layout ${lRes.status}`);
        if (!cRes.ok) throw new Error(`Camera ${cRes.status}`);
        const [lData, cData] = await Promise.all([lRes.json(), cRes.json()]);
        setTables(lData.tables || []);
        setCameraUrl(cData.cameraUrl || '');
        setUrlInput(cData.cameraUrl || '');
        console.log('[CameraSetup] loaded zones (normalized):', cData.zones);
        setZones(cData.zones || []);
      } catch (e) {
        setLoadError(e instanceof Error ? e.message : 'Load failed');
      } finally {
        setLoading(false);
      }
    })();
  }, [restaurantId, authHeaders]);

  useEffect(() => {
    if (!restaurantId || !cameraUrl) return;
    setSnapshotTimestamp(Date.now());
    const interval = window.setInterval(() => setSnapshotTimestamp(Date.now()), 5000);
    return () => window.clearInterval(interval);
  }, [restaurantId, cameraUrl]);

  // ── Canvas repaint ───────────────────────────────────────────────────────────

  const repaint = useCallback(() => {
    const canvas = canvasRef.current;
    const img    = imgRef.current;
    if (!canvas || !img) return;
    const { w, h } = imgRect(img);
    drawCanvas(canvas, zonesRef.current, detected, w, h, selectedRef.current, hoveredRef.current, dragRef.current);
  }, [detected]);

  // Repaint whenever zones/detected/selected/hovered change
  useEffect(() => { repaint(); }, [zones, detected, selected, hovered, repaint]);

  // ResizeObserver – keep canvas in sync with image size
  useEffect(() => {
    const img = imgRef.current;
    if (!img) return;
    const ro = new ResizeObserver(() => repaint());
    ro.observe(img);
    return () => ro.disconnect();
  }, [repaint]);

  // ── Persist ──────────────────────────────────────────────────────────────────

  const persist = useCallback(async (z: Zone[], overrideUrl?: string) => {
    if (!restaurantId) return;
    setSaving(true); setSaveMsg(null);
    try {
      const payload: Record<string, unknown> = {
        zones: z.map(z => ({ tableId: z.tableId, x: z.x, y: z.y, width: z.width, height: z.height })),
      };
      if (overrideUrl !== undefined) payload.cameraUrl = overrideUrl;
      console.log('[CameraSetup] persist payload:', JSON.stringify(payload, null, 2));
      const r = await fetch(`${API_BASE}${API_CONFIG.ENDPOINTS.BIZ_CAMERA_SAVE}`, {
        method: 'POST', headers: authHeaders(), body: JSON.stringify(payload),
      });
      if (r.ok) { setSaveMsg('Saved'); setTimeout(() => setSaveMsg(null), 2000); }
      else { const d = await r.json().catch(() => ({})); setSaveMsg(`Error: ${d.error || 'Save failed'}`); }
    } catch { setSaveMsg('Network error'); }
    finally { setSaving(false); }
  }, [restaurantId, authHeaders]);

  const debouncedPersist = useCallback((z: Zone[]) => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => persist(z), 700);
  }, [persist]);

  // ── Canvas mouse events ──────────────────────────────────────────────────────

  const canvasXY = (e: React.MouseEvent | MouseEvent): [number, number] => {
    const img = imgRef.current;
    if (!img) return [0, 0];
    const { left, top } = imgRect(img);
    return [e.clientX - left, e.clientY - top];
  };

  const handleMouseDown = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    if (confirmMode) return;
    const img = imgRef.current;
    if (!img) return;
    const [px, py] = canvasXY(e);
    const { w, h } = imgRect(img);
    const zs = zonesRef.current;

    // Check resize handles first (on selected zone)
    if (selectedRef.current !== null) {
      const z = zs[selectedRef.current];
      const dx = toPx(z.x,w), dy = toPx(z.y,h), dw = toPx(z.width,w), dh = toPx(z.height,h);
      const handle = hitHandle(px, py, dx, dy, dw, dh);
      if (handle) {
        dragRef.current = { type: 'resizing', idx: selectedRef.current, handle, origZone: {...z}, mx: px, my: py };
        return;
      }
    }

    // Check zones (reverse for top-most first)
    for (let i = zs.length - 1; i >= 0; i--) {
      const z = zs[i];
      const dx = toPx(z.x,w), dy = toPx(z.y,h), dw = toPx(z.width,w), dh = toPx(z.height,h);
      if (hitZone(px, py, dx, dy, dw, dh)) {
        setSelected(i);
        dragRef.current = { type: 'moving', idx: i, ox: px - dx, oy: py - dy, mx: px, my: py };
        return;
      }
    }

    // Start draw
    setSelected(null);
    dragRef.current = { type: 'drawing', sx: px, sy: py, cx: px, cy: py };
    console.log('[CameraSetup] draw start (norm):', (px/w).toFixed(4), (py/h).toFixed(4));
  }, [confirmMode]);

  const handleMouseMove = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    const img = imgRef.current;
    if (!img) return;
    const [px, py] = canvasXY(e);
    const { w, h } = imgRect(img);
    const drag = dragRef.current;
    const zs   = zonesRef.current;

    if (drag.type === 'drawing') {
      dragRef.current = { ...drag, cx: px, cy: py };
      repaint();
      return;
    }

    if (drag.type === 'moving') {
      const nx = clamp01((px - drag.ox) / w);
      const ny = clamp01((py - drag.oy) / h);
      const updated = zs.map((z, i) => i === drag.idx ? { ...z, x: nx, y: ny } : z);
      zonesRef.current = updated;
      setZones(updated);
      repaint();
      return;
    }

    if (drag.type === 'resizing') {
      const oz = drag.origZone;
      const dx = toPx(oz.x,w), dy = toPx(oz.y,h), dw = toPx(oz.width,w), dh = toPx(oz.height,h);
      const ddx = px - drag.mx, ddy = py - drag.my;
      let nx = oz.x, ny = oz.y, nw = oz.width, nh = oz.height;
      if (drag.handle === 'nw') { nx=toN(dx+ddx,w); ny=toN(dy+ddy,h); nw=toN(dw-ddx,w); nh=toN(dh-ddy,h); }
      if (drag.handle === 'ne') { nw=toN(dw+ddx,w); ny=toN(dy+ddy,h); nh=toN(dh-ddy,h); }
      if (drag.handle === 'sw') { nx=toN(dx+ddx,w); nw=toN(dw-ddx,w); nh=toN(dh+ddy,h); }
      if (drag.handle === 'se') { nw=toN(dw+ddx,w); nh=toN(dh+ddy,h); }
      if (nw < MIN_N) nw = MIN_N; if (nh < MIN_N) nh = MIN_N;
      const updated = zs.map((z, i) => i === drag.idx ? { ...z, x:clamp01(nx), y:clamp01(ny), width:nw, height:nh } : z);
      zonesRef.current = updated;
      setZones(updated);
      repaint();
      return;
    }

    // Hover detection
    let newHov: number | null = null;
    for (let i = zs.length-1; i >= 0; i--) {
      const z = zs[i];
      if (hitZone(px, py, toPx(z.x,w), toPx(z.y,h), toPx(z.width,w), toPx(z.height,h))) { newHov = i; break; }
    }
    if (newHov !== hoveredRef.current) setHovered(newHov);
  }, [repaint]);

  const handleMouseUp = useCallback(() => {
    const drag = dragRef.current;
    if (drag.type !== 'idle') {
      const img = imgRef.current;
      if (drag.type === 'drawing' && img) {
        const { w, h } = imgRect(img);
        const { sx, sy, cx, cy } = drag;
        const nx = toN(Math.min(sx,cx), w), ny = toN(Math.min(sy,cy), h);
        const nw = toN(Math.abs(cx-sx), w), nh = toN(Math.abs(cy-sy), h);
        if (nw >= MIN_N && nh >= MIN_N) {
          console.log('[CameraSetup] drew zone (norm):', { x: nx.toFixed(4), y: ny.toFixed(4), width: nw.toFixed(4), height: nh.toFixed(4) });
          setAddingZone(true); // open modal to pick table
          // Store pending draw coords
          pendingZoneRef.current = { x: nx, y: ny, width: nw, height: nh };
        }
      }
      dragRef.current = { type: 'idle' };
      debouncedPersist(zonesRef.current);
      repaint();
    }
  }, [debouncedPersist, repaint]);

  // ── Canvas click (in confirm mode) ──────────────────────────────────────────

  const handleCanvasClick = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!confirmMode) return;
    const img = imgRef.current;
    if (!img) return;
    const [px, py] = canvasXY(e);
    const { w, h } = imgRect(img);
    for (let i = 0; i < detected.length; i++) {
      const d = detected[i];
      if (hitZone(px, py, toPx(d.x,w), toPx(d.y,h), toPx(d.width,w), toPx(d.height,h))) {
        setClickedBox(i); return;
      }
    }
  }, [confirmMode, detected]);

  // ── Zone management ──────────────────────────────────────────────────────────

  const handleAddZone = () => {
    if (!newZoneTableId) return;
    const table = tables.find(t => t.id === newZoneTableId);
    const pending = pendingZoneRef.current;
    const newZone: Zone = {
      tableId: newZoneTableId as number,
      tableName: table?.name ?? `Table ${newZoneTableId}`,
      x: pending?.x ?? 0.1, y: pending?.y ?? 0.1,
      width: pending?.width ?? 0.2, height: pending?.height ?? 0.15,
    };
    pendingZoneRef.current = null;
    // Replace existing zone for this table (if any) or append
    const updated = [
      ...zones.filter(z => z.tableId !== newZoneTableId),
      newZone,
    ];
    setZones(updated); zonesRef.current = updated;
    persist(updated);
    setAddingZone(false); setNewZoneTableId('');
  };

  const removeZone = (i: number) => {
    // Cancel any pending debounced save so it doesn't overwrite this deletion
    if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null; }
    const removed = zones[i];
    const updated = zones.filter((_, idx) => idx !== i);
    setZones(updated); zonesRef.current = updated;
    if (selected === i) setSelected(null);
    else if (selected !== null && selected > i) setSelected(selected - 1);

    // Primary: directly delete the zone from DB by tableId (explicit, reliable)
    if (removed?.tableId) {
      fetch(`${API_BASE}${API_CONFIG.ENDPOINTS.BIZ_ZONE_DELETE}`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ tableId: removed.tableId }),
      }).then(r => {
        if (!r.ok) {
          // Fallback: persist the full updated list so the zone is removed
          persist(updated);
        } else {
          setSaveMsg('Deleted'); setTimeout(() => setSaveMsg(null), 2000);
        }
      }).catch(() => persist(updated));
    } else {
      persist(updated);
    }
  };

  const handleSaveUrl = () => {
    const url = urlInput.trim();
    setCameraUrl(url); setStreamError(false); setEditingUrl(false);
    persist(zones, url);
  };

  // ── Auto detect ──────────────────────────────────────────────────────────────

  const handleAutoDetect = async () => {
    setDetecting(true); setDetectError(null); setDetected([]);
    try {
      const res = await fetch(`${API_BASE}${API_CONFIG.ENDPOINTS.BIZ_DETECT_TABLES}`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || `HTTP ${res.status}`);
      }
      const data = await res.json();

      if (!data.boxes || data.boxes.length === 0) {
        setDetectError(data.message || 'No table regions detected. Try "Auto-fill from Layout" instead.');
        return;
      }

      const unassignedTables = tables.filter(t => !zones.some(z => z.tableId === t.id));
      const boxes: DetectedBox[] = (data.boxes || []).map((b: DetectedBoxResponse, idx: number) => {
        // Try to suggest a table by nearest zone center, then by detection order
        let suggested: number | null = null;
        let minDist = Infinity;
        zones.forEach(z => {
          const d = centerDist(z.x + z.width / 2, z.y + z.height / 2, b.x + b.width / 2, b.y + b.height / 2);
          if (d < minDist) { minDist = d; suggested = z.tableId; }
        });
        if (!suggested || minDist > 0.2) {
          suggested = unassignedTables[idx]?.id ?? null;
        }
        return { ...b, suggestedTableId: suggested, assignedTableId: suggested };
      });
      setDetected(boxes);
      setConfirmMode(true);
    } catch (e) {
      setDetectError(e instanceof Error ? e.message : 'Detection failed');
    } finally {
      setDetecting(false);
    }
  };

  const assignDetectedBox = (boxIdx: number, tableId: number) => {
    setDetected(prev => prev.map((b, i) => i === boxIdx ? { ...b, assignedTableId: tableId } : b));
    setClickedBox(null);
  };

  const confirmDetected = () => {
    const toAdd: Zone[] = [];
    detected.forEach(b => {
      if (!b.assignedTableId) return;
      if (zones.some(z => z.tableId === b.assignedTableId)) return;
      const table = tables.find(t => t.id === b.assignedTableId);
      toAdd.push({
        tableId: b.assignedTableId,
        tableName: table?.name ?? `Table ${b.assignedTableId}`,
        x: b.x, y: b.y, width: b.width, height: b.height,
      });
    });
    const updated = [...zones, ...toAdd];
    setZones(updated); zonesRef.current = updated;
    persist(updated);
    setDetected([]); setConfirmMode(false); setClickedBox(null);
  };

  const [autofilling, setAutofilling] = useState(false);
  const handleAutoFill = async () => {
    setAutofilling(true); setSaveMsg(null);
    try {
      const res = await fetch(`${API_BASE}${API_CONFIG.ENDPOINTS.BIZ_AUTOFILL_ZONES}`, {
        method: 'POST', headers: authHeaders(), body: JSON.stringify({}),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      const filled: Zone[] = (d.zones || []);
      setZones(filled); zonesRef.current = filled;
      setSaveMsg(`Auto-filled ${filled.length} zone${filled.length !== 1 ? 's' : ''} from layout`);
      setTimeout(() => setSaveMsg(null), 3000);
    } catch (e) {
      setSaveMsg(`Error: ${e instanceof Error ? e.message : 'Auto-fill failed'}`);
    } finally {
      setAutofilling(false);
    }
  };
  void autofilling;
  void handleAutoFill;

  // ── Derived ───────────────────────────────────────────────────────────────────

  const assignedTableIds = new Set(zones.map(z => z.tableId));
  const snapshotUrl = `${API_BASE}/api/camera/frame/${restaurantId}/?ts=${snapshotTimestamp}`;

  // ── Early returns ─────────────────────────────────────────────────────────────

  if (!restaurantId) return (
    <div className="p-8 text-center text-gray-500">
      <Video size={40} className="mx-auto mb-3 opacity-40" />
      <p className="font-medium">No restaurant found. Complete onboarding first.</p>
      <button className="mt-4 text-sm font-bold text-green-700 underline" onClick={() => navigate('/biz/onboarding')}>Go to Onboarding →</button>
    </div>
  );

  if (loading) return (
    <div className="flex items-center justify-center gap-2 py-20 text-gray-500">
      <Loader className="animate-spin" size={20} /><span>Loading…</span>
    </div>
  );

  // ── Render ────────────────────────────────────────────────────────────────────

  return (
    <>
      {/* Header */}
      <div className="bg-gray-900 border-b border-gray-800 flex items-center justify-between p-4 sticky top-0 z-50 text-white">
        <h1 className="font-bold text-lg flex items-center gap-2">
          <Video size={20} className="text-blue-400" /> Camera Setup
        </h1>
        <div className="flex items-center gap-2">
          {saving && <Loader size={14} className="animate-spin text-white/60" />}
          {saveMsg && <span className={`text-xs font-bold ${saveMsg.startsWith('Error') ? 'text-red-400' : 'text-green-400'}`}>{saveMsg}</span>}
          {confirmMode && (
            <Button variant="ghost" className="!px-3 !py-1 text-xs bg-green-500/20 text-green-400 border-green-500/50 border" onClick={confirmDetected}>
              <Check size={13} className="mr-1" /> Confirm Layout
            </Button>
          )}
          <Button variant="ghost" className="!px-3 !py-1 text-sm bg-blue-500/20 text-blue-400 hover:bg-blue-500/30 border-blue-500/50 border" onClick={() => navigate('/biz/monitor')}>
            Finish
          </Button>
        </div>
      </div>

      {/* Camera + Canvas overlay — image fills its own width; getBoundingClientRect() matches visible area exactly */}
      <div className="relative bg-black">
        {cameraUrl ? (
          <div className="relative w-full">
            <img
              ref={imgRef}
              src={snapshotUrl}
              className="w-full h-auto block select-none"
              alt="Camera Feed"
              onError={() => setStreamError(true)}
              onLoad={() => { setStreamError(false); repaint(); }}
            />
            <canvas
              ref={canvasRef}
              className="absolute top-0 left-0 w-full h-full"
              style={{ cursor: confirmMode ? 'pointer' : 'crosshair' }}
              onMouseDown={confirmMode ? undefined : handleMouseDown}
              onMouseMove={confirmMode ? undefined : handleMouseMove}
              onMouseUp={confirmMode ? undefined : handleMouseUp}
              onMouseLeave={confirmMode ? undefined : handleMouseUp}
              onClick={confirmMode ? handleCanvasClick : undefined}
            />
            {streamError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center min-h-[40vh] gap-3 text-white/50 bg-black">
                <Video size={48} />
                <p className="text-sm font-medium">Stream unavailable</p>
                <button className="bg-white/10 hover:bg-white/20 text-white text-xs font-bold px-4 py-2 rounded-full border border-white/20" onClick={() => setEditingUrl(true)}>
                  Set Camera URL
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center min-h-[40vh] gap-3 text-white/50">
            <Video size={48} />
            <p className="text-sm font-medium">{streamError ? 'Stream unavailable' : 'No camera URL configured'}</p>
            <button className="bg-white/10 hover:bg-white/20 text-white text-xs font-bold px-4 py-2 rounded-full border border-white/20" onClick={() => setEditingUrl(true)}>
              Set Camera URL
            </button>
          </div>
        )}

        {/* LIVE badge */}
        {cameraUrl && !streamError && (
          <div className="absolute top-3 left-3 flex items-center gap-2 bg-black/70 backdrop-blur-sm px-3 py-1.5 rounded-full border border-white/10 z-10">
            <div className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
            <span className="text-white text-[10px] font-bold tracking-widest">LIVE</span>
          </div>
        )}

        {/* Edit URL */}
        <button
          className="absolute top-3 right-3 bg-black/60 backdrop-blur-sm p-2 rounded-full border border-white/10 z-10 hover:bg-black/80"
          onClick={() => { setUrlInput(cameraUrl); setEditingUrl(true); }}
          title="Edit camera URL"
          aria-label="Edit camera URL"
        >
          <Edit2 size={14} className="text-white" />
        </button>

        {/* Bottom toolbar */}
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-2 z-10">
          {!confirmMode && (
            <>
              <button
                className="bg-black/70 backdrop-blur-sm px-4 py-2 rounded-2xl border border-white/10 flex items-center gap-2 text-white text-xs font-bold hover:bg-black/90 disabled:opacity-40"
                onClick={() => setAddingZone(true)}
                disabled={tables.length === 0}
              >
                <Plus size={15} /> Add Zone
              </button>
              <button
                className="bg-purple-600/80 backdrop-blur-sm px-4 py-2 rounded-2xl border border-purple-400/30 flex items-center gap-2 text-white text-xs font-bold hover:bg-purple-600 disabled:opacity-40"
                onClick={handleAutoDetect}
                disabled={detecting || !cameraUrl || streamError}
              >
                {detecting ? <Loader size={14} className="animate-spin" /> : <Wand2 size={14} />}
                Auto Detect Tables
              </button>
            </>
          )}
          {confirmMode && (
            <div className="bg-yellow-600/90 backdrop-blur-sm px-4 py-2 rounded-2xl border border-yellow-400/30 text-white text-xs font-bold flex items-center gap-2">
              <AlertCircle size={13} />
              Click detected boxes to assign table numbers
            </div>
          )}
        </div>

        {detectError && (
          <div className="absolute bottom-14 left-3 right-3 bg-red-900/80 text-red-200 text-xs font-medium px-3 py-2 rounded-xl z-10">
            Detection error: {detectError}
          </div>
        )}
      </div>

      {/* ── Assign table to clicked detected box ── */}
      {clickedBox !== null && (
        <div className="fixed inset-0 bg-black/60 z-[200] flex items-center justify-center p-6">
          <div role="dialog" aria-modal="true" aria-labelledby="assign-zone-title" className="bg-white rounded-2xl p-6 w-full max-w-sm shadow-xl">
            <h3 id="assign-zone-title" className="font-bold text-gray-900 mb-1">Assign Table to Detected Zone</h3>
            <p className="text-xs text-gray-500 mb-3">
              Confidence: {Math.round((detected[clickedBox]?.confidence ?? 0)*100)}%
              {detected[clickedBox]?.suggestedTableId && ` · Suggested: Table ${detected[clickedBox].suggestedTableId}`}
            </p>
            <select
              aria-labelledby="assign-zone-title"
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm font-medium mb-4 focus:outline-none focus:border-green-500"
              defaultValue={detected[clickedBox]?.suggestedTableId ?? ''}
              onChange={e => {
                const tid = Number(e.target.value);
                if (tid) assignDetectedBox(clickedBox, tid);
              }}
            >
              <option value="">— Select a table —</option>
              {tables.map(t => (
                <option key={t.id} value={t.id}>{t.name} ({t.seats} seats)</option>
              ))}
            </select>
            <Button variant="outline" className="w-full" onClick={() => setClickedBox(null)}>Cancel</Button>
          </div>
        </div>
      )}

      {/* ── Add zone modal (manual draw) ── */}
      {addingZone && (
        <div className="fixed inset-0 bg-black/60 z-[200] flex items-center justify-center p-6">
          <div role="dialog" aria-modal="true" aria-labelledby="add-zone-title" className="bg-white rounded-2xl p-6 w-full max-w-sm shadow-xl">
            <h3 id="add-zone-title" className="font-bold text-gray-900 mb-2">Add Detection Zone</h3>
            <p id="add-zone-question" className="text-xs text-gray-500 mb-3">Which table does this zone cover?</p>
            <select
              aria-labelledby="add-zone-question"
              value={newZoneTableId}
              onChange={e => setNewZoneTableId(e.target.value === '' ? '' : Number(e.target.value))}
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm font-medium mb-4 focus:outline-none focus:border-green-500"
            >
              <option value="">— Select a table —</option>
              {tables.map(t => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.seats} seats){assignedTableIds.has(t.id) ? ' ✓ assigned' : ''}
                </option>
              ))}
            </select>
            <div className="flex gap-2">
              <Button className="flex-1" onClick={handleAddZone} disabled={!newZoneTableId}>Add Zone</Button>
              <Button variant="outline" className="flex-1" onClick={() => { setAddingZone(false); setNewZoneTableId(''); pendingZoneRef.current = null; }}>Cancel</Button>
            </div>
          </div>
        </div>
      )}

      {/* ── Camera URL modal ── */}
      {editingUrl && (
        <div className="fixed inset-0 bg-black/60 z-[200] flex items-center justify-center p-6">
          <div role="dialog" aria-modal="true" aria-labelledby="camera-url-title" className="bg-white rounded-2xl p-6 w-full max-w-sm shadow-xl">
            <h3 id="camera-url-title" className="font-bold text-gray-900 mb-2">Camera Stream URL</h3>
            <p className="text-xs text-gray-500 mb-3">MJPEG, RTSP, or HTTP snapshot URL from your IP camera.</p>
            <input
              aria-labelledby="camera-url-title"
              type="url"
              value={urlInput}
              onChange={e => setUrlInput(e.target.value)}
              placeholder="http://192.168.1.100/stream"
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm font-medium mb-4 focus:outline-none focus:border-green-500"
              autoFocus
            />
            <div className="flex gap-2">
              <Button className="flex-1" onClick={handleSaveUrl}>Save</Button>
              <Button variant="outline" className="flex-1" onClick={() => setEditingUrl(false)}>Cancel</Button>
            </div>
          </div>
        </div>
      )}

      {/* ── Zone list ── */}
      <div className="bg-white p-6 pb-28 border-t border-gray-100">
        {loadError && (
          <div className="flex items-start gap-3 bg-red-50 p-4 rounded-2xl border border-red-200 mb-4">
            <AlertCircle size={18} className="text-red-600 shrink-0 mt-0.5" />
            <p className="text-sm text-red-700 font-medium">{loadError}</p>
          </div>
        )}

        <div className="flex items-start gap-3 bg-blue-50 p-4 rounded-2xl border border-blue-100 mb-5">
          <AlertCircle size={20} className="text-blue-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold text-blue-900 text-sm">Normalized Zone Mapping</p>
            <p className="text-xs font-medium text-blue-700">
              Zones use relative [0–1] coordinates — they always align with the image regardless of screen size.
              Drag to draw a zone, or use <strong>Auto Detect Tables</strong>.
            </p>
          </div>
        </div>

        <h2 className="font-bold text-gray-900 mb-3">Assigned Zones ({zones.length})</h2>

        {tables.length === 0 ? (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-center">
            <p className="text-sm font-bold text-amber-800">No tables found</p>
            <p className="text-xs text-amber-700 mt-1">Set up your floor plan in Layout Setup first.</p>
            <button className="mt-3 text-xs font-bold text-amber-700 underline" onClick={() => navigate('/biz/layout')}>Go to Layout Setup →</button>
          </div>
        ) : zones.length === 0 ? (
          <div className="border-2 border-dashed border-gray-300 rounded-2xl p-6 text-center opacity-60">
            <p className="font-bold text-gray-900 text-sm">No zones assigned</p>
            <p className="text-xs text-gray-500 mt-1">Draw on the camera feed or click Auto Detect.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {zones.map((z, i) => (
              <div
                key={i}
                className={`rounded-2xl p-4 flex items-center justify-between border cursor-pointer transition-colors ${selected === i ? 'border-blue-400 bg-blue-50' : 'border-gray-200 bg-gray-50 hover:bg-gray-100'}`}
                role="button"
                tabIndex={0}
                aria-pressed={selected === i}
                onClick={() => setSelected(selected === i ? null : i)}
                onKeyDown={e => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelected(selected === i ? null : i); }
                }}
              >
                <div className="flex items-center gap-3">
                  <div className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: clr(i) }} />
                  <div>
                    <p className="font-bold text-gray-900 text-sm">{z.tableName}</p>
                    <p className="text-xs text-gray-500">
                      x:{z.x.toFixed(3)} y:{z.y.toFixed(3)}  {z.width.toFixed(3)}×{z.height.toFixed(3)} (normalized)
                    </p>
                  </div>
                </div>
                <button type="button" aria-label={`Remove zone for ${z.tableName}`} className="text-red-500 hover:bg-red-50 px-2 py-1 rounded-lg text-xs font-bold" onClick={e => { e.stopPropagation(); removeZone(i); }}>
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
};

export default BizCameraSetup;
