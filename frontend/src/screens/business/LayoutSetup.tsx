import React, { useState, useRef, useCallback, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Plus, Trash2, Grip, Settings, Save, Loader2,
  AlertCircle, CheckCircle2, Move, Users, ChevronRight
} from 'lucide-react';
import { Button } from '../../components/ui/Button';
import type { Table, Layout } from '../../types';
import { API_CONFIG, UI_CONFIG } from '../../types';
import { useAuth } from '../../contexts/AuthContext';

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';
type LoadStatus = 'loading' | 'ready' | 'error';

// ─── Constants ───────────────────────────────────────────────────────────────

const TABLE_W = UI_CONFIG.TABLE.DEFAULT_WIDTH;
const TABLE_H = UI_CONFIG.TABLE.DEFAULT_HEIGHT;
const MIN_SEATS = UI_CONFIG.TABLE.MIN_SEATS;
const MAX_SEATS = UI_CONFIG.TABLE.MAX_SEATS;
const CANVAS_MIN_H = UI_CONFIG.CANVAS.MIN_HEIGHT;

// ─── API helpers ─────────────────────────────────────────────────────────────

const API_BASE = API_CONFIG.BASE_URL;

async function fetchLayout(restaurantId: number): Promise<Layout> {
  const res = await fetch(`${API_BASE}${API_CONFIG.ENDPOINTS.LAYOUT_GET(restaurantId)}`);
  if (!res.ok) throw new Error(`Failed to load layout (${res.status})`);
  return res.json();
}

async function saveLayout(layout: Layout, token: string | null): Promise<{ tables: Table[] }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${API_BASE}${API_CONFIG.ENDPOINTS.BIZ_LAYOUT_SAVE}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(layout),
  });
  if (!res.ok) throw new Error(`Failed to save layout (${res.status})`);
  return res.json();
}



// ─── DraggableTable ───────────────────────────────────────────────────────────

interface DraggableTableProps {
  table: Table;
  selected: boolean;
  onMouseDown: (e: React.MouseEvent, id: number) => void;
  onSelect: (id: number) => void;
}

const DraggableTable = React.memo(({ table, selected, onMouseDown, onSelect }: DraggableTableProps) => {
  const seatDots = Math.min(table.seats, 8);

  return (
    <div
      onMouseDown={(e) => {
        onMouseDown(e, table.id);
        onSelect(table.id);
      }}
      style={{
        position: 'absolute',
        left: table.x,
        top: table.y,
        width: TABLE_W,
        height: TABLE_H,
        userSelect: 'none',
        touchAction: 'none',
        cursor: 'grab',
        zIndex: selected ? 20 : 10,
      }}
      className={`
        flex flex-col items-center justify-center rounded-2xl border-2 transition-shadow duration-150
        ${selected
          ? 'border-[#0F3D2E] bg-[#0F3D2E]/5 shadow-lg'
          : 'border-[#E2E8F0] bg-white shadow-sm hover:border-[#0F3D2E]/40 hover:shadow-md'
        }
      `}
    >
      <div className="flex items-center gap-1 mb-1.5">
        <Grip size={9} className={selected ? 'text-[#0F3D2E]/40' : 'text-[#94A3B8]'} />
        <span className={`text-[11px] font-semibold ${selected ? 'text-[#0F3D2E]' : 'text-[#64748B]'}`}>
          {table.name}
        </span>
      </div>
      <div className="flex gap-0.5 flex-wrap justify-center w-9">
        {Array.from({ length: seatDots }).map((_, i) => (
          <span
            key={i}
            className={`w-1.5 h-1.5 rounded-full ${selected ? 'bg-[#0F3D2E]/50' : 'bg-[#CBD5E1]'}`}
          />
        ))}
        {table.seats > 8 && (
          <span className="text-[8px] text-[#94A3B8] font-medium">+{table.seats - 8}</span>
        )}
      </div>
    </div>
  );
});

// ─── Main Component ───────────────────────────────────────────────────────────

const BizLayoutSetup = () => {
  const navigate = useNavigate();
  const { user, token } = useAuth();
  const selectedRestaurantId = user?.restaurantId;

  // state
  const [tables, setTables]           = useState<Table[]>([]);
  const [selectedId, setSelectedId]   = useState<number | null>(null);
  const [loadStatus, setLoadStatus]   = useState<LoadStatus>('loading');
  const [saveStatus, setSaveStatus]   = useState<SaveStatus>('idle');
  const [errorMsg, setErrorMsg]       = useState<string>('');

  // drag refs — never trigger re-renders during drag
  const canvasRef      = useRef<HTMLDivElement>(null);
  const draggingId     = useRef<number | null>(null);
  const dragOffset     = useRef({ x: 0, y: 0 });
  const isDragging     = useRef(false);
  // Holds raw normalized coords from API until canvas is rendered and we can convert to pixels
  const pendingNormTablesRef = useRef<Table[] | null>(null);
  // ── Load on mount ────────────────────────────────────────────────────────
  useEffect(() => {
    if (!selectedRestaurantId) {
      setLoadStatus('ready');
      return;
    }

    let cancelled = false;
    setLoadStatus('loading');
    fetchLayout(selectedRestaurantId)
      .then((layout) => {
        if (!cancelled) {
          // Store normalized coords; convert to pixels once canvas is rendered (see effect below)
          pendingNormTablesRef.current = layout.tables ?? [];
          setLoadStatus('ready');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setTables([]);
          setLoadStatus('ready');
        }
      });
    return () => { cancelled = true; };
  }, [selectedRestaurantId]);

  // Convert pending normalized coords → pixel coords once the canvas div is in the DOM
  useEffect(() => {
    if (loadStatus !== 'ready' || !pendingNormTablesRef.current) return;
    const pending = pendingNormTablesRef.current;
    pendingNormTablesRef.current = null;
    const w = canvasRef.current?.offsetWidth ?? 800;
    const h = canvasRef.current?.offsetHeight ?? CANVAS_MIN_H;
    setTables(pending.map(t => ({
      ...t,
      x: t.x * w,
      y: t.y * h,
      width: TABLE_W,
      height: TABLE_H,
    })));
  }, [loadStatus]);

  // ── Save handler ─────────────────────────────────────────────────────────
  const handleSave = useCallback(async () => {
    if (selectedRestaurantId === undefined) {
      setErrorMsg('No restaurant found');
      setSaveStatus('error');
      return;
    }

    // Capture canvas dimensions for normalization
    const canvasW = canvasRef.current?.offsetWidth ?? 800;
    const canvasH = canvasRef.current?.offsetHeight ?? CANVAS_MIN_H;

    // Normalize pixel coords → [0, 1] before sending to API
    const normalizedTables = tables.map(t => ({
      ...t,
      x: t.x / canvasW,
      y: t.y / canvasH,
      width: t.width / canvasW,
      height: t.height / canvasH,
    }));

    const layoutPayload: Layout = { restaurantId: selectedRestaurantId, tables: normalizedTables };
    console.log('[LayoutSetup handleSave] canvas:', canvasW, 'x', canvasH, 'payload:', layoutPayload);

    setSaveStatus('saving');
    setErrorMsg('');
    try {
      const result = await saveLayout(layoutPayload, token);
      // Backend returns normalized coords — convert back to pixels for local canvas display
      if (result.tables && result.tables.length > 0) {
        setTables(result.tables.map(t => ({
          ...t,
          x: t.x * canvasW,
          y: t.y * canvasH,
          width: TABLE_W,
          height: TABLE_H,
        })));
      }
      setSelectedId(null);
      setSaveStatus('saved');
      setTimeout(() => setSaveStatus('idle'), 2500);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Save failed');
      setSaveStatus('error');
      setTimeout(() => setSaveStatus('idle'), 3500);
    }
  }, [tables, selectedRestaurantId, token]);

  // ── Add table ────────────────────────────────────────────────────────────
  const addTable = useCallback(() => {
    // Negative IDs are temp placeholders for unsaved tables; backend assigns real INT IDs on save
    const minId = tables.reduce((m, t) => Math.min(m, t.id), 0);
    const newId = minId - 1;   // -1, -2, -3...
    const next = tables.length + 1;
    const newTable: Table = {
      id: newId,
      name: `Table ${next}`,
      seats: 4,
      x: 60 + Math.random() * 120,
      y: 60 + Math.random() * 120,
      width: TABLE_W,
      height: TABLE_H,
    };
    setTables(prev => [...prev, newTable]);
    setSelectedId(newId);
  }, [tables]);

  // ── Delete table ─────────────────────────────────────────────────────────
  const deleteTable = useCallback((id: number) => {
    setTables(prev => prev.filter(t => t.id !== id));
    setSelectedId(null);
  }, []);

  // ── Seat editing ─────────────────────────────────────────────────────────
  const updateSeats = useCallback((id: number, delta: number) => {
    setTables(prev => prev.map(t =>
      t.id === id
        ? { ...t, seats: Math.max(MIN_SEATS, Math.min(MAX_SEATS, t.seats + delta)) }
        : t
    ));
  }, []);

  // ── Drag logic (mouse-based, no library) ─────────────────────────────────
  const handleMouseDown = useCallback((e: React.MouseEvent, id: number) => {
    e.preventDefault();
    draggingId.current = id;
    isDragging.current = false;

    const table = tables.find(t => t.id === id);
    if (!table) return;

    dragOffset.current = {
      x: e.clientX - table.x,
      y: e.clientY - table.y,
    };

    const onMouseMove = (ev: MouseEvent) => {
      if (!draggingId.current || !canvasRef.current) return;
      isDragging.current = true;

      const canvas = canvasRef.current.getBoundingClientRect();
      const newX = Math.max(0, Math.min(
        canvas.width - TABLE_W,
        ev.clientX - dragOffset.current.x
      ));
      const newY = Math.max(0, Math.min(
        canvas.height - TABLE_H,
        ev.clientY - dragOffset.current.y
      ));

      setTables(prev => prev.map(t =>
        t.id === draggingId.current ? { ...t, x: newX, y: newY } : t
      ));
    };

    const onMouseUp = () => {
      draggingId.current = null;
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  }, [tables]);

  // derived
  const selectedTable = tables.find(t => t.id === selectedId) ?? null;
  const restaurantLabel = user?.restaurantName ?? `Restaurant ${selectedRestaurantId}`;

  if (!selectedRestaurantId) {
    return (
      <div className="space-y-6 p-8">
        <h1 className="text-2xl font-semibold text-[#0F172A]">No restaurant found</h1>
        <p className="text-sm text-[#64748B]">Please complete onboarding first to set up your restaurant.</p>
      </div>
    );
  }

  // ─── Render ───────────────────────────────────────────────────────────────

  return (
    <>
      {/* ── Page header ── */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-semibold text-[#0F172A]">{restaurantLabel} Layout</h1>
          <p className="text-sm text-[#64748B] mt-0.5">
            {tables.length} tables · drag to reposition
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={addTable}>
            <Plus size={15} /> Add Table
          </Button>

          <Button
            size="sm"
            onClick={handleSave}
            disabled={saveStatus === 'saving' || loadStatus !== 'ready'}
            className={
              saveStatus === 'saved'  ? 'bg-emerald-600 hover:bg-emerald-700' :
              saveStatus === 'error'  ? 'bg-red-500 hover:bg-red-600' : ''
            }
          >
            {saveStatus === 'saving' ? (
              <><Loader2 size={15} className="animate-spin" /> Saving…</>
            ) : saveStatus === 'saved' ? (
              <><CheckCircle2 size={15} /> Saved</>
            ) : saveStatus === 'error' ? (
              <><AlertCircle size={15} /> Failed</>
            ) : (
              <><Save size={15} /> Save Layout</>
            )}
          </Button>

          <Button size="sm" variant="ghost" onClick={() => navigate(`/biz/camera/${selectedRestaurantId}`)}>
            Next <ChevronRight size={15} />
          </Button>
        </div>
      </div>

      {/* ── Error banner ── */}
      {saveStatus === 'error' && errorMsg && (
        <div className="flex items-center gap-2 bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-xl mb-4">
          <AlertCircle size={15} className="shrink-0" />
          {errorMsg}
        </div>
      )}

      <div className="grid lg:grid-cols-3 gap-6">
        {/* ── Canvas ── */}
        <div className="lg:col-span-2">
          <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-sm overflow-hidden">
            {/* Canvas toolbar */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#F1F5F9]">
              <div className="flex items-center gap-1.5 text-xs text-[#64748B]">
                <Move size={13} className="text-[#94A3B8]" />
                <span>Drag tables to reposition</span>
              </div>
              <span className="text-xs font-medium text-[#94A3B8]">
                {tables.length} / 20 tables
              </span>
            </div>

            {/* Floor map */}
            {loadStatus === 'loading' ? (
              <div className="flex items-center justify-center h-64 bg-[#F8FAFC]">
                <div className="flex items-center gap-2 text-[#64748B] text-sm">
                  <Loader2 size={18} className="animate-spin" /> Loading layout…
                </div>
              </div>
            ) : (
              <div
                ref={canvasRef}
                className="relative select-none w-full"
                style={{
                  height: `calc(100vh - 260px)`,
                  minHeight: CANVAS_MIN_H,
                  backgroundImage: 'radial-gradient(#E2E8F0 1px, transparent 1px)',
                  backgroundSize: '24px 24px',
                  backgroundColor: '#F8FAFC',
                }}
              >
                {tables.map(table => (
                  <DraggableTable
                    key={table.id}
                    table={table}
                    selected={selectedId === table.id}
                    onMouseDown={handleMouseDown}
                    onSelect={setSelectedId}
                  />
                ))}

                {tables.length === 0 && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-[#94A3B8]">
                    <Settings size={28} className="mb-2" />
                    <p className="text-sm font-medium">No tables yet</p>
                    <p className="text-xs mt-0.5">Click "Add Table" to start</p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* ── Right panel ── */}
        <div className="space-y-4">
          {/* Table editor */}
          {selectedTable ? (
            <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-sm p-5">
              <div className="flex items-center justify-between mb-5">
                <h2 className="font-semibold text-[#0F172A]">Edit {selectedTable.name}</h2>
                <button
                  onClick={() => deleteTable(selectedTable.id)}
                  className="p-1.5 rounded-lg text-red-400 hover:bg-red-50 hover:text-red-600 transition-colors"
                  title="Delete table"
                >
                  <Trash2 size={16} />
                </button>
              </div>

              {/* Name (read-only display) */}
              <div className="mb-4">
                <label className="block text-xs font-semibold text-[#64748B] uppercase tracking-wider mb-1.5">
                  Table Name
                </label>
                <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3 py-2.5 text-sm font-semibold text-[#0F172A]">
                  {selectedTable.name}{selectedTable.id > 0 ? ` · #${selectedTable.id}` : ' · unsaved'}
                </div>
              </div>

              {/* Seat counter */}
              <div className="mb-5">
                <label className="block text-xs font-semibold text-[#64748B] uppercase tracking-wider mb-1.5">
                  Seats
                </label>
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => updateSeats(selectedTable.id, -1)}
                    disabled={selectedTable.seats <= MIN_SEATS}
                    className="w-9 h-9 rounded-xl bg-[#F1F5F9] border border-[#E2E8F0] flex items-center justify-center text-[#0F172A] font-bold hover:bg-[#E2E8F0] disabled:opacity-30 disabled:cursor-not-allowed transition-colors text-lg leading-none"
                  >
                    −
                  </button>
                  <div className="flex-1 text-center">
                    <span className="text-2xl font-bold text-[#0F172A]">{selectedTable.seats}</span>
                    <span className="text-xs text-[#64748B] ml-1">seats</span>
                  </div>
                  <button
                    onClick={() => updateSeats(selectedTable.id, +1)}
                    disabled={selectedTable.seats >= MAX_SEATS}
                    className="w-9 h-9 rounded-xl bg-[#F1F5F9] border border-[#E2E8F0] flex items-center justify-center text-[#0F172A] font-bold hover:bg-[#E2E8F0] disabled:opacity-30 disabled:cursor-not-allowed transition-colors text-lg leading-none"
                  >
                    +
                  </button>
                </div>
                <div className="flex justify-between mt-2">
                  {[2, 4, 6, 8].map(n => (
                    <button
                      key={n}
                      onClick={() => setTables(prev => prev.map(t =>
                        t.id === selectedTable.id ? { ...t, seats: n } : t
                      ))}
                      className={`flex-1 mx-0.5 py-1 text-xs rounded-lg font-medium transition-colors ${
                        selectedTable.seats === n
                          ? 'bg-[#0F3D2E] text-white'
                          : 'bg-[#F1F5F9] text-[#64748B] hover:bg-[#E2E8F0]'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              {/* Position display */}
              <div className="mb-5">
                <label className="block text-xs font-semibold text-[#64748B] uppercase tracking-wider mb-1.5">
                  Position (px)
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(['x', 'y'] as const).map(axis => (
                    <div key={axis} className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3 py-2 text-center">
                      <span className="block text-[10px] text-[#94A3B8] font-semibold uppercase">{axis}</span>
                      <span className="text-sm font-semibold text-[#0F172A]">
                        {Math.round(selectedTable[axis])}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <Button fullWidth onClick={() => setSelectedId(null)}>
                Done Editing
              </Button>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-dashed border-[#CBD5E1] p-8 text-center">
              <div className="w-10 h-10 rounded-xl bg-[#F1F5F9] flex items-center justify-center mx-auto mb-3">
                <Settings size={18} className="text-[#94A3B8]" />
              </div>
              <p className="text-sm font-medium text-[#0F172A] mb-1">No table selected</p>
              <p className="text-xs text-[#64748B]">Click any table on the canvas to edit it</p>
            </div>
          )}

          {/* Table list */}
          <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-sm overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#F1F5F9]">
              <h3 className="text-sm font-semibold text-[#0F172A]">All Tables</h3>
              <span className="text-xs text-[#94A3B8]">{tables.length} total</span>
            </div>
            {tables.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-[#94A3B8]">No tables added yet</div>
            ) : (
              <div className="divide-y divide-[#F1F5F9] max-h-64 overflow-y-auto">
                {tables.map((t, i) => (
                  <div
                    key={t.id}
                    className={`flex items-center gap-3 px-4 py-3 transition-colors hover:bg-[#F8FAFC] ${
                      selectedId === t.id ? 'bg-[#0F3D2E]/4' : ''
                    }`}
                  >
                    <button
                      onClick={() => setSelectedId(t.id)}
                      className="flex items-center gap-3 flex-1 min-w-0 text-left"
                    >
                      <div className={`w-7 h-7 rounded-lg flex items-center justify-center text-[10px] font-bold ${
                        selectedId === t.id ? 'bg-[#0F3D2E] text-white' : 'bg-[#F1F5F9] text-[#64748B]'
                      }`}>
                        {i + 1}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <Users size={11} className="text-[#94A3B8]" />
                          <span className="text-xs text-[#64748B]">{t.seats} seats</span>
                        </div>
                      </div>
                      <span className="text-[10px] text-[#94A3B8]">
                        {Math.round(t.x)}, {Math.round(t.y)}
                      </span>
                    </button>
                    <button
                      onClick={() => deleteTable(t.id)}
                      className="p-1 rounded-lg text-red-400 hover:bg-red-50 hover:text-red-600 transition-colors flex-shrink-0"
                      title="Delete table"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* JSON export preview */}
          <details className="bg-white rounded-2xl border border-[#E2E8F0] shadow-sm overflow-hidden group">
            <summary className="flex items-center justify-between px-4 py-3 cursor-pointer text-sm font-semibold text-[#0F172A] hover:bg-[#F8FAFC] transition-colors">
              <span>Layout JSON</span>
              <ChevronRight size={15} className="text-[#94A3B8] group-open:rotate-90 transition-transform" />
            </summary>
            <div className="px-4 pb-4">
              <pre className="bg-[#F8FAFC] border border-[#F1F5F9] rounded-xl p-3 text-[10px] text-[#64748B] overflow-x-auto leading-relaxed">
                {JSON.stringify({ restaurantId: selectedRestaurantId, tables }, null, 2)}
              </pre>
            </div>
          </details>
        </div>
      </div>
    </>
  );
};

export default BizLayoutSetup;
