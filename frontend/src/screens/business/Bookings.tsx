import { useState, useEffect, useCallback } from 'react';
import { AlertCircle, Loader, Clock, Users, MapPin, Zap, CheckCircle, XCircle, RefreshCw, Search, AlertTriangle, Activity, Wifi } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { API_CONFIG } from '../../types';
import { useAuth } from '../../contexts/AuthContext';

const API_BASE = API_CONFIG.BASE_URL;

interface BookingData {
  id: number;
  tableId: number;
  tableName?: string;
  customer: string;
  startTime: string;
  endTime: string;
  status: 'pending' | 'confirmed' | 'arrived' | 'completed' | 'cancelled';
  guestCount?: number;
  customerPhone?: string;
}

interface MonitorData {
  restaurantId: number;
  timestamp: string;
  summary: {
    total: number;
    occupied: number;
    reserved: number;
    available: number;
  };
}

interface DetectionHealth {
  lastUpdateTime: Date | null;
  isHealthy: boolean;
  status: 'healthy' | 'delayed' | 'offline';
}

// Helper: Format time only (HH:MM)
function formatTime(dateStr: string): string {
  try {
    const date = new Date(dateStr);
    const BKK = 'Asia/Bangkok';
    return date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: BKK });
  } catch {
    return dateStr;
  }
}

// Helper: Get minutes until booking start time
function getMinutesUntilStart(startIso: string): number {
  const start = new Date(startIso);
  const now = new Date();
  return Math.floor((start.getTime() - now.getTime()) / (1000 * 60));
}

// Helper: Get urgency text
function getUrgencyText(minutesUntil: number): string | null {
  if (minutesUntil < 0) {
    return `Late by ${Math.abs(minutesUntil)} min`;
  }
  if (minutesUntil < 60) {
    return `Arriving in ${minutesUntil} min`;
  }
  if (minutesUntil < 120) {
    return `Arriving in ${Math.floor(minutesUntil / 60)}h ${minutesUntil % 60}m`;
  }
  return null;
}

// Helper: Get summary card info
interface SummaryCard {
  label: string;
  count: number;
  color: string;
  bgColor: string;
  icon: React.ReactNode;
}

// Helper: Get status badge info based on actual stored status
const getStatusBadgeInfo = (status: string): { color: string; bgColor: string; label: string } => {
  const badges: Record<string, { color: string; bgColor: string; label: string }> = {
    pending: { color: 'text-gray-700', bgColor: 'bg-gray-100', label: 'Pending' },
    confirmed: { color: 'text-yellow-700', bgColor: 'bg-yellow-100', label: 'Confirmed' },
    arrived: { color: 'text-blue-700', bgColor: 'bg-blue-100', label: 'Arrived' },
    cancelled: { color: 'text-red-700', bgColor: 'bg-red-100', label: 'Cancelled' },
    completed: { color: 'text-gray-700', bgColor: 'bg-gray-100', label: 'Completed' },
  };
  return badges[status] || { color: 'text-gray-700', bgColor: 'bg-gray-100', label: status };
};

// Helper: Get date range for filtering
function getDateRange(filter: 'today' | 'tomorrow' | 'all'): [Date, Date] | null {
  if (filter === 'all') return null;
  
  const now = new Date();
  const bkkTime = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Bangkok' }));
  const year = bkkTime.getFullYear();
  const month = bkkTime.getMonth();
  const date = bkkTime.getDate();
  
  if (filter === 'today') {
    const start = new Date(year, month, date, 0, 0, 0, 0);
    const end = new Date(year, month, date, 23, 59, 59, 999);
    return [start, end];
  }
  
  // tomorrow
  const start = new Date(year, month, date + 1, 0, 0, 0, 0);
  const end = new Date(year, month, date + 1, 23, 59, 59, 999);
  return [start, end];
}

// Helper: Check if booking falls in date range
function isBookingInDateRange(startIso: string, range: [Date, Date] | null): boolean {
  if (!range) return true;
  const bookingDate = new Date(startIso);
  return bookingDate >= range[0] && bookingDate <= range[1];
}

const BizBookings = () => {
  const { token } = useAuth();
  const [bookings, setBookings] = useState<BookingData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFilter, setDateFilter] = useState<'today' | 'tomorrow' | 'all'>('today');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [monitor, setMonitor] = useState<MonitorData | null>(null);
  const [detectionHealth, setDetectionHealth] = useState<DetectionHealth>({
    lastUpdateTime: null,
    isHealthy: false,
    status: 'offline',
  });
  const [restaurantId, setRestaurantId] = useState<number | null>(null);

  const fetchBookings = useCallback(async () => {
    try {
      setError(null);
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`${API_BASE}${API_CONFIG.ENDPOINTS.BIZ_BOOKINGS}`, { headers });
      const data = await res.json();
      setBookings(data.bookings || []);
      
      // Get restaurant ID from response if available
      if (data.restaurantId && !restaurantId) {
        setRestaurantId(data.restaurantId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load bookings');
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  }, [token, restaurantId]);

  const fetchMonitorData = useCallback(async () => {
    if (!restaurantId) return;
    try {
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`${API_BASE}${API_CONFIG.ENDPOINTS.MONITOR(restaurantId)}`, { headers });
      if (res.ok) {
        const data = await res.json();
        setMonitor(data);
        
        // Update detection health based on timestamp freshness
        const lastUpdate = new Date(data.timestamp);
        const now = new Date();
        const minutesSinceUpdate = (now.getTime() - lastUpdate.getTime()) / (1000 * 60);
        
        let status: 'healthy' | 'delayed' | 'offline' = 'healthy';
        if (minutesSinceUpdate > 5) status = 'delayed';
        if (minutesSinceUpdate > 15) status = 'offline';
        
        setDetectionHealth({
          lastUpdateTime: lastUpdate,
          isHealthy: status === 'healthy',
          status,
        });
      }
    } catch {
      setDetectionHealth({
        lastUpdateTime: null,
        isHealthy: false,
        status: 'offline',
      });
    }
  }, [restaurantId, token]);

  // Manual refresh handler
  const handleRefresh = useCallback(() => {
    setIsRefreshing(true);
    void fetchBookings();
    void fetchMonitorData();
  }, [fetchBookings, fetchMonitorData]);

  useEffect(() => {
    fetchBookings();
    fetchMonitorData();
    const bookingInterval = setInterval(() => {
      void fetchBookings();
      void fetchMonitorData();
    }, 30000);
    return () => clearInterval(bookingInterval);
  }, [fetchBookings, fetchMonitorData]);

  const cancelBooking = async (bookingId: number) => {
    if (!window.confirm('Cancel this booking?')) return;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const res = await fetch(`${API_BASE}${API_CONFIG.ENDPOINTS.BOOKINGS_CANCEL(bookingId)}`, { method: 'POST', headers });
    if (res.ok) {
      fetchBookings();
    } else {
      alert('Failed to cancel booking');
    }
  };

  // TODO: Backend endpoint missing - POST /api/bookings/{id}/mark-arrived/
  const markArrived = async (bookingId: number) => {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`${API_BASE}/api/bookings/${bookingId}/mark-arrived/`, {
        method: 'POST',
        headers,
      });
      if (res.ok) {
        await fetchBookings();
      } else {
        const data = await res.json();
        alert(`Error: ${data.error || 'Failed to mark booking as arrived'}`);
      }
    } catch (err) {
      alert(`Error: ${err instanceof Error ? err.message : 'Failed to mark booking as arrived'}`);
    }
  };

  // TODO: Backend endpoint missing - POST /api/bookings/{id}/mark-completed/
  const markCompleted = async (bookingId: number) => {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`${API_BASE}/api/bookings/${bookingId}/mark-completed/`, {
        method: 'POST',
        headers,
      });
      if (res.ok) {
        await fetchBookings();
      } else {
        const data = await res.json();
        alert(`Error: ${data.error || 'Failed to mark booking as completed'}`);
      }
    } catch (err) {
      alert(`Error: ${err instanceof Error ? err.message : 'Failed to mark booking as completed'}`);
    }
  };

  const approveBooking = async (bookingId: number) => {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`${API_BASE}/api/bookings/${bookingId}/approve/`, {
        method: 'POST',
        headers,
      });
      if (res.ok) {
        await fetchBookings();
      } else {
        const data = await res.json();
        alert(`Error: ${data.error || 'Failed to approve booking'}`);
      }
    } catch (err) {
      alert(`Error: ${err instanceof Error ? err.message : 'Failed to approve booking'}`);
    }
  };

  const rejectBooking = async (bookingId: number) => {
    if (!window.confirm('Reject this booking?')) return;
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`${API_BASE}/api/bookings/${bookingId}/reject/`, {
        method: 'POST',
        headers,
      });
      if (res.ok) {
        await fetchBookings();
      } else {
        const data = await res.json();
        alert(`Error: ${data.error || 'Failed to reject booking'}`);
      }
    } catch (err) {
      alert(`Error: ${err instanceof Error ? err.message : 'Failed to reject booking'}`);
    }
  };

  // Apply filters
  const dateRange = getDateRange(dateFilter);
  const filteredBookings = bookings.filter(b => {
    // Apply date filter
    if (!isBookingInDateRange(b.startTime, dateRange)) return false;
    // Apply search filter (case-insensitive)
    if (searchQuery.trim()) {
      return b.customer.toLowerCase().includes(searchQuery.toLowerCase());
    }
    return true;
  });

  // Categorize filtered bookings by actual stored status
  // Pending: awaiting approval
  const pendingBookings = filteredBookings.filter(b => b.status === 'pending');
  
  // Confirmed bookings split into:
  // - Needs Attention: arriving within 2 hours or overdue
  // - Upcoming Reservations: all others
  const confirmedBookings = filteredBookings.filter(b => b.status === 'confirmed');
  const needsAttention = confirmedBookings.filter(b => {
    const minutesUntil = getMinutesUntilStart(b.startTime);
    return minutesUntil <= 120 && minutesUntil > -30; // within 2 hours or up to 30min overdue
  }).sort((a, b) => getMinutesUntilStart(a.startTime) - getMinutesUntilStart(b.startTime));
  
  const upcomingReservations = confirmedBookings.filter(b => {
    const minutesUntil = getMinutesUntilStart(b.startTime);
    return minutesUntil > 120; // more than 2 hours away
  }).sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());
  
  // Other statuses
  const arrivedBookings = filteredBookings.filter(b => b.status === 'arrived');
  const completedBookings = filteredBookings.filter(b => b.status === 'completed');
  const cancelledBookings = filteredBookings.filter(b => b.status === 'cancelled');

  // Summary cards data - actual status counts (not derived)
  const summaryCards: SummaryCard[] = [
    { label: 'Pending', count: pendingBookings.length, color: 'text-orange-700', bgColor: 'bg-orange-50', icon: <AlertTriangle size={20} /> },
    { label: 'Confirmed', count: confirmedBookings.length, color: 'text-yellow-700', bgColor: 'bg-yellow-50', icon: <Zap size={20} /> },
    { label: 'Arrived', count: arrivedBookings.length, color: 'text-blue-700', bgColor: 'bg-blue-50', icon: <CheckCircle size={20} /> },
    { label: 'Completed', count: completedBookings.length, color: 'text-gray-700', bgColor: 'bg-gray-50', icon: <CheckCircle size={20} /> },
    { label: 'Cancelled', count: cancelledBookings.length, color: 'text-red-700', bgColor: 'bg-red-50', icon: <XCircle size={20} /> },
  ];

  const BookingCard = ({ booking, urgencyLevel }: { booking: BookingData; urgencyLevel?: 'high' | 'medium' }) => {
    const badgeInfo = getStatusBadgeInfo(booking.status);
    const minutesUntil = getMinutesUntilStart(booking.startTime);
    const urgencyText = getUrgencyText(minutesUntil);

    return (
      <div
        className={`bg-white rounded-lg border shadow-sm overflow-hidden transition-all hover:shadow-md ${
          urgencyLevel === 'high'
            ? 'border-yellow-300 ring-1 ring-yellow-200'
            : urgencyLevel === 'medium'
              ? 'border-orange-200'
              : 'border-gray-200'
        }`}
      >
        <div className="p-4">
          {/* Top row: Customer + Status + Urgency */}
          <div className="flex items-center justify-between gap-3 mb-3">
            <div className="flex-1 min-w-0">
              <h3 className="font-bold text-base text-gray-900 truncate">{booking.customer}</h3>
              <p className="text-xs text-gray-500 mt-0.5">
                {booking.tableName || `Table ${booking.tableId}`}
              </p>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              {urgencyText && (
                <span className={`text-xs font-bold px-2 py-1 rounded-full ${
                  minutesUntil < 0 ? 'bg-red-100 text-red-700' : 'bg-yellow-100 text-yellow-700'
                }`}>
                  {urgencyText}
                </span>
              )}
              <span className={`text-xs font-bold px-2 py-1 rounded-full ${badgeInfo.bgColor} ${badgeInfo.color}`}>
                {badgeInfo.label}
              </span>
            </div>
          </div>

          {/* Info grid: Time, Guests, Table */}
          <div className="grid grid-cols-3 gap-2 mb-3 p-3 bg-gray-50 rounded-lg border border-gray-100">
            {/* Time */}
            <div className="flex items-center gap-2">
              <Clock size={14} className="text-gray-400 flex-shrink-0" />
              <div className="min-w-0">
                <p className="text-xs text-gray-500 font-medium">Time</p>
                <p className="text-sm font-bold text-gray-900">{formatTime(booking.startTime)}</p>
              </div>
            </div>

            {/* Guests */}
            <div className="flex items-center gap-2">
              <Users size={14} className="text-gray-400 flex-shrink-0" />
              <div>
                <p className="text-xs text-gray-500 font-medium">Guests</p>
                <p className="text-sm font-bold text-gray-900">{booking.guestCount || 'N/A'}</p>
              </div>
            </div>

            {/* Table */}
            <div className="flex items-center gap-2">
              <MapPin size={14} className="text-gray-400 flex-shrink-0" />
              <div>
                <p className="text-xs text-gray-500 font-medium">Table</p>
                <p className="text-sm font-bold text-gray-900">{booking.tableName || `#${booking.tableId}`}</p>
              </div>
            </div>
          </div>

          {/* Action buttons based on status */}
          {booking.status === 'pending' && (
            <div className="flex gap-2">
              <Button
                className="flex-1 h-9 text-xs bg-green-600 hover:bg-green-700 text-white font-medium"
                onClick={() => void approveBooking(booking.id)}
              >
                Approve
              </Button>
              <Button
                className="flex-1 h-9 text-xs bg-red-600 hover:bg-red-700 text-white font-medium"
                onClick={() => void rejectBooking(booking.id)}
              >
                Reject
              </Button>
            </div>
          )}
          {booking.status === 'confirmed' && (
            <div className="flex gap-2">
              <Button
                className="flex-1 h-9 text-xs bg-green-600 hover:bg-green-700 text-white font-medium"
                onClick={() => void markArrived(booking.id)}
              >
                Mark Arrived
              </Button>
              <Button
                variant="ghost"
                className="px-3 h-9 text-xs text-red-500 hover:bg-red-50 font-semibold"
                onClick={() => void cancelBooking(booking.id)}
              >
                Cancel
              </Button>
            </div>
          )}
          {booking.status === 'arrived' && (
            <Button
              className="w-full h-9 text-xs bg-blue-600 hover:bg-blue-700 text-white font-medium"
              onClick={() => void markCompleted(booking.id)}
            >
              Mark Completed
            </Button>
          )}
          {(booking.status === 'completed' || booking.status === 'cancelled') && (
            <div className="text-xs text-gray-500 text-center py-2">No actions available</div>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Header */}
      <div className="bg-white border-b border-gray-200 sticky top-0 z-50">
        <div className="p-4 max-w-6xl mx-auto">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="font-bold text-2xl text-gray-900">Bookings</h1>
              <p className="text-xs text-gray-500 mt-1">Real-time dining operations dashboard</p>
            </div>
            <Button
              onClick={handleRefresh}
              disabled={isRefreshing}
              className="flex items-center gap-2 h-10 px-3 bg-blue-600 hover:bg-blue-700 text-white font-medium"
            >
              <RefreshCw size={16} className={isRefreshing ? 'animate-spin' : ''} />
              <span className="hidden sm:inline">{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
            </Button>
          </div>
        </div>
      </div>

      <div className="bg-gray-50 min-h-screen">
        <div className="p-4 max-w-6xl mx-auto">
          {/* Search & Filter Controls */}
          <div className="mb-6 space-y-3 bg-white rounded-lg border border-gray-200 p-4 shadow-sm">
            {/* Search Input */}
            <div className="relative">
              <Search size={18} className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                placeholder="Search by customer name..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
              />
            </div>

            {/* Date Tabs */}
            <div className="flex gap-2 flex-wrap">
              {['today', 'tomorrow', 'all'].map((tab) => (
                <button
                  key={tab}
                  onClick={() => setDateFilter(tab as 'today' | 'tomorrow' | 'all')}
                  className={`px-4 py-2 rounded-lg font-medium text-sm transition-all ${
                    dateFilter === tab
                      ? 'bg-blue-600 text-white shadow-md'
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                >
                  {tab.charAt(0).toUpperCase() + tab.slice(1)}
                </button>
              ))}
            </div>
          </div>

          {/* Operations Summary Widget */}
          <div className="mb-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white rounded-lg border border-gray-200 p-4 shadow-sm">
              <p className="text-xs text-gray-600 font-medium mb-1">Today's Bookings</p>
              <p className="text-3xl font-bold text-gray-900">{bookings.length}</p>
            </div>
            <div className="bg-white rounded-lg border border-gray-200 p-4 shadow-sm">
              <p className="text-xs text-gray-600 font-medium mb-1">Today's Guests</p>
              <p className="text-3xl font-bold text-gray-900">
                {bookings.reduce((sum, b) => sum + (b.guestCount || 0), 0)}
              </p>
            </div>
            <div className="bg-orange-50 rounded-lg border border-orange-200 p-4 shadow-sm">
              <p className="text-xs text-orange-700 font-medium mb-1">Pending Approval</p>
              <p className="text-3xl font-bold text-orange-700">{pendingBookings.length}</p>
            </div>
            <div className="bg-yellow-50 rounded-lg border border-yellow-200 p-4 shadow-sm">
              <p className="text-xs text-yellow-700 font-medium mb-1">Needs Attention</p>
              <p className="text-3xl font-bold text-yellow-700">{needsAttention.length}</p>
            </div>
          </div>

          {/* AI Occupancy Widget */}
          {monitor && (
            <div className="mb-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="bg-blue-50 rounded-lg border border-blue-200 p-4 shadow-sm">
                <p className="text-xs text-blue-700 font-medium mb-1 flex items-center gap-2">
                  <Activity size={14} />
                  Total Tables
                </p>
                <p className="text-3xl font-bold text-blue-900">{monitor.summary.total}</p>
              </div>
              <div className="bg-green-50 rounded-lg border border-green-200 p-4 shadow-sm">
                <p className="text-xs text-green-700 font-medium mb-1">Available</p>
                <p className="text-3xl font-bold text-green-700">{monitor.summary.available}</p>
              </div>
              <div className="bg-blue-50 rounded-lg border border-blue-200 p-4 shadow-sm">
                <p className="text-xs text-blue-700 font-medium mb-1">Occupied (AI)</p>
                <p className="text-3xl font-bold text-blue-900">{monitor.summary.occupied}</p>
              </div>
              <div className="bg-yellow-50 rounded-lg border border-yellow-200 p-4 shadow-sm">
                <p className="text-xs text-yellow-700 font-medium mb-1">Reserved (Booking)</p>
                <p className="text-3xl font-bold text-yellow-700">{monitor.summary.reserved}</p>
              </div>
            </div>
          )}

          {/* Detection Health Widget */}
          <div className="mb-6 bg-white rounded-lg border border-gray-200 p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Wifi
                  size={20}
                  className={
                    detectionHealth.status === 'healthy'
                      ? 'text-green-600'
                      : detectionHealth.status === 'delayed'
                        ? 'text-yellow-600'
                        : 'text-red-600'
                  }
                />
                <div>
                  <p className="text-sm font-semibold text-gray-900">
                    Detection Health:{' '}
                    <span
                      className={
                        detectionHealth.status === 'healthy'
                          ? 'text-green-600'
                          : detectionHealth.status === 'delayed'
                            ? 'text-yellow-600'
                            : 'text-red-600'
                      }
                    >
                      {detectionHealth.status === 'healthy'
                        ? '🟢 Healthy'
                        : detectionHealth.status === 'delayed'
                          ? '🟡 Delayed'
                          : '🔴 Offline'}
                    </span>
                  </p>
                  {detectionHealth.lastUpdateTime && (
                    <p className="text-xs text-gray-500 mt-1">
                      Last update: {detectionHealth.lastUpdateTime.toLocaleTimeString('en-US', { timeZone: 'Asia/Bangkok' })}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Summary Cards */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-6">
            {summaryCards.map((card, idx) => (
              <div key={idx} className={`rounded-lg border border-gray-200 p-4 ${card.bgColor} shadow-sm`}>
                <div className={`flex items-center gap-2 mb-2 ${card.color}`}>
                  {card.icon}
                </div>
                <p className="text-2xl font-bold text-gray-900">{card.count}</p>
                <p className="text-xs font-medium text-gray-600 mt-1">{card.label}</p>
              </div>
            ))}
          </div>

          {error && (
            <div className="flex items-start gap-3 bg-red-50 p-4 rounded-lg border border-red-200 mb-4">
              <AlertCircle size={20} className="text-red-600 shrink-0 mt-0.5" />
              <p className="text-sm text-red-700 font-medium">{error}</p>
            </div>
          )}

          {loading ? (
            <div className="flex flex-col items-center justify-center gap-3 py-24 text-gray-500">
              <Loader className="animate-spin" size={32} />
              <span className="font-medium">Loading bookings...</span>
            </div>
          ) : (
            <>
              {/* PENDING APPROVAL */}
              {pendingBookings.length > 0 && (
                <div className="mb-6">
                  <div className="flex items-center gap-2 mb-3">
                    <AlertTriangle size={20} className="text-orange-600" />
                    <h2 className="font-bold text-lg text-gray-900">Pending Approval</h2>
                    <span className="inline-flex items-center justify-center h-6 w-6 rounded-full bg-orange-100 text-orange-700 text-xs font-bold">
                      {pendingBookings.length}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {pendingBookings.map(booking => (
                      <BookingCard key={booking.id} booking={booking} urgencyLevel="high" />
                    ))}
                  </div>
                </div>
              )}

              {/* NEEDS ATTENTION - Confirmed arriving within 2 hours or overdue */}
              {needsAttention.length > 0 && (
                <div className="mb-6">
                  <div className="flex items-center gap-2 mb-3">
                    <Zap size={20} className="text-yellow-600" />
                    <h2 className="font-bold text-lg text-gray-900">Needs Attention</h2>
                    <span className="inline-flex items-center justify-center h-6 w-6 rounded-full bg-yellow-100 text-yellow-700 text-xs font-bold">
                      {needsAttention.length}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {needsAttention.map(booking => (
                      <BookingCard key={booking.id} booking={booking} urgencyLevel="high" />
                    ))}
                  </div>
                </div>
              )}

              {/* UPCOMING RESERVATIONS - Confirmed bookings more than 2 hours away */}
              {upcomingReservations.length > 0 && (
                <div className="mb-6">
                  <div className="flex items-center gap-2 mb-3">
                    <Clock size={20} className="text-gray-600" />
                    <h2 className="font-bold text-lg text-gray-900">Upcoming Reservations</h2>
                    <span className="inline-flex items-center justify-center h-6 w-6 rounded-full bg-gray-100 text-gray-700 text-xs font-bold">
                      {upcomingReservations.length}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {upcomingReservations.map(booking => (
                      <BookingCard key={booking.id} booking={booking} />
                    ))}
                  </div>
                </div>
              )}

              {/* ARRIVED */}
              {arrivedBookings.length > 0 && (
                <div className="mb-6">
                  <div className="flex items-center gap-2 mb-3">
                    <CheckCircle size={20} className="text-blue-600" />
                    <h2 className="font-bold text-lg text-gray-900">Arrived</h2>
                    <span className="inline-flex items-center justify-center h-6 w-6 rounded-full bg-blue-100 text-blue-700 text-xs font-bold">
                      {arrivedBookings.length}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {arrivedBookings.map(booking => (
                      <BookingCard key={booking.id} booking={booking} />
                    ))}
                  </div>
                </div>
              )}

              {/* COMPLETED TODAY */}
              {completedBookings.length > 0 && (
                <div className="mb-6">
                  <div className="flex items-center gap-2 mb-3">
                    <CheckCircle size={20} className="text-gray-600" />
                    <h2 className="font-bold text-lg text-gray-900">Completed Today</h2>
                    <span className="inline-flex items-center justify-center h-6 w-6 rounded-full bg-gray-100 text-gray-700 text-xs font-bold">
                      {completedBookings.length}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 opacity-70">
                    {completedBookings.map(booking => (
                      <BookingCard key={booking.id} booking={booking} />
                    ))}
                  </div>
                </div>
              )}

              {/* CANCELLED TODAY */}
              {cancelledBookings.length > 0 && (
                <div className="mb-6">
                  <div className="flex items-center gap-2 mb-3">
                    <XCircle size={20} className="text-red-600" />
                    <h2 className="font-bold text-lg text-gray-900">Cancelled Today</h2>
                    <span className="inline-flex items-center justify-center h-6 w-6 rounded-full bg-red-100 text-red-700 text-xs font-bold">
                      {cancelledBookings.length}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 opacity-60">
                    {cancelledBookings.map(booking => (
                      <BookingCard key={booking.id} booking={booking} />
                    ))}
                  </div>
                </div>
              )}

              {/* Empty state */}
              {pendingBookings.length === 0 && needsAttention.length === 0 && upcomingReservations.length === 0 && arrivedBookings.length === 0 && completedBookings.length === 0 && cancelledBookings.length === 0 && (
                <div className="text-center py-20 text-gray-500">
                  <Clock size={40} className="mx-auto mb-3 opacity-30" />
                  <p className="font-medium mb-1">No bookings</p>
                  <p className="text-xs">Come back later or check another date</p>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
};

export default BizBookings;
