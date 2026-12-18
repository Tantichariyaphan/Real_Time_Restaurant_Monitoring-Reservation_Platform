import { Search, MapPin, Sparkles, TrendingUp, Clock, Heart, Loader, CalendarDays } from 'lucide-react';
import { Link } from 'react-router';
import { motion } from "framer-motion";
import { useAuth } from '../../contexts/AuthContext';
import { useEffect, useMemo, useState } from 'react';
import { API_CONFIG, type Restaurant } from '../../types';
import NotificationsMenu from '../../components/notifications/NotificationsMenu';

type LocationStatus = 'loading' | 'ready' | 'denied' | 'unsupported' | 'error';

interface Coordinates {
  lat: number;
  lng: number;
}

const NOMINATIM_REVERSE_URL = 'https://nominatim.openstreetmap.org/reverse';

function toRadians(value: number) {
  return (value * Math.PI) / 180;
}

function haversineDistanceKm(origin: Coordinates, destination: Coordinates) {
  const earthRadiusKm = 6371;
  const latDelta = toRadians(destination.lat - origin.lat);
  const lngDelta = toRadians(destination.lng - origin.lng);
  const a = Math.sin(latDelta / 2) ** 2
    + Math.cos(toRadians(origin.lat))
    * Math.cos(toRadians(destination.lat))
    * Math.sin(lngDelta / 2) ** 2;

  return earthRadiusKm * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatDistance(distance: number | null | undefined) {
  if (distance == null || Number.isNaN(distance)) {
    return null;
  }
  if (distance < 1) {
    return '< 1 km away';
  }
  return `${distance.toFixed(1)} km away`;
}

function isRestaurantOpen(restaurant: Restaurant) {
  if (!restaurant.isActive || !restaurant.openTime || !restaurant.closeTime) {
    return false;
  }

  const now = new Date();
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const [openHours, openMinutes] = restaurant.openTime.split(':').map(Number);
  const [closeHours, closeMinutes] = restaurant.closeTime.split(':').map(Number);
  const openTotal = openHours * 60 + openMinutes;
  const closeTotal = closeHours * 60 + closeMinutes;

  if (Number.isNaN(openTotal) || Number.isNaN(closeTotal)) {
    return restaurant.isActive;
  }

  if (closeTotal < openTotal) {
    return currentMinutes >= openTotal || currentMinutes <= closeTotal;
  }

  return currentMinutes >= openTotal && currentMinutes <= closeTotal;
}

const Home = () => {
  const { user, token } = useAuth();
  const initials = (user?.name ?? 'U')
    .split(' ')
    .map(w => w[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);

  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [loadingRestaurants, setLoadingRestaurants] = useState(true);
  const [search, setSearch] = useState('');
  const [userLocation, setUserLocation] = useState<Coordinates | null>(null);
  const [locationStatus, setLocationStatus] = useState<LocationStatus>('loading');
  const [locationLabel, setLocationLabel] = useState('Detecting your location...');

  useEffect(() => {
    let cancelled = false;

    if (!navigator.geolocation) {
      setLocationStatus('unsupported');
      setLocationLabel('Location unavailable');
      return () => {
        cancelled = true;
      };
    }

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        if (cancelled) {
          return;
        }

        const coords = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        };
        setUserLocation(coords);
        setLocationStatus('ready');
        setLocationLabel(`${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}`);

        try {
          const response = await fetch(
            `${NOMINATIM_REVERSE_URL}?format=jsonv2&lat=${coords.lat}&lon=${coords.lng}`,
            {
              headers: {
                'Accept-Language': 'en',
              },
            },
          );
          if (!response.ok) {
            return;
          }

          const data = await response.json() as {
            address?: {
              city?: string;
              town?: string;
              village?: string;
              county?: string;
              state?: string;
            };
          };
          if (cancelled) {
            return;
          }

          const city = data.address?.city || data.address?.town || data.address?.village || data.address?.county;
          const state = data.address?.state;
          if (city && state) {
            setLocationLabel(`${city}, ${state}`);
          } else if (city) {
            setLocationLabel(city);
          }
        } catch {
          // Keep coordinate fallback.
        }
      },
      (error) => {
        if (cancelled) {
          return;
        }

        if (error.code === error.PERMISSION_DENIED) {
          setLocationStatus('denied');
          setLocationLabel('Location permission denied');
          return;
        }

        setLocationStatus('error');
        setLocationLabel('Location unavailable');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 300000 },
    );

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const url = new URL(API_CONFIG.ENDPOINTS.RESTAURANTS_LIST, API_CONFIG.BASE_URL);
    if (userLocation) {
      url.searchParams.set('lat', String(userLocation.lat));
      url.searchParams.set('lng', String(userLocation.lng));
    }

    setLoadingRestaurants(true);
    fetch(url.toString(), {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error('Failed to load restaurants');
        }
        return response.json() as Promise<{ restaurants?: Restaurant[] }>;
      })
      .then((data) => {
        if (cancelled) {
          return;
        }
        setRestaurants(data.restaurants ?? []);
      })
      .catch(() => {
        if (!cancelled) {
          setRestaurants([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingRestaurants(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [token, userLocation]);

  const restaurantsWithDistance = useMemo(() => {
    return restaurants
      .map((restaurant) => {
        const backendDistance = restaurant.distance ?? null;
        const computedDistance = userLocation && restaurant.lat != null && restaurant.lng != null
          ? haversineDistanceKm(userLocation, { lat: restaurant.lat, lng: restaurant.lng })
          : null;
        return {
          ...restaurant,
          distance: backendDistance ?? computedDistance,
        };
      })
      .sort((left, right) => {
        const leftDistance = left.distance;
        const rightDistance = right.distance;
        if (leftDistance == null && rightDistance == null) {
          return left.name.localeCompare(right.name);
        }
        if (leftDistance == null) {
          return 1;
        }
        if (rightDistance == null) {
          return -1;
        }
        return leftDistance - rightDistance;
      });
  }, [restaurants, userLocation]);

  const filteredRestaurants = restaurantsWithDistance.filter((restaurant) => {
    const query = search.trim().toLowerCase();
    if (!query) return true;
    return [restaurant.name, restaurant.category, restaurant.address]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(query));
  });

  return (
    <>
      <div className="bg-[#123524] rounded-b-[2rem] shadow-[0_8px_30px_rgba(18,53,36,0.15)] relative overflow-hidden">
        {/* Decorative background elements */}
        <div className="absolute top-[-20%] right-[-10%] w-64 h-64 bg-white/5 rounded-full blur-3xl"></div>
        <div className="absolute bottom-[-10%] left-[-10%] w-48 h-48 bg-[#22c55e]/10 rounded-full blur-2xl"></div>
        
        <div className="relative z-10 max-w-7xl mx-auto px-5 py-6 pb-8 sm:px-8 lg:px-10 lg:py-10">
          <div className="flex justify-between items-center mb-6">
            <div>
              <p className="text-white/70 text-sm font-medium mb-0.5">Location</p>
              <div className="flex items-center gap-1.5 text-white font-bold">
                {locationStatus === 'loading' ? <Loader size={16} className="text-[#22c55e] animate-spin" /> : <MapPin size={16} className="text-[#22c55e]" />}
                <span>{locationLabel}</span>
              </div>
              {(locationStatus === 'denied' || locationStatus === 'unsupported' || locationStatus === 'error') && (
                <p className="text-white/60 text-xs mt-1">Showing all restaurants without distance sorting.</p>
              )}
            </div>
            <div className="flex items-center gap-2">
              <NotificationsMenu />
              <Link to="/profile" className="w-10 h-10 rounded-full bg-white/10 border border-white/20 flex items-center justify-center text-white font-bold text-sm backdrop-blur-sm hover:bg-white/20 transition-colors">
                {initials}
              </Link>
            </div>
          </div>
          <h1 className="text-white text-3xl sm:text-4xl font-extrabold tracking-tight mb-5 leading-tight">What are you<br/>craving today?</h1>
          <div className="relative group">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-[#123524] transition-colors" size={20} />
            <input
              type="text"
              placeholder="Search restaurants..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="w-full bg-white rounded-2xl py-3.5 pl-12 pr-4 text-sm font-medium focus:outline-none focus:ring-4 focus:ring-white/20 shadow-lg text-gray-900 placeholder:text-gray-400 transition-all"
            />
            <div className="absolute right-2 top-1/2 -translate-y-1/2 bg-gray-100 p-1.5 rounded-xl">
              <Sparkles size={16} className="text-[#123524]" />
            </div>
          </div>
        </div>
      </div>

      <div className="px-5 pt-7 pb-24 bg-[#fcfbf9] min-h-screen sm:px-8 lg:px-10 lg:pt-10">
        <div className="max-w-7xl mx-auto">
        <div className="flex justify-between items-end mb-5">
          <div>
            <h2 className="text-xl font-extrabold text-gray-900 tracking-tight">Restaurants</h2>
            <p className="text-gray-500 text-sm font-medium mt-1">Explore restaurants and find a table that fits your plans.</p>
          </div>
          <div className="flex items-center gap-2">
            <Link to="/bookings" className="text-[#123524] text-sm font-bold bg-[#123524]/5 px-3 py-1.5 rounded-lg hover:bg-[#123524]/10 transition-colors inline-flex items-center gap-1.5">
              <CalendarDays size={14} /> My Bookings
            </Link>
            <Link to="/favorites" className="text-[#123524] text-sm font-bold bg-[#123524]/5 px-3 py-1.5 rounded-lg hover:bg-[#123524]/10 transition-colors inline-flex items-center gap-1.5">
              <Heart size={14} /> Favorites
            </Link>
          </div>
        </div>

        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {loadingRestaurants ? (
            <div className="text-center py-12 text-gray-400 text-sm font-medium flex items-center justify-center gap-2">
              <Loader size={16} className="animate-spin" /> Loading restaurants...
            </div>
          ) : filteredRestaurants.length === 0 ? (
            <div className="text-center py-12 text-gray-400 text-sm font-medium">No restaurants available</div>
          ) : (
          filteredRestaurants.map((restaurant, i) => (
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.1, duration: 0.4, ease: "easeOut" }}
              key={restaurant.id}
            >
              <Link to={`/restaurant/${restaurant.id}`} className="block h-full bg-white rounded-3xl overflow-hidden shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 hover:shadow-[0_12px_28px_rgba(0,0,0,0.08)] hover:border-[#123524]/20 transition-all group relative">
                
                <div className="relative h-48 sm:h-52 overflow-hidden">
                  <div className="absolute inset-0 bg-gray-200 animate-pulse"></div>
                  {restaurant.image ? (
                    <img src={restaurant.image} alt={restaurant.name} className="relative z-10 w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                  ) : (
                    <div className="relative z-10 w-full h-full bg-gradient-to-br from-[#123524]/20 to-[#123524]/5 flex items-center justify-center">
                      <span className="text-4xl font-extrabold text-[#123524]/30">{restaurant.name[0]}</span>
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/0 z-10"></div>
                  
                  {/* Label */}
                  <div className="absolute top-4 left-4 z-20 bg-black/40 backdrop-blur-md px-3 py-1.5 rounded-full flex items-center gap-1.5 border border-white/20">
                    <TrendingUp size={14} className="text-white" />
                    <span className="text-[11px] font-bold text-white tracking-wide uppercase">{restaurant.category || 'Restaurant'}</span>
                  </div>
                  
                  {/* Restaurant active badge */}
                  <div className="absolute bottom-4 left-4 z-20">
                    <span className={`text-white text-[10px] font-bold px-2 py-1 rounded-full ${isRestaurantOpen(restaurant) ? 'bg-green-500/90' : 'bg-gray-900/80'}`}>
                      {isRestaurantOpen(restaurant) ? 'Open' : 'Closed'}
                    </span>
                  </div>
                  {restaurant.isFavorite && (
                    <div className="absolute bottom-4 right-4 z-20 bg-white/90 text-red-500 rounded-full p-2 shadow-sm">
                      <Heart size={14} fill="currentColor" />
                    </div>
                  )}
                </div>
                
                <div className="p-5 flex min-h-[168px] flex-col">
                  <div className="flex justify-between items-start mb-2">
                    <div>
                      <h3 className="font-extrabold text-gray-900 text-lg leading-tight group-hover:text-[#123524] transition-colors">{restaurant.name}</h3>
                      <p className="text-gray-500 text-xs font-medium mt-1">{restaurant.category || 'Restaurant'}{restaurant.address ? ` • ${restaurant.address}` : ''}</p>
                      <p className="text-[#123524] text-xs font-semibold mt-1">
                        {formatDistance(restaurant.distance) || 'Location not available'}
                      </p>
                    </div>
                    <div className="flex flex-col items-end">
                      <div className="flex items-center gap-1 bg-gray-50 px-2 py-1 rounded-lg border border-gray-100">
                        <span className="text-yellow-500 text-xs">★</span>
                        <span className="text-xs font-bold text-gray-700">{restaurant.rating?.toFixed(1) ?? '—'}</span>
                      </div>
                    </div>
                  </div>
                  
                  {/* Footer */}
                  <div className="mt-auto pt-3 border-t border-gray-100 flex items-center justify-between">
                    <div className="flex items-center gap-4">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-gray-700">
                        <Clock size={14} className="text-gray-400" />
                        {restaurant.openTime && restaurant.closeTime ? `${restaurant.openTime} - ${restaurant.closeTime}` : 'Hours unavailable'}
                      </div>
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-gray-700">
                        {restaurant.priceRange || ''}
                      </div>
                    </div>
                    
                    <div className="w-8 h-8 rounded-full bg-[#123524]/5 flex items-center justify-center group-hover:bg-[#123524] group-hover:text-white transition-colors text-[#123524]">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>
                    </div>
                  </div>
                </div>
              </Link>
            </motion.div>
          ))
          )}
        </div>
        </div>
      </div>
    </>
  );
};

export default Home;
