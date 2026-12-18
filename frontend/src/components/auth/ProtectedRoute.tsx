/**
 * ProtectedRoute — redirect to login if not authenticated or wrong role.
 *
 * Usage:
 *   <ProtectedRoute>                    // any logged-in user
 *   <ProtectedRoute role="customer">    // must be customer
 *   <ProtectedRoute role="owner">       // must be owner → redirect /biz/login
 */
import { Navigate, useLocation } from 'react-router';
import type { ReactNode } from 'react';
import type { UserRole } from '../../types';
import { useAuth } from '../../contexts/AuthContext';
import AppFrame from '../layout/AppFrame';

interface Props {
  children: ReactNode;
  role?: UserRole;
}

export default function ProtectedRoute({ children, role }: Props) {
  const { user, loading } = useAuth();
  const location = useLocation();

  // While checking localStorage / /me endpoint, show nothing
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white">
        <div className="w-8 h-8 border-4 border-gray-900 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  // Not logged in at all
  if (!user) {
    const loginPath = role === 'owner' ? '/biz/login' : '/login';
    return <Navigate to={loginPath} state={{ from: location }} replace />;
  }

  // Logged in but wrong role
  if (role && user.role !== role) {
    return <Navigate to={user.role === 'owner' ? '/biz/dashboard' : '/'} replace />;
  }

  return <AppFrame mode={user.role === 'owner' ? 'owner' : 'customer'}>{children}</AppFrame>;
}
