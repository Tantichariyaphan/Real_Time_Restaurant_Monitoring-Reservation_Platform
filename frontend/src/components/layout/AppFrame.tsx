import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import {
  BookOpenCheck,
  CalendarDays,
  Camera,
  ChevronRight,
  Heart,
  LayoutDashboard,
  Map,
  MonitorDot,
  Store,
  UserRound,
  UtensilsCrossed,
  UsersRound,
  Video,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';

type FrameProps = {
  children: ReactNode;
  mode: 'customer' | 'owner';
};

const customerItems = [
  { to: '/', label: 'Discover', icon: UtensilsCrossed, exact: true },
  { to: '/bookings', label: 'My bookings', icon: CalendarDays },
  { to: '/favorites', label: 'Favorites', icon: Heart },
  { to: '/profile', label: 'Profile', icon: UserRound },
];

const ownerItems = [
  { to: '/biz/dashboard', label: 'Overview', icon: LayoutDashboard, exact: true },
  { to: '/biz/bookings', label: 'Bookings', icon: BookOpenCheck },
  { to: '/biz/queue', label: 'Queue', icon: UsersRound },
  { to: '/biz/menu', label: 'Menu', icon: UtensilsCrossed },
  { to: '/biz/layout', label: 'Floor plan', icon: Map },
  { to: '/biz/camera', label: 'Camera setup', icon: Camera },
  { to: '/biz/cctv', label: 'Table mapping', icon: Video },
  { to: '/biz/monitor', label: 'Live monitor', icon: MonitorDot },
  { to: '/profile', label: 'Account', icon: UserRound },
];

export default function AppFrame({ children, mode }: FrameProps) {
  const { pathname } = useLocation();
  const { user } = useAuth();
  const items = mode === 'owner' ? ownerItems : customerItems;
  const identity = mode === 'owner'
    ? user?.restaurantName || user?.name || 'Restaurant workspace'
    : user?.name || 'Your account';
  const initials = identity.split(' ').map((word) => word[0]).join('').slice(0, 2).toUpperCase();

  const isCurrent = (to: string, exact?: boolean) => exact ? pathname === to || (to === '/biz/dashboard' && pathname === '/biz') : pathname === to || pathname.startsWith(`${to}/`);

  return (
    <div className={`safie-frame min-h-screen ${mode === 'owner' ? 'safie-frame-owner' : 'safie-frame-customer'}`}>
      <aside className="safie-sidebar hidden lg:flex" aria-label={`${mode === 'owner' ? 'Restaurant owner' : 'Customer'} navigation`}>
        <Link to={mode === 'owner' ? '/biz/dashboard' : '/'} className="safie-brand">
          <span className="safie-brand-mark">S</span>
          <span><strong>SAFIE</strong><small>AI</small></span>
        </Link>

        <div className="safie-sidebar-context">
          <span className="safie-context-icon">{mode === 'owner' ? <Store size={16} /> : <UtensilsCrossed size={16} />}</span>
          <span className="min-w-0"><small>{mode === 'owner' ? 'Restaurant workspace' : 'Dining account'}</small><strong className="truncate">{identity}</strong></span>
        </div>

        <nav className="safie-nav-list">
          {items.map(({ to, label, icon: Icon, exact }) => {
            const current = isCurrent(to, exact);
            return <Link key={to} to={to} aria-current={current ? 'page' : undefined} className={`safie-nav-link ${current ? 'is-active' : ''}`}><Icon size={18} /><span>{label}</span>{current && <ChevronRight size={15} className="ml-auto" />}</Link>;
          })}
        </nav>

        <Link to="/profile" className="safie-profile-shortcut">
          <span>{initials || 'S'}</span><div><small>Signed in as</small><strong>{identity}</strong></div>
        </Link>
      </aside>

      <main className="safie-page-content">{children}</main>

      <nav className="safie-mobile-nav lg:hidden" aria-label="Primary navigation">
        {items.slice(0, mode === 'owner' ? 5 : 4).map(({ to, label, icon: Icon, exact }) => {
          const current = isCurrent(to, exact);
          return <Link key={to} to={to} aria-current={current ? 'page' : undefined} className={current ? 'is-active' : ''}><Icon size={19} /><span>{label}</span></Link>;
        })}
      </nav>
    </div>
  );
}
