import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { ArrowLeft, Calendar, Loader, MapPin, Users } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { API_CONFIG } from '../../types';
import type { Restaurant, Table } from '../../types';
import { useAuth } from '../../contexts/AuthContext';

const API_BASE = API_CONFIG.BASE_URL;
const VALID_DURATIONS = new Set([60, 90, 120]);

function formatBookingWindow(isoString: string, duration: number) {
  try {
    const start = new Date(isoString);
    const end = new Date(start.getTime() + duration * 60000);
    const BKK = 'Asia/Bangkok';
    const dateLabel = start.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      timeZone: BKK,
    });
    const startLabel = start.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: BKK,
    });
    const endLabel = end.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: BKK,
    });
    return `${dateLabel}, ${startLabel} - ${endLabel}`;
  } catch {
    return 'Invalid booking time';
  }
}

export default function BookingConfirmation() {
  const { user } = useAuth();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const restaurantId = Number(id);
  const tableId = Number(searchParams.get('table'));
  const timeParam = searchParams.get('time') || '';
  const durationParam = Number(searchParams.get('duration') || '90');
  const duration = VALID_DURATIONS.has(durationParam) ? durationParam : 90;
  const hasValidParams = Number.isFinite(restaurantId) && restaurantId > 0 && Number.isFinite(tableId) && tableId > 0 && Boolean(timeParam);

  const [restaurantInfo, setRestaurantInfo] = useState<Restaurant | null>(null);
  const [tableInfo, setTableInfo] = useState<Table | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!hasValidParams) {
      return;
    }

    fetch(`${API_BASE}${API_CONFIG.ENDPOINTS.RESTAURANTS_DETAIL(restaurantId)}`)
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => setRestaurantInfo(data))
      .catch(() => setRestaurantInfo(null));
  }, [hasValidParams, restaurantId]);

  useEffect(() => {
    if (!hasValidParams) {
      return;
    }

    fetch(`${API_BASE}${API_CONFIG.ENDPOINTS.LAYOUT_GET(restaurantId)}`)
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        const foundTable = data?.tables?.find((table: Table) => table.id === tableId) ?? null;
        setTableInfo(foundTable);
      })
      .catch(() => setTableInfo(null));
  }, [hasValidParams, restaurantId, tableId]);

  const bookingSummary = useMemo(() => formatBookingWindow(timeParam, duration), [duration, timeParam]);

  const handleConfirm = async () => {
    if (!hasValidParams) {
      setError('Missing booking details. Please choose a time and table again.');
      return;
    }

    setSaving(true);
    setError(null);

    try {
      const customerName = user?.name?.trim() || user?.email?.trim() || 'Guest';
      const token = localStorage.getItem('access_token');
      const response = await fetch(`${API_BASE}${API_CONFIG.ENDPOINTS.BOOKINGS_CREATE}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          tableId,
          customerName,
          customerPhone: user?.phone ?? '',
          startTime: timeParam,
          duration,
        }),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({ error: 'Failed to create booking' }));
        throw new Error(data.error || 'Failed to create booking');
      }

      navigate('/bookings', { replace: true });
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Failed to create booking');
    } finally {
      setSaving(false);
    }
  };

  if (!hasValidParams) {
    return (
      <div className="min-h-screen bg-[#fcfbf9] px-6 py-10">
        <div className="max-w-xl mx-auto bg-white rounded-3xl border border-gray-100 p-6 shadow-[0_4px_18px_rgba(0,0,0,0.04)] space-y-4">
          <h1 className="text-xl font-bold text-gray-900">Booking details missing</h1>
          <p className="text-sm text-gray-600">Select a restaurant time slot and table before confirming.</p>
          <Button onClick={() => navigate(-1)}>Back</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#fcfbf9]">
      <div className="bg-white border-b border-gray-100 sticky top-0 z-20">
        <div className="max-w-2xl mx-auto px-4 py-4 flex items-center justify-between">
          <button onClick={() => navigate(-1)} className="p-2 -ml-2 text-gray-900 bg-gray-50 rounded-full hover:bg-gray-100">
            <ArrowLeft size={20} />
          </button>
          <h1 className="font-bold text-lg text-gray-900">Confirm Booking</h1>
          <div className="w-8" />
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-4 py-6 space-y-6">
        <div className="bg-white rounded-3xl border border-gray-100 p-6 shadow-[0_4px_18px_rgba(0,0,0,0.04)]">
          <div className="flex gap-4 items-center">
            <div className="w-16 h-16 rounded-2xl bg-gray-100 flex items-center justify-center">
              <MapPin size={24} className="text-gray-400" />
            </div>
            <div>
              <h2 className="font-bold text-lg text-gray-900">{restaurantInfo?.name ?? `Restaurant ${restaurantId}`}</h2>
              <p className="text-gray-500 text-sm">{tableInfo?.name ?? `Table ${tableId}`}</p>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-3xl border border-gray-100 p-6 shadow-[0_4px_18px_rgba(0,0,0,0.04)] space-y-4">
          <div className="flex items-center gap-3">
            <div className="bg-gray-50 rounded-2xl p-3 text-gray-600">
              <Calendar size={18} />
            </div>
            <div>
              <p className="text-xs font-bold text-gray-400 uppercase tracking-wide">Time Slot</p>
              <p className="text-sm font-bold text-gray-900">{bookingSummary}</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="bg-gray-50 rounded-2xl p-3 text-gray-600">
              <Users size={18} />
            </div>
            <div>
              <p className="text-xs font-bold text-gray-400 uppercase tracking-wide">Table</p>
              <p className="text-sm font-bold text-gray-900">{tableInfo?.name ?? `Table ${tableId}`}</p>
              <p className="text-xs text-gray-500 mt-1">{tableInfo?.seats ? `${tableInfo.seats} seats` : `${duration} minutes reserved`}</p>
            </div>
          </div>
        </div>

        {error ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
        ) : null}

        <div className="bg-white rounded-3xl border border-gray-100 p-6 shadow-[0_4px_18px_rgba(0,0,0,0.04)] space-y-4">
          <p className="text-sm text-gray-600">This submits a real reservation for the selected table and time range.</p>
          <Button fullWidth onClick={handleConfirm} disabled={saving} className="h-14 text-base font-bold bg-[#123524] hover:bg-[#1a4d35]">
            {saving ? (
              <span className="flex items-center justify-center gap-2">
                <Loader size={16} className="animate-spin" />
                Creating Booking...
              </span>
            ) : (
              'Confirm Booking'
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
