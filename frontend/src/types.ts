/**
 * Shared Types and Constants for Customer & Business Sides
 * Connected to SQLite/MySQL database backend via Django REST
 */

// ============================================================================
// AUTH TYPES
// ============================================================================

export type UserRole = 'customer' | 'owner';

export interface AuthUser {
  id: number;
  email: string;
  role: UserRole;
  name: string;
  avatar?: string | null;
  phone?: string;
  restaurantId?: number;
  restaurantName?: string;
}

export interface UserProfileRecord {
  id: number;
  email: string;
  role: UserRole;
  name: string;
  phone?: string;
  avatar?: string | null;
  restaurantId?: number;
  restaurantName?: string;
}

// ============================================================================
// TABLE & LAYOUT TYPES
// ============================================================================

export type TableStatus = 'available' | 'occupied' | 'reserved';

export interface Table {
  id: number;
  name: string;
  seats: number;
  x: number;
  y: number;
  width: number;
  height: number;
  status?: TableStatus;
}

export interface Layout {
  restaurantId: number;
  tables: Table[];
}

// ============================================================================
// BOOKING TYPES
// ============================================================================

export interface Booking {
  id: number;
  restaurantId: number;
  restaurantName?: string;
  tableId: number;
  tableName?: string;
  customer: string;
  customerPhone?: string;
  note?: string;
  startTime: string;
  endTime: string;
  status: 'upcoming' | 'arrived' | 'completed' | 'cancelled' | 'pending' | 'confirmed';
  guestCount?: number;
  createdAt: string;
}

export interface AvailableSlot {
  start: string;
  end: string;
  available: boolean;
}

export interface TableAvailability {
  tableId: number;
  tableName: string;
  seats: number;
  availableSlots: AvailableSlot[];
}

export interface AvailabilityResponse {
  restaurantId: number;
  date: string;
  duration: number;
  tables: TableAvailability[];
}

export interface OpeningHour {
  dayOfWeek: number;
  dayLabel: string;
  openTime: string | null;
  closeTime: string | null;
  isClosed: boolean;
}

export interface Payment {
  id: number;
  bookingId: number;
  restaurantId: number;
  amount: number;
  currency: string;
  paymentMethod: string;
  status: 'pending' | 'paid' | 'failed' | 'cancelled';
  paidAt: string | null;
  createdAt: string;
}

export interface AnalyticsSnapshot {
  restaurantId: number;
  date: string;
  bookingsToday: number;
  revenueToday: number;
  occupancyRate: number;
}

export interface NotificationItem {
  id: number;
  type: 'booking_created' | 'booking_cancelled' | 'payment_created' | 'payment_confirmed';
  title: string;
  message: string;
  isRead: boolean;
  bookingId: number | null;
  restaurantId: number | null;
  createdAt: string;
  readAt: string | null;
}

// ============================================================================
// DETECTION & OCCUPANCY TYPES
// ============================================================================

export interface DetectionZone {
  tableId: number;
  tableName?: string;
  isOccupied: boolean;
  updatedAt?: string;
}

export interface MergedTableData extends Table {
  statusComputed: TableStatus;
  isCurrentlyOccupied: boolean;
  isOccupied?: boolean;
  activeBooking?: Booking;
  booking?: Booking;
}

// ============================================================================
// RESTAURANT TYPES
// ============================================================================

export interface Review {
  id: number;
  userId: number;
  userName: string;
  rating: number;
  comment: string;
  createdAt: string;
}

export interface Addon {
  id: number;
  name: string;
  price: number;
}

export interface Package {
  id: number;
  restaurantId: number;
  name: string;
  description: string;
  price: number;
  duration: number;
  isActive: boolean;
  addons: Addon[];
}

export interface Restaurant {
  id: number;
  name: string;
  description?: string;
  address?: string;
  lat?: number;
  lng?: number;
  phone?: string;
  email?: string;
  openTime?: string;
  closeTime?: string;
  category?: string;
  priceRange?: string;
  coverImage?: string | null;
  logo?: string | null;
  image?: string | null;
  distance?: number | null;
  isActive: boolean;
  locationComplete?: boolean;
  location_complete?: boolean;
  rating: number;
  createdAt?: string;
  openingHours?: OpeningHour[];
  isFavorite?: boolean;
  images?: string[];
  tags?: string[];
  reviews?: Review[];
  packages?: Package[];
  tables?: Table[];
}

export interface OwnerRestaurantRecord {
  id: number;
  name: string;
  description: string;
  address: string;
  lat: number | null;
  lng: number | null;
  phone: string;
  email: string;
  category: string;
  price_range: string;
  open_time: string | null;
  close_time: string | null;
  image: string | null;
  cover_image: string | null;
  logo: string | null;
  images: string[];
  location_complete: boolean;
  validation?: {
    addressRequired: boolean;
    coordinatesRequired: boolean;
    locationComplete: boolean;
  };
}

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';
export type LoadStatus = 'loading' | 'ready' | 'error';

export type LayoutTable = Table;
export type DetectionTable = DetectionZone;

// ============================================================================
// MENU TYPES
// ============================================================================

export interface MenuItem {
  id: number;
  restaurantId: number;
  name: string;
  description: string;
  price: number;
  image: string;
  isAvailable: boolean;
  createdAt: string;
}

// ============================================================================
// API CONFIGURATION
// ============================================================================

export const API_CONFIG = {
  BASE_URL: 'http://127.0.0.1:8000',
  MEDIA_URLS: {
    CCTV: (restaurantId: number) => `http://127.0.0.1:8000/media/cctv/${restaurantId}.jpeg`,
  },
  ENDPOINTS: {
    // Auth
    AUTH_REGISTER: '/api/auth/register/',
    AUTH_LOGIN: '/api/auth/login/',
    AUTH_ME: '/api/auth/me/',
    AUTH_LOGOUT: '/api/auth/logout/',
    AUTH_PROFILE: '/api/auth/profile/',
    USERS_ME: '/api/users/me/',
    USERS_UPDATE: '/api/users/update/',
    // Customer bookings
    BOOKINGS_MY: '/api/bookings/my/',
    BOOKINGS_MINE: '/api/bookings/mine/',   // kept for compat
    BOOKINGS_GET: (restaurantId: number) => `/api/bookings/${restaurantId}/`,
    BOOKINGS_CREATE: '/api/bookings/create/',
    BOOKINGS_CANCEL: (bookingId: number) => `/api/bookings/${bookingId}/cancel/`,
    BOOKINGS_MARK_ARRIVED: (bookingId: number) => `/api/bookings/${bookingId}/mark-arrived/`,
    BOOKINGS_MARK_COMPLETED: (bookingId: number) => `/api/bookings/${bookingId}/mark-completed/`,
    BOOKINGS_APPROVE: (bookingId: number) => `/api/bookings/${bookingId}/approve/`,
    BOOKINGS_REJECT: (bookingId: number) => `/api/bookings/${bookingId}/reject/`,
    TABLES_AVAILABILITY: (restaurantId: number) => `/api/tables/${restaurantId}/availability/`,
    PAYMENTS_CREATE: '/api/payments/create/',
    PAYMENTS_CONFIRM: (paymentId: number) => `/api/payments/${paymentId}/confirm/`,
    // Layout (public read)
    LAYOUT_GET: (restaurantId: number) => `/api/layout/${restaurantId}/`,
    LAYOUT_SAVE: '/api/layout/save/',
    // Detection
    DETECTION_GET: (restaurantId: number) => `/api/detection/${restaurantId}/`,
    DETECTION_SAVE: '/api/detection/save/',
    DETECTION_OCCUPANCY: (restaurantId: number) => `/api/detection/${restaurantId}/occupancy/`,
    // Monitor (real-time table status with AI occupancy)
    MONITOR: (restaurantId: number) => `/api/monitor/${restaurantId}/`,
    // Business owner (JWT + owner role)
    BIZ_ME: '/api/biz/me/',
    BIZ_BOOKINGS: '/api/biz/bookings/',
    BIZ_ANALYTICS: '/api/biz/analytics/',
    BIZ_LAYOUT: '/api/biz/layout/',
    BIZ_LAYOUT_SAVE: '/api/biz/layout/save/',
    BIZ_CAMERA: '/api/biz/camera/',
    BIZ_CAMERA_SAVE: '/api/biz/camera/save/',
    BIZ_DETECT_TABLES: '/api/biz/detect-tables/',
    BIZ_ZONE_DELETE: '/api/biz/zone/delete/',
    BIZ_AUTOFILL_ZONES: '/api/biz/autofill-zones/',
    BIZ_MENU_CREATE: '/api/biz/menu/create/',
    BIZ_MENU_UPDATE: (id: number) => `/api/biz/menu/update/${id}/`,
    BIZ_MENU_DELETE: (id: number) => `/api/biz/menu/${id}/`,
    // Image upload
    UPLOAD_IMAGE: '/api/upload/image/',
    // Public menu
    MENU_GET: (restaurantId: number) => `/api/menu/${restaurantId}/`,
    // Restaurants (public)
    RESTAURANTS_LIST: '/api/restaurants/',
    RESTAURANTS_CREATE: '/api/restaurants/create/',
    RESTAURANTS_ME: '/api/restaurants/me/',
    RESTAURANTS_UPDATE: '/api/restaurants/update/',
    RESTAURANTS_UPLOAD_IMAGE: '/api/restaurants/upload-image/',
    RESTAURANTS_HOURS: (id: number) => `/api/restaurants/${id}/hours/`,
    RESTAURANTS_FAVORITE: (id: number) => `/api/restaurants/${id}/favorite/`,
    RESTAURANTS_DETAIL: (id: number) => `/api/restaurants/${id}/`,
    FAVORITES_MY: '/api/users/me/favorites/',
    NOTIFICATIONS: '/api/notifications/',
    NOTIFICATIONS_READ: '/api/notifications/read/',
  },
} as const;

export const UI_CONFIG = {
  TABLE: {
    DEFAULT_WIDTH: 72,
    DEFAULT_HEIGHT: 72,
    MIN_SEATS: 1,
    MAX_SEATS: 20,
  },
  CANVAS: {
    MIN_HEIGHT: 560,
  },
} as const;
