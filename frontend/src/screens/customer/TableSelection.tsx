import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, Calendar, Clock, Loader, Sparkles, Users } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { TableElement } from '../../components/ui/TableElement';
import { API_CONFIG } from '../../types';
import type { AvailabilityResponse, AvailableSlot, Booking, DetectionZone, Restaurant, Table, TableStatus } from '../../types';

const API_BASE = API_CONFIG.BASE_URL;
const DURATION_OPTIONS = [60, 90, 120] as const;
const DEFAULT_TABLE_SIZE = 72;

interface SlotSummary extends AvailableSlot {
  key: string;
  availableTableIds: number[];
}

interface FloorPlanTable extends Table {
  displayStatus: TableStatus;
}

export default function TableSelection() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const restaurantId = Number(id);
  const validRestaurantId = Number.isFinite(restaurantId) && restaurantId > 0;

  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [duration, setDuration] = useState<number>(90);
  const [selectedSlotKey, setSelectedSlotKey] = useState<string | null>(null);
  const [selectedTableId, setSelectedTableId] = useState<number | null>(null);
  const [availability, setAvailability] = useState<AvailabilityResponse | null>(null);
  const [layoutTables, setLayoutTables] = useState<Table[]>([]);
  const [detections, setDetections] = useState<DetectionZone[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [loadingLayout, setLoadingLayout] = useState(false);
  const [loadingNow, setLoadingNow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [usingNowMode, setUsingNowMode] = useState(false);
  const [nowStartIso, setNowStartIso] = useState<string | null>(null);
  const [availableNowTables, setAvailableNowTables] = useState<Table[]>([]);

  useEffect(() => {
    if (!validRestaurantId) {
      return;
    }

    fetch(`${API_BASE}${API_CONFIG.ENDPOINTS.RESTAURANTS_DETAIL(restaurantId)}`)
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => setRestaurant(data))
      .catch(() => setRestaurant(null));
  }, [restaurantId, validRestaurantId]);

  useEffect(() => {
    if (!validRestaurantId) {
      return;
    }

    let cancelled = false;

    const fetchFloorPlan = async () => {
      try {
        if (!cancelled) {
          setLoadingLayout(true);
        }

        const [layoutResponse, detectionResponse] = await Promise.all([
          fetch(`${API_BASE}${API_CONFIG.ENDPOINTS.LAYOUT_GET(restaurantId)}`),
          fetch(`${API_BASE}${API_CONFIG.ENDPOINTS.DETECTION_GET(restaurantId)}`),
        ]);

        const layoutData = layoutResponse.ok ? (await layoutResponse.json() as { tables: Table[] }) : { tables: [] };
        const detectionData = detectionResponse.ok
          ? await detectionResponse.json() as { detections?: DetectionZone[]; zones?: DetectionZone[] }
          : { detections: [] };

        if (!cancelled) {
          setLayoutTables(layoutData.tables || []);
          setDetections(detectionData.detections ?? detectionData.zones ?? []);
        }
      } catch {
        if (!cancelled) {
          setLayoutTables([]);
          setDetections([]);
        }
      } finally {
        if (!cancelled) {
          setLoadingLayout(false);
        }
      }
    };

    void fetchFloorPlan();
    const interval = window.setInterval(() => {
      void fetchFloorPlan();
    }, 10000);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [restaurantId, validRestaurantId]);

  useEffect(() => {
    if (!validRestaurantId) {
      return;
    }

    let cancelled = false;
    setLoadingSlots(true);
    setError(null);
    setSelectedSlotKey(null);
    setSelectedTableId(null);
    setUsingNowMode(false);
    setNowStartIso(null);
    setAvailableNowTables([]);

    fetch(`${API_BASE}${API_CONFIG.ENDPOINTS.TABLES_AVAILABILITY(restaurantId)}?date=${selectedDate}&duration=${duration}`)
      .then(async (response) => {
        if (!response.ok) {
          const data = await response.json().catch(() => ({ error: 'Failed to load availability' }));
          throw new Error(data.error || 'Failed to load availability');
        }
        return response.json() as Promise<AvailabilityResponse>;
      })
      .then((data) => {
        if (!cancelled) {
          setAvailability(data);
        }
      })
      .catch((fetchError) => {
        if (!cancelled) {
          setAvailability(null);
          setError(fetchError instanceof Error ? fetchError.message : 'Failed to load availability');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingSlots(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [duration, restaurantId, selectedDate, validRestaurantId]);

  const slotOptions = useMemo<SlotSummary[]>(() => {
    if (!availability?.tables?.length) {
      return [];
    }

    const slotMap = new Map<string, SlotSummary>();
    availability.tables.forEach((tableAvailability) => {
      tableAvailability.availableSlots.forEach((slot) => {
        const key = `${slot.start}-${slot.end}`;
        const existing = slotMap.get(key);
        if (!existing) {
          slotMap.set(key, {
            ...slot,
            key,
            availableTableIds: slot.available ? [tableAvailability.tableId] : [],
          });
          return;
        }
        if (slot.available) {
          existing.available = true;
          existing.availableTableIds.push(tableAvailability.tableId);
        }
      });
    });

    return Array.from(slotMap.values()).sort((left, right) => left.start.localeCompare(right.start));
  }, [availability]);

  const availableTablesForSelectedSlot = useMemo(() => {
    if (usingNowMode) {
      return availableNowTables;
    }
    if (!availability || !selectedSlotKey) {
      return [] as Table[];
    }

    const [start, end] = selectedSlotKey.split('-');
    return availability.tables
      .filter((tableAvailability) => tableAvailability.availableSlots.some((slot) => slot.start === start && slot.end === end && slot.available))
      .map((tableAvailability) => ({
        id: tableAvailability.tableId,
        name: tableAvailability.tableName,
        seats: tableAvailability.seats,
        x: 0,
        y: 0,
        width: 72,
        height: 72,
      }));
  }, [availability, availableNowTables, selectedSlotKey, usingNowMode]);

  const availableTableIds = useMemo(() => {
    if (usingNowMode) {
      return new Set(availableNowTables.map((table) => table.id));
    }
    return new Set(availableTablesForSelectedSlot.map((table) => table.id));
  }, [availableNowTables, availableTablesForSelectedSlot, usingNowMode]);

  const detectionMap = useMemo(() => new Map(detections.map((detection) => [detection.tableId, detection])), [detections]);

  const floorPlanTables = useMemo<FloorPlanTable[]>(() => {
    return layoutTables.map((table) => {
      const isOccupied = Boolean(detectionMap.get(table.id)?.isOccupied);
      const hasAvailabilityContext = usingNowMode || Boolean(selectedSlotKey);

      let displayStatus: TableStatus = 'available';
      if (isOccupied) {
        displayStatus = 'occupied';
      } else if (hasAvailabilityContext) {
        displayStatus = availableTableIds.has(table.id) ? 'available' : 'reserved';
      } else if (table.status) {
        displayStatus = table.status;
      }

      return {
        ...table,
        width: table.width || DEFAULT_TABLE_SIZE,
        height: table.height || DEFAULT_TABLE_SIZE,
        displayStatus,
      };
    });
  }, [availableTableIds, detectionMap, layoutTables, selectedSlotKey, usingNowMode]);

  const canvasContainerRef = useRef<HTMLDivElement>(null);
  const [canvasDims, setCanvasDims] = useState({ w: 720, h: 420 });

  useEffect(() => {
    const el = canvasContainerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const { width, height } = entries[0].contentRect;
      if (width > 0 && height > 0) setCanvasDims({ w: width, h: height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const selectedTable = availableTablesForSelectedSlot.find((table) => table.id === selectedTableId) ?? null;

  const handleAutoSuggest = () => {
    const bestTable = [...availableTablesForSelectedSlot].sort((left, right) => left.seats - right.seats || left.id - right.id)[0];
    if (bestTable) {
      setSelectedTableId(bestTable.id);
    }
  };

  const handleBookNow = async () => {
    if (!validRestaurantId) {
      return;
    }

    setLoadingNow(true);
    setError(null);
    setSelectedTableId(null);
    setSelectedSlotKey(null);

    try {
      const now = new Date();
      const end = new Date(now.getTime() + duration * 60000);
      const [layoutResponse, bookingsResponse] = await Promise.all([
        fetch(`${API_BASE}${API_CONFIG.ENDPOINTS.LAYOUT_GET(restaurantId)}`),
        fetch(`${API_BASE}${API_CONFIG.ENDPOINTS.BOOKINGS_GET(restaurantId)}`),
      ]);

      const layoutData = layoutResponse.ok ? (await layoutResponse.json() as { tables: Table[] }) : { tables: [] };
      const bookingsData = bookingsResponse.ok ? (await bookingsResponse.json() as { bookings: Booking[] }) : { bookings: [] };

      const freeTables = (layoutData.tables || []).filter((table) =>
        !(bookingsData.bookings || []).some((booking) =>
          booking.tableId === table.id &&
          new Date(booking.startTime) < end &&
          new Date(booking.endTime) > now,
        ),
      );

      setUsingNowMode(true);
      setNowStartIso(now.toISOString());
      setAvailableNowTables(freeTables);
    } catch (fetchError) {
      setError(fetchError instanceof Error ? fetchError.message : 'Failed to load current availability');
    } finally {
      setLoadingNow(false);
    }
  };

  const confirmationUrl = useMemo(() => {
    // Slot times from the API are Bangkok local (HH:MM). Append +07:00 so the
    // ISO string is unambiguous in any browser and the backend parses it correctly.
    const startIso = usingNowMode
      ? nowStartIso
      : selectedSlotKey
        ? `${selectedDate}T${selectedSlotKey.split('-')[0]}:00+07:00`
        : null;

    if (!selectedTableId || !startIso) {
      return null;
    }

    return `/booking/${restaurantId}?table=${selectedTableId}&time=${encodeURIComponent(startIso)}&duration=${duration}`;
  }, [duration, nowStartIso, restaurantId, selectedDate, selectedSlotKey, selectedTableId, usingNowMode]);

  if (!validRestaurantId) {
    return (
      <div className="space-y-6 p-8">
        <div>
          <h1 className="text-2xl font-bold text-[#0F172A]">Select a restaurant</h1>
          <p className="text-sm text-[#64748B] mt-2">Pick a restaurant to view live table availability.</p>
        </div>
        <p className="text-sm text-[#64748B]">Please navigate to a restaurant from the home page.</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#fcfbf9]">
      <div className="bg-white border-b border-gray-100 sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between">
          <button onClick={() => navigate(-1)} className="p-2 -ml-2 text-gray-900 bg-gray-50 rounded-full hover:bg-gray-100">
            <ArrowLeft size={20} />
          </button>
          <div className="text-center">
            <h1 className="font-bold text-lg text-gray-900">Book a Table</h1>
            <p className="text-xs text-gray-500">{restaurant?.name ?? 'Choose your slot'}</p>
          </div>
          <div className="w-8" />
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 lg:py-8 space-y-6">
        <div className="bg-white rounded-3xl border border-gray-100 p-5 shadow-[0_4px_18px_rgba(0,0,0,0.04)] space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-2">Step 1 · Select Date</p>
              <div className="flex items-center gap-3 bg-gray-50 rounded-2xl px-4 py-3 border border-gray-200">
                <Calendar size={16} className="text-gray-400" />
                <input
                  type="date"
                  value={selectedDate}
                  min={new Date().toISOString().slice(0, 10)}
                  onChange={(event) => setSelectedDate(event.target.value)}
                  className="flex-1 bg-transparent text-sm font-semibold text-gray-900 outline-none"
                />
              </div>
            </div>

            <div>
              <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-2">Duration</p>
              <div className="grid grid-cols-3 gap-2">
                {DURATION_OPTIONS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    onClick={() => setDuration(option)}
                    className={`rounded-2xl border px-3 py-3 text-sm font-bold transition ${duration === option ? 'bg-[#123524] text-white border-[#123524]' : 'bg-gray-50 text-gray-700 border-gray-200 hover:border-[#123524]/40'}`}
                  >
                    {option} min
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 items-center justify-between border-t border-gray-100 pt-4">
            <div>
              <p className="text-xs font-bold text-gray-500 uppercase tracking-wide">Step 2 · Fetch Availability</p>
              <p className="text-sm text-gray-600 mt-1">Only the overlapping time range is blocked.</p>
            </div>
            <Button
              type="button"
              className="bg-[#fcfce8] !text-[#854d0e] border border-[#fef08a] hover:bg-[#fef9c3]"
              onClick={handleBookNow}
              disabled={loadingNow}
            >
              {loadingNow ? <><Loader size={16} className="animate-spin" /> Finding tables...</> : <><Sparkles size={16} /> Book Now</>}
            </Button>
          </div>
        </div>

        <div className="bg-white rounded-3xl border border-gray-100 p-5 shadow-[0_4px_18px_rgba(0,0,0,0.04)] space-y-4">
          <div>
            <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-1">Step 3 · Select Time Slot</p>
            <p className="text-sm text-gray-600">Unavailable slots are disabled. Different times remain bookable.</p>
          </div>

          {loadingSlots ? (
            <div className="flex items-center justify-center gap-2 py-10 text-gray-500"><Loader size={16} className="animate-spin" /> Loading slots...</div>
          ) : error ? (
            <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
          ) : slotOptions.length === 0 ? (
            <div className="rounded-2xl border border-gray-200 bg-gray-50 px-4 py-8 text-sm text-gray-500 text-center">No slots available for this date.</div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {slotOptions.map((slot) => {
                const isSelected = !usingNowMode && selectedSlotKey === slot.key;
                const isDisabled = slot.availableTableIds.length === 0;
                return (
                  <button
                    key={slot.key}
                    type="button"
                    disabled={isDisabled}
                    onClick={() => {
                      setUsingNowMode(false);
                      setSelectedSlotKey(slot.key);
                      setSelectedTableId(null);
                    }}
                    className={`rounded-2xl border px-4 py-4 text-left transition ${isSelected ? 'border-[#123524] bg-[#123524] text-white' : isDisabled ? 'border-gray-200 bg-gray-50 text-gray-400 cursor-not-allowed' : 'border-gray-200 bg-white hover:border-[#123524]/40'}`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="font-bold">{slot.start} - {slot.end}</p>
                        <p className={`text-xs mt-1 ${isSelected ? 'text-white/80' : 'text-gray-500'}`}>
                          {slot.availableTableIds.length > 0 ? `${slot.availableTableIds.length} tables available` : 'Unavailable'}
                        </p>
                      </div>
                      <Clock size={16} className={isSelected ? 'text-white' : 'text-gray-400'} />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="bg-white rounded-3xl border border-gray-100 p-5 shadow-[0_4px_18px_rgba(0,0,0,0.04)] space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-1">Step 4 · Select Table</p>
              <p className="text-sm text-gray-600">
                {usingNowMode ? 'Showing tables available right now.' : selectedSlotKey ? 'Showing tables available for the selected slot.' : 'Choose a slot first to see available tables.'}
              </p>
            </div>
            <Button type="button" className="bg-[#fcfce8] !text-[#854d0e] border border-[#fef08a] hover:bg-[#fef9c3]" onClick={handleAutoSuggest} disabled={availableTablesForSelectedSlot.length === 0}>
              <Sparkles size={16} /> Auto Suggest
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-2xl border border-gray-200 bg-gray-50 px-4 py-3 text-xs font-medium text-gray-600">
            <span className="font-bold text-gray-700">Booking availability</span>
            <div className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-[#22c55e]" /> Available</div>
            <div className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-[#eab308]" /> Reserved for this slot</div>
            <span className="h-4 w-px bg-gray-200" aria-hidden="true" />
            <div className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-[#ef4444]" /> Physically occupied now</div>
          </div>

          {loadingLayout ? (
            <div className="flex items-center justify-center gap-2 py-10 text-gray-500"><Loader size={16} className="animate-spin" /> Loading floor plan...</div>
          ) : floorPlanTables.length === 0 ? (
            <div className="rounded-2xl border border-gray-200 bg-gray-50 px-4 py-8 text-sm text-gray-500 text-center">No floor plan available for this restaurant yet.</div>
          ) : availableTablesForSelectedSlot.length === 0 && (usingNowMode || selectedSlotKey) ? (
            <div className="rounded-2xl border border-gray-200 bg-gray-50 px-4 py-8 text-sm text-gray-500 text-center">No tables available for the selected time.</div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-3xl border border-gray-200 bg-[#f8f9fa] overflow-hidden">
                <div
                  ref={canvasContainerRef}
                  className="relative bg-[radial-gradient(#e5e7eb_1px,transparent_1px)] [background-size:24px_24px] w-full"
                  style={{ height: 'calc(100vh - 440px)', minHeight: 320 }}
                >
                  {floorPlanTables.map((table) => {
                    const canSelect = table.displayStatus === 'available' && (usingNowMode || Boolean(selectedSlotKey));
                    const sz = Math.max(Math.round((table.width || DEFAULT_TABLE_SIZE / canvasDims.w) * canvasDims.w), 56);
                    return (
                      <div
                        key={table.id}
                        className="absolute"
                        style={{ left: Math.round(table.x * canvasDims.w), top: Math.round(table.y * canvasDims.h) }}
                      >
                        <TableElement
                          id={table.name}
                          seats={table.seats}
                          status={table.displayStatus}
                          selected={selectedTableId === table.id}
                          size={sz}
                          onClick={canSelect ? () => setSelectedTableId(table.id) : undefined}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {floorPlanTables.map((table) => {
                  const isSelected = selectedTableId === table.id;
                  return (
                    <button
                      key={`summary-${table.id}`}
                      type="button"
                      disabled={table.displayStatus !== 'available' || (!usingNowMode && !selectedSlotKey)}
                      onClick={() => setSelectedTableId(table.id)}
                      className={`rounded-2xl border px-4 py-4 text-left transition ${isSelected ? 'border-[#123524] bg-[#123524] text-white' : table.displayStatus === 'available' && (usingNowMode || selectedSlotKey) ? 'border-gray-200 bg-white hover:border-[#123524]/40' : 'border-gray-200 bg-gray-50 text-gray-400 cursor-not-allowed'}`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="font-bold">{table.name}</p>
                          <p className={`text-xs mt-1 ${isSelected ? 'text-white/80' : 'text-gray-500'}`}>{table.seats} seats</p>
                        </div>
                        <div className="text-right">
                          <Users size={16} className={isSelected ? 'text-white' : 'text-gray-400'} />
                          <p className={`mt-1 text-[11px] font-bold uppercase ${isSelected ? 'text-white/80' : table.displayStatus === 'available' ? 'text-[#15803d]' : table.displayStatus === 'occupied' ? 'text-[#b91c1c]' : 'text-[#a16207]'}`}>
                            {table.displayStatus}
                          </p>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="bg-white rounded-3xl border border-gray-100 p-5 shadow-[0_4px_18px_rgba(0,0,0,0.04)] space-y-4">
          <div>
            <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-1">Step 5 · Confirm</p>
            <p className="text-sm text-gray-600">
              {selectedTable ? `${selectedTable.name} selected.` : 'Choose a slot and table to continue.'}
            </p>
          </div>
          {confirmationUrl ? (
            <Link to={confirmationUrl}>
              <Button fullWidth className="h-14 text-base font-bold bg-[#123524] hover:bg-[#1a4d35]">
                Confirm Booking
              </Button>
            </Link>
          ) : (
            <Button fullWidth disabled className="h-14 text-base font-bold">Confirm Booking</Button>
          )}
        </div>
      </div>
    </div>
  );
}
