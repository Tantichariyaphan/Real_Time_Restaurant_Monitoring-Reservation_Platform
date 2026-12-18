import { useEffect, useState } from 'react';
import { Heart, Loader, MapPin, ArrowLeft } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { API_CONFIG, type Restaurant } from '../../types';
import { useAuth } from '../../contexts/AuthContext';

export default function Favorites() {
  const { token } = useAuth();
  const navigate = useNavigate();
  const [favorites, setFavorites] = useState<Restaurant[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }

    fetch(API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS.FAVORITES_MY, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('Failed to load favorites')))
      .then((data) => setFavorites(data.favorites ?? []))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Failed to load favorites'))
      .finally(() => setLoading(false));
  }, [token]);

  return (
    <div className="min-h-screen bg-[#fcfbf9]">
      <div className="bg-white border-b border-gray-100 flex items-center justify-between p-4 sticky top-0 z-50">
        <button onClick={() => navigate(-1)} className="p-2 -ml-2 text-gray-900 bg-gray-50 rounded-full hover:bg-gray-100">
          <ArrowLeft size={20} />
        </button>
        <h1 className="font-bold text-lg text-gray-900">Favorites</h1>
        <div className="w-8" />
      </div>

      <div className="p-5 pb-24">
        {loading ? (
          <div className="text-center py-12 text-gray-500"><Loader className="animate-spin mx-auto" /></div>
        ) : error ? (
          <div className="bg-red-50 border border-red-200 rounded-2xl p-4 text-sm text-red-700">{error}</div>
        ) : favorites.length === 0 ? (
          <div className="text-center py-16 text-gray-500">
            <Heart size={28} className="mx-auto mb-3 text-gray-300" />
            <p className="font-medium">No favorite restaurants yet.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {favorites.map((restaurant) => (
              <Link key={restaurant.id} to={`/restaurant/${restaurant.id}`} className="block bg-white rounded-3xl p-4 border border-gray-100 shadow-sm">
                <div className="flex gap-4 items-center">
                  <div className="w-20 h-20 rounded-2xl overflow-hidden bg-gray-100 flex-shrink-0">
                    {restaurant.image ? (
                      <img src={restaurant.image} alt={restaurant.name} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[#123524]/30 text-2xl font-extrabold">{restaurant.name[0]}</div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-3">
                      <h2 className="font-bold text-gray-900 truncate">{restaurant.name}</h2>
                      <span className="text-xs font-bold text-red-500 inline-flex items-center gap-1"><Heart size={12} fill="currentColor" /> Saved</span>
                    </div>
                    <p className="text-xs text-gray-500 mt-1">{restaurant.category || 'Restaurant'}</p>
                    <p className="text-sm text-gray-600 mt-2 line-clamp-2">{restaurant.description || restaurant.address || 'No description available.'}</p>
                    {restaurant.address && (
                      <p className="text-xs text-gray-400 mt-2 inline-flex items-center gap-1"><MapPin size={12} /> {restaurant.address}</p>
                    )}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}