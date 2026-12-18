import { createBrowserRouter } from "react-router-dom";

// Auth screens
import CustomerLogin from "./screens/auth/CustomerLogin";
import CustomerRegister from "./screens/auth/CustomerRegister";
import OwnerLogin from "./screens/auth/OwnerLogin";

// Auth guard
import ProtectedRoute from "./components/auth/ProtectedRoute";

// Shared screens
import Profile from "./screens/Profile";

// Customer screens
import Home from "./screens/customer/Home";
import Favorites from "./screens/customer/Favorites";
import RestaurantDetail from "./screens/customer/RestaurantDetail";
import TableSelection from "./screens/customer/TableSelection";
import BookingConfirmation from "./screens/customer/BookingConfirmation";
import QueueScreen from "./screens/customer/Queue";
import MyBookings from "./screens/customer/MyBookings";

// Business screens
import BizDashboard from "./screens/business/Dashboard";
import BizOnboarding from "./screens/business/Onboarding";
import BizLayoutSetup from "./screens/business/LayoutSetup";
import BizCameraSetup from "./screens/business/CameraSetup";
import BizLiveMonitor from "./screens/business/LiveMonitor";
import BizBookings from "./screens/business/Bookings";
import BizQueue from "./screens/business/Queue";
import CCTVTableMapping from "./screens/business/CCTVTableMapping";
import BizMenu from "./screens/business/Menu";

export const router = createBrowserRouter([
  // ── Public auth routes ────────────────────────────────────────────────────
  { path: "/login", element: <CustomerLogin /> },
  { path: "/register", element: <CustomerRegister /> },
  { path: "/biz/login", element: <OwnerLogin /> },

  // ── Shared protected routes (any authenticated user) ─────────────────────
  {
    path: "/profile",
    element: <ProtectedRoute><Profile /></ProtectedRoute>,
  },

  // ── Customer routes (require login as customer) ───────────────────────────
  {
    path: "/",
    element: <ProtectedRoute role="customer"><Home /></ProtectedRoute>,
  },
  {
    path: "/restaurant/:id",
    element: <ProtectedRoute role="customer"><RestaurantDetail /></ProtectedRoute>,
  },
  {
    path: "/restaurant/:id/tables",
    element: <ProtectedRoute role="customer"><TableSelection /></ProtectedRoute>,
  },
  {
    path: "/booking/:id",
    element: <ProtectedRoute role="customer"><BookingConfirmation /></ProtectedRoute>,
  },
  {
    path: "/queue/:id",
    element: <ProtectedRoute role="customer"><QueueScreen /></ProtectedRoute>,
  },
  {
    path: "/bookings",
    element: <ProtectedRoute role="customer"><MyBookings /></ProtectedRoute>,
  },
  {
    path: "/favorites",
    element: <ProtectedRoute role="customer"><Favorites /></ProtectedRoute>,
  },

  // ── Business owner routes (require login as owner) ────────────────────────
  {
    path: "/biz",
    element: <ProtectedRoute role="owner"><BizDashboard /></ProtectedRoute>,
  },
  {
    path: "/biz/dashboard",
    element: <ProtectedRoute role="owner"><BizDashboard /></ProtectedRoute>,
  },
  {
    path: "/biz/onboarding",
    element: <ProtectedRoute role="owner"><BizOnboarding /></ProtectedRoute>,
  },
  {
    path: "/biz/layout",
    element: <ProtectedRoute role="owner"><BizLayoutSetup /></ProtectedRoute>,
  },
  {
    path: "/biz/layout/:id",
    element: <ProtectedRoute role="owner"><BizLayoutSetup /></ProtectedRoute>,
  },
  {
    path: "/biz/camera",
    element: <ProtectedRoute role="owner"><BizCameraSetup /></ProtectedRoute>,
  },
  {
    path: "/biz/camera/:id",
    element: <ProtectedRoute role="owner"><BizCameraSetup /></ProtectedRoute>,
  },
  {
    path: "/biz/monitor",
    element: <ProtectedRoute role="owner"><BizLiveMonitor /></ProtectedRoute>,
  },
  {
    path: "/biz/bookings",
    element: <ProtectedRoute role="owner"><BizBookings /></ProtectedRoute>,
  },
  {
    path: "/biz/queue",
    element: <ProtectedRoute role="owner"><BizQueue /></ProtectedRoute>,
  },
  {
    path: "/biz/cctv",
    element: <ProtectedRoute role="owner"><CCTVTableMapping /></ProtectedRoute>,
  },
  {
    path: "/biz/cctv/:id",
    element: <ProtectedRoute role="owner"><CCTVTableMapping /></ProtectedRoute>,
  },
  {
    path: "/biz/menu",
    element: <ProtectedRoute role="owner"><BizMenu /></ProtectedRoute>,
  },
]);

