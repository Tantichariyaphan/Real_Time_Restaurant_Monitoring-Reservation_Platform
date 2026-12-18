import { useEffect, useState, useCallback } from 'react';
import { Clock, Loader, LogIn, MapPin, Phone, Mail, ExternalLink, StickyNote, Users, ChevronDown, ChevronUp } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '../../components/ui/Button';
import type { Booking, Restaurant } from '../../types';
import { API_CONFIG } from '../../types';
import { useAuth } from '../../contexts/AuthContext';
import { apiGet } from '../../api/client';

const MyBookings = () => {
  const { user, loading: authLoading } = useAuth();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedBookingId, setExpandedBookingId] = useState<number | null>(null);
  const [restaurantDetails, setRestaurantDetails] = useState<Record<number, Restaurant>>({});
  const [detailsLoadingId, setDetailsLoadingId] = useState<number | null>(null);
  const [currentTime, setCurrentTime] = useState(new Date());

  const fetchBookings = useCallback(async () => {
    if (!user) return;
    try {
      setLoading(true);
      const data = await apiGet<{ bookings: Booking[] }>(API_CONFIG.ENDPOINTS.BOOKINGS_MY, true);
      setBookings(data.bookings ?? []);
    } catch (err) {
      setError('Failed to load bookings');
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    fetchBookings();
    const timer = setInterval(() => setCurrentTime(new Date()), 60000);
    return () => clearInterval(timer);
  }, [fetchBookings]);

  // Helper: Get booking status badge info
  const getStatusBadgeInfo = (booking: Booking, startTime: Date): { color: string; bgColor: string; label: string; icon?: string } => {
    if (booking.status === 'cancelled') {
      return { color: 'text-red-700', bgColor: 'bg-red-100', label: 'Cancelled' };
    }
    if (booking.status === 'completed') {
      return { color: 'text-gray-700', bgColor: 'bg-gray-100', label: 'Completed' };
    }
    if (booking.status === 'arrived') {
      return { color: 'text-blue-700', bgColor: 'bg-blue-100', label: 'Arrived' };
    }

    const now = currentTime;
    const msUntilStart = startTime.getTime() - now.getTime();
    const minutesUntilStart = msUntilStart / (1000 * 60);

    if (minutesUntilStart < 60 && minutesUntilStart > 0) {
      return { color: 'text-yellow-700', bgColor: 'bg-yellow-100', label: 'Arriving Soon' };
    }
    if (minutesUntilStart <= 0) {
      return { color: 'text-blue-700', bgColor: 'bg-blue-100', label: 'Arrived' };
    }

    return { color: 'text-green-700', bgColor: 'bg-green-100', label: 'Confirmed' };
  };

  // Helper: Get countdown text
  const getCountdownText = (startTime: Date): string => {
    const now = currentTime;
    const msUntilStart = startTime.getTime() - now.getTime();
    const minutesUntilStart = msUntilStart / (1000 * 60);
    const hoursUntilStart = minutesUntilStart / 60;
    const daysUntilStart = hoursUntilStart / 24;

    const today = new Date();
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const startDate = new Date(startTime);
    const startDateLocal = new Date(startDate.toLocaleString('en-US', { timeZone: 'Asia/Bangkok' }));
    const todayLocal = new Date(today.toLocaleString('en-US', { timeZone: 'Asia/Bangkok' }));
    const tomorrowLocal = new Date(tomorrow.toLocaleString('en-US', { timeZone: 'Asia/Bangkok' }));

    startDateLocal.setHours(0, 0, 0, 0);
    todayLocal.setHours(0, 0, 0, 0);
    tomorrowLocal.setHours(0, 0, 0, 0);

    if (startDateLocal.getTime() === todayLocal.getTime()) {
      if (minutesUntilStart < 60) return `Starts in ${Math.ceil(minutesUntilStart)} min`;
      if (hoursUntilStart < 24) return `Starts in ${Math.floor(hoursUntilStart)} h`;
    }

    if (startDateLocal.getTime() === tomorrowLocal.getTime()) {
      return 'Starts tomorrow';
    }

    if (daysUntilStart > 0 && daysUntilStart <= 7) {
      return `Starts in ${Math.floor(daysUntilStart)} days`;
    }

    return '';
  };

  // Helper: Categorize bookings
  const categorizeBookings = (): {
    today: Booking[];
    upcoming: Booking[];
    history: Booking[];
    cancelled: Booking[];
  } => {
    const today = new Date();
    const todayStart = new Date(today.toLocaleString('en-US', { timeZone: 'Asia/Bangkok' }));
    todayStart.setHours(0, 0, 0, 0);
    const todayEnd = new Date(todayStart);
    todayEnd.setDate(todayEnd.getDate() + 1);

    const today_bookings: Booking[] = [];
    const upcoming: Booking[] = [];
    const history: Booking[] = [];
    const cancelled: Booking[] = [];

    bookings.forEach(booking => {
      if (booking.status === 'cancelled') {
        cancelled.push(booking);
      } else if (booking.status === 'completed') {
        history.push(booking);
      } else {
        const startTime = new Date(booking.startTime);
        if (startTime >= todayStart && startTime < todayEnd) {
          today_bookings.push(booking);
        } else if (startTime >= todayEnd) {
          upcoming.push(booking);
        } else {
          history.push(booking);
        }
      }
    });

    return {
      today: today_bookings.sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime()),
      upcoming: upcoming.sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime()),
      history: history.sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime()),
      cancelled: cancelled.sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime()),
    };
  };

  const formatDate = (dateStr: string): string => {
    const date = new Date(dateStr);
    const BKK = 'Asia/Bangkok';
    return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: BKK });
  };

  const formatTime = (dateStr: string): string => {
    const date = new Date(dateStr);
    const BKK = 'Asia/Bangkok';
    return date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', timeZone: BKK });
  };

  const toggleDetails = async (booking: Booking) => {
    if (expandedBookingId === booking.id) {
      setExpandedBookingId(null);
      return;
    }

    setExpandedBookingId(booking.id);

    if (restaurantDetails[booking.restaurantId]) {
      return;
    }

    try {
      setDetailsLoadingId(booking.id);
      const data = await apiGet<Restaurant>(API_CONFIG.ENDPOINTS.RESTAURANTS_DETAIL(booking.restaurantId), false);
      setRestaurantDetails((prev) => ({ ...prev, [booking.restaurantId]: data }));
    } catch (detailError) {
      console.error(detailError);
    } finally {
      setDetailsLoadingId(null);
    }
  };

  const renderDetails = (booking: Booking) => {
    if (expandedBookingId !== booking.id) {
      return null;
    }

    const restaurant = restaurantDetails[booking.restaurantId];

    return (
      <div className="mt-4 pt-4 border-t border-gray-200 space-y-3">
        {detailsLoadingId === booking.id && !restaurant ? (
          <div className="flex items-center gap-2 text-sm text-gray-500">
            <Loader size={14} className="animate-spin" /> Loading details...
          </div>
        ) : null}

        <div className="grid gap-4 text-sm text-gray-700">
          {restaurant && (
            <div className="flex items-start gap-3">
              <MapPin size={16} className="mt-0.5 text-gray-400 flex-shrink-0" />
              <div>
                <p className="font-semibold text-gray-900 mb-0.5">Restaurant Location</p>
                <p className="text-gray-900">{restaurant?.name}</p>
                <p className="text-gray-500 text-xs mt-1">{restaurant?.address || 'Address unavailable'}</p>
              </div>
            </div>
          )}

          {(restaurant?.phone || booking.customerPhone) && (
            <div className="flex items-start gap-3">
              <Phone size={16} className="mt-0.5 text-gray-400 flex-shrink-0" />
              <div>
                <p className="font-semibold text-gray-900 mb-0.5">Contact</p>
                <p>{restaurant?.phone || booking.customerPhone || 'Phone unavailable'}</p>
              </div>
            </div>
          )}

          {restaurant?.email && (
            <div className="flex items-start gap-3">
              <Mail size={16} className="mt-0.5 text-gray-400 flex-shrink-0" />
              <div>
                <p className="font-semibold text-gray-900 mb-0.5">Email</p>
                <p>{restaurant?.email}</p>
              </div>
            </div>
          )}

          {booking.note && (
            <div className="flex items-start gap-3">
              <StickyNote size={16} className="mt-0.5 text-gray-400 flex-shrink-0" />
              <div>
                <p className="font-semibold text-gray-900 mb-0.5">Special Notes</p>
                <p className="text-gray-600">{booking.note}</p>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-2 pt-2">
          <Link to={`/restaurant/${booking.restaurantId}`}>
            <Button variant="outline" className="h-9 text-xs border-gray-200">
              <ExternalLink size={13} /> View Restaurant
            </Button>
          </Link>
        </div>
      </div>
    );
  };

  const BookingCard = ({ booking }: { booking: Booking }) => {
    const startTime = new Date(booking.startTime);
    const badgeInfo = getStatusBadgeInfo(booking, startTime);
    const countdownText = getCountdownText(startTime);

    return (
      <div
        className="bg-white rounded-lg border border-gray-200 shadow-sm hover:shadow-md transition-shadow overflow-hidden mb-3"
      >
        <div className="p-4">
          {/* Top row: Restaurant name + Status badge */}
          <div className="flex items-start justify-between gap-3 mb-3">
            <div className="flex-1 min-w-0">
              <h3 className="font-semibold text-base text-gray-900 truncate">
                {booking.restaurantName ?? `Restaurant ${booking.restaurantId}`}
              </h3>
            </div>
            <span className={`text-xs font-semibold px-2.5 py-1 rounded-full whitespace-nowrap flex-shrink-0 ${badgeInfo.bgColor} ${badgeInfo.color}`}>
              {badgeInfo.label}
            </span>
          </div>

          {/* Grid: Date/Time, Guests, Table */}
          <div className="grid grid-cols-3 gap-3 mb-3">
            {/* Date & Time */}
            <div className="flex items-start gap-2">
              <Clock size={16} className="mt-0.5 text-gray-400 flex-shrink-0" />
              <div className="min-w-0">
                <p className="text-xs text-gray-500 font-medium">Date & Time</p>
                <p className="text-sm font-semibold text-gray-900">{formatDate(booking.startTime)}</p>
                <p className="text-xs text-gray-600">{formatTime(booking.startTime)}</p>
              </div>
            </div>

            {/* Guests */}
            <div className="flex items-start gap-2">
              <Users size={16} className="mt-0.5 text-gray-400 flex-shrink-0" />
              <div>
                <p className="text-xs text-gray-500 font-medium">Guests</p>
                <p className="text-sm font-semibold text-gray-900">{booking.guestCount || 'N/A'}</p>
              </div>
            </div>

            {/* Table */}
            <div>
              <p className="text-xs text-gray-500 font-medium">Table</p>
              <p className="text-sm font-semibold text-gray-900">{booking.tableName || `Table ${booking.tableId}`}</p>
            </div>
          </div>

          {/* Countdown text */}
          {countdownText && (
            <div className="text-xs text-gray-500 font-medium mb-3">{countdownText}</div>
          )}

          {/* Action buttons */}
          <div className="flex items-center justify-between">
            <button
              onClick={() => void toggleDetails(booking)}
              className="text-xs font-semibold text-[#123524] hover:text-[#1a4d35] flex items-center gap-1"
            >
              {expandedBookingId === booking.id ? (
                <>
                  <ChevronUp size={14} /> Hide Details
                </>
              ) : (
                <>
                  <ChevronDown size={14} /> View Details
                </>
              )}
            </button>
            {booking.status !== 'cancelled' && booking.status !== 'completed' && (
              <button
                onClick={() => void handleCancel(booking.id)}
                className="text-xs font-semibold text-red-500 hover:text-red-700"
              >
                Cancel
              </button>
            )}
          </div>
        </div>

        {/* Expandable details */}
        {expandedBookingId === booking.id && (
          <div className="bg-gray-50 px-4 py-3 border-t border-gray-200">
            {renderDetails(booking)}
          </div>
        )}
      </div>
    );
  };

  const handleCancel = async (bookingId: number) => {
    if (!window.confirm('Cancel this booking?')) return;
    try {
      const endpoint = API_CONFIG.ENDPOINTS.BOOKINGS_CANCEL(bookingId);
      const res = await fetch(API_CONFIG.BASE_URL + endpoint, {
        method: 'POST',
        headers: { Authorization: `Bearer ${localStorage.getItem('access_token')}` },
      });
      if (res.ok) {
        setBookings(prev => prev.map(b => b.id === bookingId ? { ...b, status: 'cancelled' as const } : b));
      }
    } catch {
      alert('Error cancelling booking');
    }
  };

  if (authLoading) {
    return <div className="flex items-center justify-center min-h-screen"><Loader className="animate-spin" /></div>;
  }

  if (!user) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 text-center px-6">
        <LogIn size={40} className="text-gray-400" />
        <h2 className="text-xl font-bold">Sign in to view bookings</h2>
        <p className="text-gray-500 text-sm">You need to be logged in to see your bookings.</p>
        <Link to="/login"><Button>Sign In</Button></Link>
      </div>
    );
  }

  const categorized = categorizeBookings();

  return (
    <>
      <div className="bg-white border-b border-gray-100 p-6">
        <h1 className="font-bold text-2xl">My Bookings</h1>
        <p className="text-sm text-gray-500 mt-1">{user.name}</p>
      </div>

      <div className="p-5 pb-24 max-w-2xl mx-auto">
        {loading && <div className="text-center py-12"><Loader className="animate-spin mx-auto" /></div>}
        {error && <div className="bg-red-50 p-4 rounded-xl text-red-900 text-sm">{error}</div>}
        {!loading && bookings.length === 0 && (
          <div className="text-center py-12 text-gray-500">
            <p className="mb-4">No bookings yet</p>
            <Link to="/"><Button variant="outline">Browse Restaurants</Button></Link>
          </div>
        )}

        {/* TODAY */}
        {categorized.today.length > 0 && (
          <div className="mb-8">
            <div className="flex items-center gap-2 mb-4">
              <h2 className="font-bold text-lg text-gray-900">Today</h2>
              <span className="inline-flex items-center justify-center h-6 w-6 rounded-full bg-blue-100 text-blue-700 text-xs font-semibold">
                {categorized.today.length}
              </span>
            </div>
            <div className="space-y-3">
              {categorized.today.map((booking) => (
                <BookingCard key={booking.id} booking={booking} />
              ))}
            </div>
          </div>
        )}

        {/* UPCOMING */}
        {categorized.upcoming.length > 0 && (
          <div className="mb-8">
            <div className="flex items-center gap-2 mb-4">
              <h2 className="font-bold text-lg text-gray-900">Upcoming</h2>
              <span className="inline-flex items-center justify-center h-6 w-6 rounded-full bg-green-100 text-green-700 text-xs font-semibold">
                {categorized.upcoming.length}
              </span>
            </div>
            <div className="space-y-3">
              {categorized.upcoming.map((booking) => (
                <BookingCard key={booking.id} booking={booking} />
              ))}
            </div>
          </div>
        )}

        {/* HISTORY */}
        {categorized.history.length > 0 && (
          <div className="mb-8">
            <div className="flex items-center gap-2 mb-4">
              <h2 className="font-bold text-lg text-gray-500">History</h2>
              <span className="inline-flex items-center justify-center h-6 w-6 rounded-full bg-gray-100 text-gray-600 text-xs font-semibold">
                {categorized.history.length}
              </span>
            </div>
            <div className="space-y-3 opacity-75">
              {categorized.history.map((booking) => (
                <BookingCard key={booking.id} booking={booking} />
              ))}
            </div>
          </div>
        )}

        {/* CANCELLED */}
        {categorized.cancelled.length > 0 && (
          <div className="mb-8">
            <div className="flex items-center gap-2 mb-4">
              <h2 className="font-bold text-lg text-gray-500">Cancelled</h2>
              <span className="inline-flex items-center justify-center h-6 w-6 rounded-full bg-red-100 text-red-700 text-xs font-semibold">
                {categorized.cancelled.length}
              </span>
            </div>
            <div className="space-y-3 opacity-60">
              {categorized.cancelled.map((booking) => (
                <BookingCard key={booking.id} booking={booking} />
              ))}
            </div>
          </div>
        )}

        {/* All empty state */}
        {categorized.today.length === 0 &&
          categorized.upcoming.length === 0 &&
          categorized.history.length === 0 &&
          categorized.cancelled.length === 0 &&
          !loading && (
            <div className="text-center py-12 text-gray-500">
              <p className="mb-4">No bookings yet</p>
              <Link to="/"><Button variant="outline">Browse Restaurants</Button></Link>
            </div>
          )}
      </div>
    </>
  );
};

export default MyBookings;
