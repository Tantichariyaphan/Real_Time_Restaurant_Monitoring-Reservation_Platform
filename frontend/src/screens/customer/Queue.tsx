import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router';
import { ArrowLeft, Clock, Users, AlertCircle } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import type { Restaurant } from '../../types';
import { API_CONFIG } from '../../types';

const QueueScreen = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const restaurantId = Number(id);
  const hasRestaurantId = Number.isFinite(restaurantId) && restaurantId > 0;
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!hasRestaurantId) {
      setLoading(false);
      setError('Restaurant not found');
      return;
    }

    fetch(API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS.RESTAURANTS_DETAIL(restaurantId))
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('Failed to load restaurant')))
      .then((data: Restaurant) => setRestaurant(data))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Failed to load restaurant'))
      .finally(() => setLoading(false));
  }, [restaurantId, hasRestaurantId]);

  return (
    <>
      <div className="bg-[#fcfbf9] border-b border-gray-100 flex items-center justify-between p-4 sticky top-0 z-50 shadow-sm">
        <button onClick={() => navigate(-1)} className="p-2 -ml-2 text-gray-900 bg-white rounded-full hover:bg-gray-50 border border-gray-100 shadow-[0_2px_8px_rgba(0,0,0,0.04)] transition-colors">
          <ArrowLeft size={18} />
        </button>
        <h1 className="font-bold text-lg text-gray-900 tracking-tight">Virtual Waitlist</h1>
        <div className="w-8"></div>
      </div>

      <div className="p-6 bg-[#fcfbf9] min-h-screen">
        <div className="flex flex-col items-center justify-center py-6 mb-2 text-center">
          <div className="relative mb-6 group">
            <div className="absolute inset-0 bg-[#123524]/5 rounded-[2rem] scale-110 -z-10"></div>
            <div className="w-24 h-24 rounded-[2rem] bg-white border border-gray-100 flex items-center justify-center shadow-[0_8px_24px_rgba(0,0,0,0.06)] relative z-10 overflow-hidden">
              <Users size={36} className="text-[#123524]/40" />
            </div>
          </div>
          <h2 className="text-2xl font-extrabold text-gray-900 mb-2 tracking-tight">{restaurant?.name ?? 'Restaurant'}</h2>
          {restaurant?.category && (
            <p className="text-sm text-gray-500 mb-2">{restaurant.category}</p>
          )}
          <div className="flex items-center gap-3">
            <span className="bg-gray-100 text-gray-700 text-xs font-bold px-2.5 py-1 rounded-md flex items-center gap-1.5 border border-gray-200">
              <Clock size={12} className="text-gray-500" /> {restaurant?.openTime && restaurant?.closeTime ? `${restaurant.openTime} - ${restaurant.closeTime}` : 'Hours unavailable'}
            </span>
          </div>
        </div>

        <div className="bg-white rounded-3xl p-6 border border-gray-100 shadow-[0_4px_24px_rgba(0,0,0,0.02)] mb-8">
          {loading ? (
            <div className="text-center py-8 text-gray-500">Loading restaurant details...</div>
          ) : error ? (
            <div className="flex items-start gap-3 text-red-700 bg-red-50 border border-red-200 rounded-2xl p-4">
              <AlertCircle size={18} className="mt-0.5 shrink-0" />
              <p className="text-sm font-medium">{error}</p>
            </div>
          ) : (
            <>
              <div className="flex items-start gap-3 mb-5">
                <div className="bg-[#123524]/10 p-3 rounded-2xl text-[#123524]">
                  <Users size={22} />
                </div>
                <div>
                  <h3 className="font-bold text-gray-900 text-lg">Online waitlist unavailable</h3>
                  <p className="text-sm text-gray-500 mt-1">
                    This restaurant does not expose a live waitlist API yet. Book a table from the live floor plan instead.
                  </p>
                </div>
              </div>

              {restaurant?.address && (
                <p className="text-sm text-gray-600 mb-4">{restaurant.address}</p>
              )}

              <Button fullWidth onClick={() => navigate(`/restaurant/${restaurantId}/tables`)} className="bg-[#123524] hover:bg-[#1a4d35] h-14 font-bold text-base">
                View Available Tables
              </Button>
            </>
          )}
        </div>
      </div>
    </>
  );
};

export default QueueScreen;
