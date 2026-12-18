import { useParams, Link, useNavigate } from 'react-router';
import { useEffect, useState, useCallback } from 'react';
import { ArrowLeft, Clock, MapPin, Users, Heart, Sparkles, TrendingUp, ChevronRight, Loader, AlertCircle, ImagePlus } from 'lucide-react';
import { API_CONFIG } from '../../types';
import type { LayoutTable, DetectionTable, Booking, MergedTableData, Restaurant, MenuItem, OpeningHour } from '../../types';
import { useAuth } from '../../contexts/AuthContext';

type TableStatus = 'available' | 'occupied' | 'reserved' | 'maintenance';

/** ============================================================================
 * UTILITIES
 * ============================================================================ */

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
    isCurrentlyOccupied: detection?.isOccupied ?? false,
    activeBooking: booking,
  };
}

/** ============================================================================
 * MAIN COMPONENT
 * ============================================================================ */

const RestaurantDetail = () => {
  const { token } = useAuth();
  const { id } = useParams<{ id: string }>();
  const restaurantId = Number(id);
  const hasRestaurantId = Number.isFinite(restaurantId) && restaurantId > 0;
  const navigate = useNavigate();

  // Restaurant info from API
  const [restaurantInfo, setRestaurantInfo] = useState<Restaurant | null>(null);
  const [openingHours, setOpeningHours] = useState<OpeningHour[]>([]);
  const [hoursLoading, setHoursLoading] = useState(true);
  const [favoriteLoading, setFavoriteLoading] = useState(false);

  // Data fetching state
  const [tables, setTables] = useState<MergedTableData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Menu
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [menuLoading, setMenuLoading] = useState(true);

  // API base - CRITICAL: Must be http://127.0.0.1:8000 (not /api route)
  const API_BASE = 'http://127.0.0.1:8000';

  // Fetch restaurant info
  useEffect(() => {
    if (!hasRestaurantId) return;
    fetch(API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS.RESTAURANTS_DETAIL(restaurantId), {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    })
      .then(r => r.json())
      .then(data => setRestaurantInfo(data))
      .catch(() => {});
  }, [restaurantId, hasRestaurantId, token]);

  useEffect(() => {
    if (!hasRestaurantId) return;
    setHoursLoading(true);
    fetch(API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS.RESTAURANTS_HOURS(restaurantId))
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('Failed to load hours')))
      .then((data) => setOpeningHours(data.hours ?? []))
      .catch(() => setOpeningHours([]))
      .finally(() => setHoursLoading(false));
  }, [restaurantId, hasRestaurantId]);

  // Fetch menu
  useEffect(() => {
    if (!hasRestaurantId) return;
    setMenuLoading(true);
    fetch(API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS.MENU_GET(restaurantId))
      .then(r => r.json())
      .then(data => setMenuItems(data.items ?? []))
      .catch(() => {})
      .finally(() => setMenuLoading(false));
  }, [restaurantId, hasRestaurantId]);

  // Fetch and merge all data
  const fetchTableData = useCallback(async () => {
    if (!hasRestaurantId) return;
    try {
      setLoading(true);
      setError(null);

      const [layoutRes, detectionRes, bookingsRes] = await Promise.all([
        fetch(`${API_BASE}${API_CONFIG.ENDPOINTS.LAYOUT_GET(restaurantId)}`),
        fetch(`${API_BASE}${API_CONFIG.ENDPOINTS.DETECTION_GET(restaurantId)}`),
        fetch(`${API_BASE}${API_CONFIG.ENDPOINTS.BOOKINGS_GET(restaurantId)}`),
      ]);

      // Parse responses
      const layoutData = layoutRes.ok ? await layoutRes.json() : { tables: [] };
      const detectionData = detectionRes.ok ? await detectionRes.json() : { detections: [] };
      const bookingsData = bookingsRes.ok ? await bookingsRes.json() : { bookings: [] };
      const detections = detectionData.detections ?? detectionData.zones ?? [];

      const detectionMap = new Map<number, DetectionTable>(
        detections.map((d: DetectionTable) => [d.tableId, d])
      );
      const bookingMap = new Map<number, Booking>(
        (bookingsData.bookings || []).map((b: Booking) => [b.tableId, b])
      );

      // Merge data
      const merged = layoutData.tables.map((table: LayoutTable) =>
        mergeTableData(table, detectionMap, bookingMap)
      );
      setTables(merged);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load table data');
      console.error('Table data fetch error:', err);
    } finally {
      setLoading(false);
    }
  }, [restaurantId, hasRestaurantId, API_BASE]);

  // Fetch on mount and set up polling
  useEffect(() => {
    if (!hasRestaurantId) {
      setLoading(false);
      return;
    }
    fetchTableData();
    const interval = setInterval(fetchTableData, 5000); // Poll every 5 seconds
    return () => clearInterval(interval);
  }, [fetchTableData, hasRestaurantId]);

  // Calculate table stats
  const freeTables = tables.filter(t => t.status === 'available').length;
  const busyTables = tables.filter(t => t.status === 'occupied').length;
  const reservedTables = tables.filter(t => t.status === 'reserved').length;
  const liveStatus = busyTables > 0 ? 'Busy' : reservedTables > 0 ? 'Reserved' : 'Available';
  const todayHours = openingHours[new Date().getDay() === 0 ? 6 : new Date().getDay() - 1];
  const serviceHours = todayHours && !todayHours.isClosed && todayHours.openTime && todayHours.closeTime
    ? `${todayHours.openTime} - ${todayHours.closeTime}`
    : 'Closed today';
  const galleryImages = [restaurantInfo?.coverImage, restaurantInfo?.image, ...(restaurantInfo?.images ?? [])]
    .filter((value, index, array): value is string => Boolean(value) && array.indexOf(value as string) === index);

  const toggleFavorite = async () => {
    if (!token || !restaurantInfo) return;
    try {
      setFavoriteLoading(true);
      const method = restaurantInfo.isFavorite ? 'DELETE' : 'POST';
      const response = await fetch(API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS.RESTAURANTS_FAVORITE(restaurantId), {
        method,
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error('Failed to update favorite');
      const data = await response.json();
      setRestaurantInfo((prev) => prev ? { ...prev, isFavorite: data.isFavorite } : prev);
    } catch (err) {
      console.error(err);
    } finally {
      setFavoriteLoading(false);
    }
  };

  if (!hasRestaurantId) {
    return (
      <div className="min-h-screen flex items-center justify-center px-6 text-center text-gray-500">
        <div>
          <AlertCircle size={32} className="mx-auto mb-3" />
          <p className="font-semibold text-gray-900">Restaurant not found</p>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="relative h-72 md:h-96 w-full overflow-hidden bg-gray-900">
        {restaurantInfo?.image ? (
          <img src={restaurantInfo.image} alt={restaurantInfo.name} className="w-full h-full object-cover opacity-90 scale-105" />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-[#123524]/30 to-[#123524]/10 flex items-center justify-center">
            <span className="text-6xl font-extrabold text-white/30">{restaurantInfo?.name?.[0] ?? '?'}</span>
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-transparent to-black/90"></div>
        <button onClick={() => navigate(-1)} className="absolute top-6 left-4 bg-white/20 backdrop-blur-md p-2.5 rounded-full text-white border border-white/10 hover:bg-white/30 transition-colors">
          <ArrowLeft size={20} />
        </button>
        <button onClick={() => void toggleFavorite()} disabled={favoriteLoading} className="absolute top-6 right-4 bg-white/20 backdrop-blur-md p-2.5 rounded-full text-white border border-white/10 hover:bg-white/30 transition-colors disabled:opacity-60">
          {favoriteLoading ? <Loader size={20} className="animate-spin" /> : <Heart size={20} fill={restaurantInfo?.isFavorite ? 'currentColor' : 'none'} />}
        </button>
        <div className="absolute bottom-8 left-6 right-6 text-white max-w-7xl mx-auto md:left-10 md:right-10">
          <div className="flex items-center gap-2 mb-2">
            <span className="flex items-center gap-1 bg-white/20 px-2.5 py-1 rounded-md backdrop-blur-sm text-xs font-semibold border border-white/10">
              <span className="text-yellow-400">★</span> {restaurantInfo?.rating?.toFixed(1) ?? '—'}
            </span>
            <span className="flex items-center gap-1 text-sm font-medium text-gray-200">
              <MapPin size={14} /> {restaurantInfo?.address || 'Address unavailable'}
            </span>
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight mb-1">{restaurantInfo?.name ?? ''}</h1>
          <p className="text-gray-300 text-sm">{restaurantInfo?.category || 'Restaurant'}{restaurantInfo?.priceRange ? ` • ${restaurantInfo.priceRange}` : ''}</p>
        </div>
      </div>

      <div className="bg-[#fcfbf9] -mt-6 rounded-t-3xl relative p-6 sm:p-8 lg:px-10 flex-1 h-full grid grid-cols-1 lg:grid-cols-2 items-start gap-6 shadow-[0_-8px_30px_rgba(0,0,0,0.12)] z-10">
        
        {/* AI Insight Panel: Current Pulse */}
        <div className="bg-white rounded-2xl p-4 shadow-[0_4px_20px_rgba(0,0,0,0.03)] border border-gray-100 relative overflow-hidden">
          <div className="absolute top-0 right-0 w-24 h-24 bg-[#123524]/5 rounded-bl-full -z-0"></div>
          <div className="flex items-center gap-2 mb-3 relative z-10">
            <Sparkles size={16} className="text-[#123524]" />
            <h3 className="font-bold text-[#123524] text-sm">Live Pulse</h3>
            <span className="bg-green-100 text-green-700 text-[10px] font-bold px-2 py-0.5 rounded-full ml-auto flex items-center gap-1.5">
              <span className="relative flex h-1.5 w-1.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-green-500"></span>
              </span>
              Real-time
            </span>
          </div>
          
          <div className="flex items-center justify-between mt-2 relative z-10">
            <div className="flex-1 text-left">
              <p className="text-gray-400 text-[11px] font-bold uppercase tracking-wider mb-1">Status</p>
              <span className="inline-flex rounded-full bg-[#123524]/10 px-3 py-1 text-sm font-semibold text-[#123524]">
                {liveStatus}
              </span>
            </div>
            <div className="w-px h-10 bg-gray-100 mx-3"></div>
            <div className="flex-1 text-center">
              <p className="text-gray-400 text-[11px] font-bold uppercase tracking-wider mb-1">Hours</p>
              <div className="flex items-center justify-center gap-1.5 font-bold text-gray-900 text-lg">
                <Clock size={16} className="text-[#123524]" /> {serviceHours}
              </div>
            </div>
            <div className="w-px h-10 bg-gray-100 mx-3"></div>
            <div className="flex-1 text-right">
              <p className="text-gray-400 text-[11px] font-bold uppercase tracking-wider mb-1">Tables</p>
              <div className="flex items-center justify-end gap-1.5 font-bold text-gray-900 text-lg capitalize">
                <Users size={16} className="text-[#123524]" /> {tables.length}
              </div>
            </div>
          </div>
          
          <div className="mt-4 pt-3 border-t border-gray-50 flex items-start gap-3 relative z-10">
            <div className="bg-[#123524]/10 p-1.5 rounded-lg text-[#123524]">
              <TrendingUp size={14} />
            </div>
            <p className="text-xs text-gray-600 font-medium leading-tight">
              Live availability is based on the current floor plan, active bookings, and occupancy detections.
            </p>
          </div>
        </div>

        {/* Table Status Overview */}
        {loading ? (
          <div className="bg-white rounded-2xl p-4 shadow-[0_2px_10px_rgba(0,0,0,0.02)] border border-gray-100 flex items-center justify-center gap-2 text-gray-500">
            <Loader size={16} className="animate-spin" /> Loading tables...
          </div>
        ) : error ? (
          <div className="bg-red-50 rounded-2xl p-4 shadow-[0_2px_10px_rgba(0,0,0,0.02)] border border-red-200 flex items-start gap-3 text-red-700">
            <AlertCircle size={16} className="mt-0.5 flex-shrink-0" />
            <div>
              <p className="font-bold text-sm">{error}</p>
              <p className="text-xs mt-1">Table status unavailable</p>
            </div>
          </div>
        ) : tables.length > 0 ? (
          <div className="bg-white rounded-2xl p-4 shadow-[0_2px_10px_rgba(0,0,0,0.02)] border border-gray-100">
            <h3 className="font-bold text-gray-900 text-sm mb-3 flex items-center gap-2">
              <Users size={14} className="text-[#123524]" /> Table Availability
            </h3>
            <div className="grid grid-cols-3 gap-3">
              <div className="bg-green-50 rounded-xl p-3 border border-green-100 text-center">
                <p className="text-green-600 text-lg font-bold">{freeTables}</p>
                <p className="text-green-700 text-[10px] font-bold uppercase tracking-wider">Free</p>
              </div>
              <div className="bg-red-50 rounded-xl p-3 border border-red-100 text-center">
                <p className="text-red-600 text-lg font-bold">{busyTables}</p>
                <p className="text-red-700 text-[10px] font-bold uppercase tracking-wider">Busy</p>
              </div>
              <div className="bg-yellow-50 rounded-xl p-3 border border-yellow-100 text-center">
                <p className="text-yellow-600 text-lg font-bold">{reservedTables}</p>
                <p className="text-yellow-700 text-[10px] font-bold uppercase tracking-wider">Reserved</p>
              </div>
            </div>
          </div>
        ) : null}

        {/* Menu */}
        {(menuLoading || menuItems.length > 0) && (
          <div className="bg-white rounded-2xl p-4 shadow-[0_2px_10px_rgba(0,0,0,0.02)] border border-gray-100">
            <h3 className="font-bold text-gray-900 text-sm mb-3">Menu</h3>
            {menuLoading ? (
              <div className="flex items-center gap-2 text-gray-400 py-4 justify-center">
                <Loader size={14} className="animate-spin" /> Loading menu...
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {menuItems.map(item => (
                  <div key={item.id} className="flex items-center gap-3">
                    <div className="w-14 h-14 rounded-xl bg-gray-100 overflow-hidden shrink-0">
                      {item.image ? (
                        <img src={item.image} alt={item.name} className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-gray-300">
                          <ImagePlus size={16} />
                        </div>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-gray-900 text-sm truncate">{item.name}</p>
                      {item.description && (
                        <p className="text-gray-400 text-xs line-clamp-1">{item.description}</p>
                      )}
                    </div>
                    <p className="font-extrabold text-[#123524] text-sm shrink-0">${item.price.toFixed(2)}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="bg-white rounded-2xl p-4 shadow-[0_2px_10px_rgba(0,0,0,0.02)] border border-gray-100">
          <h3 className="font-bold text-gray-900 text-sm mb-3">Opening Hours</h3>
          {hoursLoading ? (
            <div className="text-sm text-gray-500 flex items-center gap-2"><Loader size={14} className="animate-spin" /> Loading weekly schedule...</div>
          ) : openingHours.length === 0 ? (
            <p className="text-sm text-gray-500">No opening hours configured.</p>
          ) : (
            <div className="space-y-2">
              {openingHours.map((hour) => (
                <div key={hour.dayOfWeek} className="flex items-center justify-between text-sm">
                  <span className="font-medium text-gray-700">{hour.dayLabel}</span>
                  <span className="text-gray-500">{hour.isClosed ? 'Closed' : `${hour.openTime} - ${hour.closeTime}`}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-2xl p-4 shadow-[0_2px_10px_rgba(0,0,0,0.02)] border border-gray-100">
          <h3 className="font-bold text-gray-900 text-sm mb-3">Gallery</h3>
          {galleryImages.length === 0 ? (
            <p className="text-sm text-gray-500">No gallery images uploaded.</p>
          ) : (
            <div className="grid grid-cols-3 gap-3">
              {galleryImages.map((image, index) => (
                <div key={`${image}-${index}`} className="rounded-2xl overflow-hidden bg-gray-100 aspect-square">
                  <img src={image} alt={`${restaurantInfo?.name ?? 'Restaurant'} ${index + 1}`} className="w-full h-full object-cover" />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-2xl p-4 shadow-[0_2px_10px_rgba(0,0,0,0.02)] border border-gray-100">
          <h3 className="font-bold text-gray-900 text-sm mb-3">Tags</h3>
          {restaurantInfo?.tags?.length ? (
            <div className="flex flex-wrap gap-2">
              {restaurantInfo.tags.map((tag) => (
                <span key={tag} className="px-3 py-1 rounded-full bg-[#123524]/10 text-[#123524] text-xs font-semibold">{tag}</span>
              ))}
            </div>
          ) : (
            <p className="text-sm text-gray-500">No tags configured.</p>
          )}
        </div>

        <div className="bg-white rounded-2xl p-4 shadow-[0_2px_10px_rgba(0,0,0,0.02)] border border-gray-100">
          <h3 className="font-bold text-gray-900 text-sm mb-3">Reviews</h3>
          {restaurantInfo?.reviews?.length ? (
            <div className="space-y-3">
              {restaurantInfo.reviews.slice(0, 3).map((review) => (
                <div key={review.id} className="rounded-2xl bg-gray-50 p-3 border border-gray-100">
                  <div className="flex items-center justify-between gap-3">
                    <p className="font-semibold text-gray-900 text-sm">{review.userName}</p>
                    <p className="text-xs font-bold text-yellow-600">★ {review.rating}</p>
                  </div>
                  <p className="text-sm text-gray-600 mt-2">{review.comment || 'No written review.'}</p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-gray-500">No reviews yet.</p>
          )}
        </div>

        {/* Action Cards */}
        <div className="flex flex-col gap-3 flex-1 pb-10">
          <Link to={`/restaurant/${restaurantId}/tables`} className="group relative overflow-hidden bg-[#123524] p-5 rounded-2xl flex items-center shadow-[0_8px_20px_rgba(18,53,36,0.2)] hover:shadow-[0_12px_24px_rgba(18,53,36,0.3)] transition-all">
            <div className="absolute right-0 top-0 w-32 h-32 bg-white/5 rounded-full -mr-10 -mt-10 blur-xl"></div>
            <div className="flex-1 relative z-10">
              <h3 className="text-white font-bold text-lg mb-1">Book a Table</h3>
              <p className="text-white/70 text-sm">Choose from live floor plan</p>
            </div>
            <div className="bg-white/10 p-3 rounded-xl text-white backdrop-blur-sm relative z-10 group-hover:bg-white/20 transition-colors">
              <ChevronRight size={20} />
            </div>
          </Link>
          
          <Link to={`/queue/${restaurantId}`} className="group bg-white p-5 rounded-2xl flex items-center border border-gray-200 shadow-[0_2px_10px_rgba(0,0,0,0.02)] hover:border-[#123524]/30 hover:shadow-sm transition-all">
            <div className="flex-1">
              <h3 className="text-gray-900 font-bold text-lg mb-1">Join Waitlist</h3>
              <p className="text-gray-500 text-sm">Save your spot in line virtually</p>
            </div>
            <div className="bg-gray-50 p-3 rounded-xl text-gray-400 group-hover:bg-[#123524]/5 group-hover:text-[#123524] transition-colors">
              <ChevronRight size={20} />
            </div>
          </Link>
        </div>
      </div>
    </>
  );
};

export default RestaurantDetail;
