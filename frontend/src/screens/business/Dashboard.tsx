import { useState, useEffect } from 'react';
import { Users, LayoutDashboard, Clock, ArrowRight, Activity, DollarSign, Loader, AlertCircle } from 'lucide-react';
import { Link, Navigate } from 'react-router';
import { useAuth } from '../../contexts/AuthContext';
import { API_CONFIG, type AnalyticsSnapshot } from '../../types';
import NotificationsMenu from '../../components/notifications/NotificationsMenu';

const BizDashboard = () => {
  const { user, token } = useAuth();
  const restaurantName = user?.restaurantName ?? user?.name ?? 'My Restaurant';
  const initials = restaurantName.split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2);

  const [tableCount, setTableCount] = useState<number | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    const load = async () => {
      try {
        setLoading(true);
        setError(null);
        const headers = { Authorization: `Bearer ${token}` };
        const [meResponse, analyticsResponse] = await Promise.all([
          fetch(API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS.BIZ_ME, { headers }),
          fetch(API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS.BIZ_ANALYTICS, { headers }),
        ]);
        if (!meResponse.ok) throw new Error('Failed to load restaurant summary');
        if (!analyticsResponse.ok) throw new Error('Failed to load analytics');
        const [meData, analyticsData] = await Promise.all([meResponse.json(), analyticsResponse.json()]);
        setTableCount(meData.stats?.tableCount ?? null);
        setAnalytics(analyticsData);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load dashboard');
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [user?.restaurantId, token]);

  // Guard: owner must complete onboarding first
  if (user && !user.restaurantId) {
    return <Navigate to="/biz/onboarding" replace />;
  }

  return (
    <>
      <div className="bg-[#123524] text-white p-6 sm:p-8 lg:px-10 pb-16 rounded-b-[2.5rem] relative overflow-hidden shadow-[0_8px_30px_rgba(18,53,36,0.15)]">
        {/* Soft gradient background elements */}
        <div className="absolute top-[-20%] right-[-10%] w-64 h-64 bg-white/5 rounded-full blur-3xl"></div>
        <div className="absolute bottom-[-10%] left-[-10%] w-48 h-48 bg-[#22c55e]/10 rounded-full blur-2xl"></div>

        <div className="relative z-10 flex justify-between items-center mb-8">
          <div>
            <p className="text-white/60 text-xs font-bold uppercase tracking-widest mb-1">Live Dashboard</p>
            <h1 className="text-xl font-extrabold tracking-tight">{restaurantName}</h1>
          </div>
          <div className="flex items-center gap-2">
            <NotificationsMenu />
            <Link to="/profile" className="w-10 h-10 rounded-full bg-white/20 border border-white/30 flex items-center justify-center text-sm font-extrabold text-white hover:bg-white/30 transition-colors backdrop-blur-sm">
              {initials}
            </Link>
          </div>
        </div>
        
        <div className="relative z-10 flex items-end justify-between">
          <div>
            <p className="text-white/70 text-sm font-medium mb-1.5 flex items-center gap-1.5"><Activity size={14} className="text-[#22c55e]" /> Current Occupancy</p>
            <h2 className="text-4xl font-extrabold flex items-end gap-3 tracking-tighter">
              {analytics ? `${Math.round(analytics.occupancyRate)}%` : '—'} <span className="text-[#22c55e] text-sm font-bold mb-2 flex items-center gap-0.5 bg-[#22c55e]/10 px-2 py-0.5 rounded-lg border border-[#22c55e]/20">Today</span>
            </h2>
          </div>
        </div>
      </div>

      <div className="px-5 sm:px-8 lg:px-10 -mt-10 relative z-20 pb-24 bg-[#fcfbf9] min-h-screen">
        <div className="max-w-7xl mx-auto">
        {loading && <div className="bg-white rounded-2xl p-4 mb-6 border border-gray-100 text-gray-500 flex items-center gap-2"><Loader size={16} className="animate-spin" /> Loading dashboard...</div>}
        {error && <div className="bg-red-50 rounded-2xl p-4 mb-6 border border-red-200 text-red-700 flex items-center gap-2"><AlertCircle size={16} /> {error}</div>}

        {/* Quick Actions Bar */}
        <div className="bg-white rounded-2xl p-2.5 shadow-[0_4px_20px_rgba(0,0,0,0.04)] border border-gray-100 flex gap-2 mb-6">
          <Link to="/biz/monitor" className="flex-1 bg-[#123524]/5 hover:bg-[#123524]/10 transition-colors rounded-xl py-2.5 flex flex-col items-center justify-center gap-1">
            <LayoutDashboard size={18} className="text-[#123524]" />
            <span className="text-[10px] font-bold text-[#123524] uppercase tracking-wider">Live monitor</span>
          </Link>
          <div className="w-px bg-gray-100 my-2"></div>
          <Link to="/biz/menu" className="flex-1 bg-yellow-50 hover:bg-yellow-100 transition-colors rounded-xl py-2.5 flex flex-col items-center justify-center gap-1 text-yellow-700">
            <DollarSign size={18} />
            <span className="text-[10px] font-bold uppercase tracking-wider">Menu</span>
          </Link>
          <div className="w-px bg-gray-100 my-2"></div>
          <Link to="/biz/bookings" className="flex-1 bg-blue-50 hover:bg-blue-100 transition-colors rounded-xl py-2.5 flex flex-col items-center justify-center gap-1 text-blue-700">
            <Users size={18} />
            <span className="text-[10px] font-bold uppercase tracking-wider">Bookings</span>
          </Link>
        </div>

        {/* Vital Stats Grid */}
        <div className="grid grid-cols-2 gap-4 mb-6">
          <div className="bg-white rounded-3xl p-5 shadow-[0_2px_12px_rgba(0,0,0,0.03)] border border-gray-100 relative overflow-hidden group">
            <div className="absolute top-0 right-0 p-4 opacity-5 group-hover:opacity-10 transition-opacity">
              <Users size={48} />
            </div>
            <div className="bg-[#123524]/5 w-10 h-10 rounded-2xl flex items-center justify-center text-[#123524] mb-4">
              <Users size={18} />
            </div>
            <p className="text-gray-400 text-[11px] font-bold uppercase tracking-widest mb-1">Tables</p>
            <div className="flex items-baseline gap-2">
              <p className="text-3xl font-extrabold text-gray-900 tracking-tight">{tableCount ?? '—'}</p>
              <span className="text-xs font-semibold text-gray-500 mb-1">Total</span>
            </div>
          </div>
          
          <div className="bg-white rounded-3xl p-5 shadow-[0_2px_12px_rgba(0,0,0,0.03)] border border-gray-100 relative overflow-hidden group">
            <div className="absolute top-0 right-0 p-4 opacity-5 group-hover:opacity-10 transition-opacity">
              <Clock size={48} />
            </div>
            <div className="bg-[#123524]/5 w-10 h-10 rounded-2xl flex items-center justify-center text-[#123524] mb-4">
              <Clock size={18} />
            </div>
            <p className="text-gray-400 text-[11px] font-bold uppercase tracking-widest mb-1">Bookings Today</p>
            <div className="flex items-baseline gap-2">
              <p className="text-3xl font-extrabold text-gray-900 tracking-tight">{analytics?.bookingsToday ?? '—'}</p>
              <span className="text-xs font-semibold text-gray-500 mb-1">Today</span>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-3xl p-6 shadow-[0_2px_12px_rgba(0,0,0,0.03)] border border-gray-100 mb-6">
          <div className="flex justify-between items-center mb-5">
            <h3 className="font-extrabold text-gray-900 text-lg">Daily Analytics</h3>
            <Link to="/biz/monitor" className="text-[#123524] hover:text-[#1a4d35] flex items-center gap-1 text-xs font-bold">
              Details <ArrowRight size={14} />
            </Link>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-2xl bg-[#123524]/5 p-4 border border-[#123524]/10">
              <p className="text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Revenue Today</p>
              <p className="text-2xl font-extrabold text-gray-900">{analytics ? `$${analytics.revenueToday.toFixed(2)}` : '—'}</p>
            </div>
            <div className="rounded-2xl bg-blue-50 p-4 border border-blue-100">
              <p className="text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Occupancy</p>
              <p className="text-2xl font-extrabold text-gray-900">{analytics ? `${Math.round(analytics.occupancyRate)}%` : '—'}</p>
            </div>
            <div className="rounded-2xl bg-emerald-50 p-4 border border-emerald-100">
              <p className="text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Snapshot Date</p>
              <p className="text-lg font-extrabold text-gray-900">{analytics?.date ?? '—'}</p>
            </div>
          </div>
        </div>
        </div>
      </div>
    </>
  );
};

export default BizDashboard;
