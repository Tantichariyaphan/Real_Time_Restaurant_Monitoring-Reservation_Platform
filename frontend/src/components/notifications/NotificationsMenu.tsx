import { useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck, Loader } from 'lucide-react';
import { API_CONFIG, type NotificationItem } from '../../types';
import { useAuth } from '../../contexts/AuthContext';

function formatRelativeTime(value: string): string {
  const date = new Date(value);
  const deltaMs = Date.now() - date.getTime();
  const minutes = Math.max(1, Math.round(deltaMs / 60000));
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

export default function NotificationsMenu() {
  const { token } = useAuth();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const panelRef = useRef<HTMLDivElement>(null);

  const fetchNotifications = async () => {
    if (!token) return;
    try {
      setLoading(true);
      setError(null);
      const res = await fetch(API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS.NOTIFICATIONS, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Failed to load notifications');
      const data = await res.json();
      setItems(data.notifications ?? []);
      setUnreadCount(data.unreadCount ?? 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load notifications');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchNotifications();
  }, [token]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  const markAllAsRead = async () => {
    if (!token || unreadCount === 0) return;
    try {
      const res = await fetch(API_CONFIG.BASE_URL + API_CONFIG.ENDPOINTS.NOTIFICATIONS_READ, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error('Failed to mark notifications as read');
      setItems((prev) => prev.map((item) => ({ ...item, isRead: true })));
      setUnreadCount(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update notifications');
    }
  };

  return (
    <div className="relative" ref={panelRef}>
      <button
        onClick={() => {
          const nextOpen = !open;
          setOpen(nextOpen);
          if (!open) void fetchNotifications();
        }}
        className="relative w-10 h-10 rounded-full bg-white/10 border border-white/20 flex items-center justify-center text-white backdrop-blur-sm hover:bg-white/20 transition-colors"
        aria-label="Notifications"
      >
        <Bell size={18} />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-[#ef4444] text-white text-[10px] font-bold flex items-center justify-center border border-[#123524]">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-3 w-80 rounded-3xl bg-white border border-gray-100 shadow-[0_12px_36px_rgba(0,0,0,0.14)] overflow-hidden z-[70]">
          <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
            <div>
              <p className="text-sm font-bold text-gray-900">Notifications</p>
              <p className="text-[11px] text-gray-500">{unreadCount} unread</p>
            </div>
            <button
              onClick={() => void markAllAsRead()}
              className="text-xs font-bold text-[#123524] disabled:text-gray-300"
              disabled={unreadCount === 0}
            >
              <span className="inline-flex items-center gap-1"><CheckCheck size={12} /> Mark all read</span>
            </button>
          </div>

          <div className="max-h-96 overflow-y-auto">
            {loading ? (
              <div className="p-6 text-center text-gray-500"><Loader size={16} className="animate-spin mx-auto mb-2" />Loading...</div>
            ) : error ? (
              <div className="p-4 text-sm text-red-700 bg-red-50 m-4 rounded-2xl border border-red-200">{error}</div>
            ) : items.length === 0 ? (
              <div className="p-6 text-center text-sm text-gray-500">No notifications yet.</div>
            ) : (
              <div className="divide-y divide-gray-100">
                {items.map((item) => (
                  <div key={item.id} className={`px-4 py-3 ${item.isRead ? 'bg-white' : 'bg-[#123524]/[0.03]'}`}>
                    <div className="flex items-start gap-3">
                      <span className={`mt-1 w-2.5 h-2.5 rounded-full ${item.isRead ? 'bg-gray-200' : 'bg-[#22c55e]'}`} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-3">
                          <p className="text-sm font-bold text-gray-900 truncate">{item.title}</p>
                          <span className="text-[10px] font-medium text-gray-400 whitespace-nowrap">{formatRelativeTime(item.createdAt)}</span>
                        </div>
                        <p className="text-xs text-gray-600 mt-1 leading-relaxed">{item.message}</p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}