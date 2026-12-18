import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { Mail, Lock, Store, Loader, Eye, EyeOff, ChevronLeft } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';

type Mode = 'login' | 'register';

export default function OwnerLogin() {
  const { login, register, user } = useAuth();
  const navigate = useNavigate();

  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (user) {
    // Owner with no restaurant → onboarding; otherwise dashboard
    const dest = user.role === 'owner'
      ? (user.restaurantId ? '/biz/dashboard' : '/biz/onboarding')
      : '/';
    navigate(dest, { replace: true });
    return null;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await login({ email: email.trim().toLowerCase(), password });
        // Use backend-computed redirect (DB check)
        if (res.redirect === '/biz/dashboard') {
          navigate('/biz/dashboard', { replace: true });
        } else {
          navigate('/biz/onboarding', { replace: true });
        }
      } else {
        await register({
          email: email.trim().toLowerCase(),
          password,
          role: 'owner',
        });
        // New owner → must complete onboarding to create restaurant
        navigate('/biz/onboarding', { replace: true });
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#123524] flex flex-col items-center justify-center px-4 py-8">
      <div className="w-full max-w-sm">
        <Link to="/" className="flex items-center gap-1 text-gray-400 hover:text-white text-sm mb-6 transition-colors">
          <ChevronLeft size={16} />
          Back to customer app
        </Link>

        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-14 h-14 bg-white/10 rounded-2xl mb-4">
            <Store size={24} className="text-white" />
          </div>
          <h1 className="text-2xl font-bold text-white">Restaurant Owner</h1>
          <p className="text-gray-400 text-sm mt-1">
            {mode === 'login' ? 'Sign in to manage your restaurant' : 'Register your restaurant'}
          </p>
        </div>

        {/* Mode toggle */}
        <div className="flex bg-white/10 rounded-xl p-1 mb-6">
          {(['login', 'register'] as Mode[]).map(m => (
            <button
              key={m}
              type="button"
              onClick={() => { setMode(m); setError(null); }}
              className={`flex-1 py-2 rounded-lg text-sm font-medium transition-colors capitalize ${
                mode === m ? 'bg-white text-gray-900' : 'text-gray-400 hover:text-white'
              }`}
            >
              {m === 'login' ? 'Sign In' : 'Register'}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="bg-white/10 border border-white/15 backdrop-blur-xl rounded-3xl p-6 sm:p-7 shadow-[0_18px_44px_rgba(0,0,0,.16)] space-y-4">
          {error && (
            <div className="bg-red-500/20 border border-red-500/30 text-red-300 rounded-xl px-4 py-3 text-sm">
              {error}
            </div>
          )}

          {mode === 'register' && (
            <div>
              <p className="text-xs text-gray-400 bg-white/5 border border-white/10 rounded-xl px-4 py-3">
                You'll set up your restaurant name, images and details on the next step.
              </p>
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-gray-300 mb-1">Email</label>
            <div className="relative">
              <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="owner@restaurant.com"
                required
                autoComplete="email"
                className="w-full pl-9 pr-4 py-2.5 bg-white/10 border border-white/20 rounded-xl text-sm text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-white/30"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-300 mb-1">Password</label>
            <div className="relative">
              <Lock size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="••••••••"
                required
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                className="w-full pl-9 pr-10 py-2.5 bg-white/10 border border-white/20 rounded-xl text-sm text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-white/30"
              />
              <button
                type="button"
                onClick={() => setShowPassword(v => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-white text-gray-900 font-semibold py-2.5 rounded-xl text-sm hover:bg-gray-100 disabled:opacity-50 transition-colors flex items-center justify-center gap-2"
          >
            {loading ? <Loader size={16} className="animate-spin" /> : mode === 'login' ? 'Sign In' : 'Register Restaurant'}
          </button>
        </form>

        <p className="text-center text-xs text-gray-500 mt-4">
          Customer?{' '}
          <Link to="/login" className="text-gray-400 hover:text-white hover:underline">
            Customer Login
          </Link>
        </p>
      </div>
    </div>
  );
}
