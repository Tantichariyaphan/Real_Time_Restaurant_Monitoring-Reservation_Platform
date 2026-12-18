import React from "react";
import { Link, useLocation } from "react-router";
import { Home, CalendarDays, User, LayoutDashboard, LayoutGrid, ListOrdered } from "lucide-react";

export const MobileFrame = ({ children, isBiz = false }: { children: React.ReactNode, isBiz?: boolean }) => {
  return (
    <div className="flex justify-center bg-gray-100 min-h-screen py-4 sm:py-10">
      <div className="w-[375px] h-[812px] bg-white sm:rounded-[3rem] shadow-2xl overflow-hidden flex flex-col relative sm:border-[8px] border-gray-900">
        <div className="flex-1 overflow-y-auto overflow-x-hidden no-scrollbar pb-20 relative">
          {children}
        </div>
        {isBiz ? <BizBottomNav /> : <BottomNav />}
      </div>
    </div>
  );
};

const BottomNav = () => {
  const location = useLocation();
  const tabs = [
    { path: "/", icon: Home, label: "Home" },
    { path: "/bookings", icon: CalendarDays, label: "Bookings" },
    { path: "/profile", icon: User, label: "Profile" },
  ];

  return (
    <div className="absolute bottom-0 w-full bg-white border-t border-gray-200 flex justify-around pb-6 pt-3 px-4 z-50 rounded-b-[2.5rem]">
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const isActive = location.pathname === tab.path || (tab.path !== "/" && location.pathname.startsWith(tab.path));
        return (
          <Link to={tab.path} key={tab.label} className={`flex flex-col items-center gap-1 ${isActive ? "text-green-500" : "text-gray-400"}`}>
            <Icon size={24} />
            <span className="text-[10px] font-medium">{tab.label}</span>
          </Link>
        );
      })}
    </div>
  );
};

const BizBottomNav = () => {
  const location = useLocation();
  const tabs = [
    { path: "/biz", icon: LayoutDashboard, label: "Dashboard" },
    { path: "/biz/monitor", icon: LayoutGrid, label: "Monitor" },
    { path: "/biz/bookings", icon: CalendarDays, label: "Bookings" },
    { path: "/biz/queue", icon: ListOrdered, label: "Queue" },
  ];

  return (
    <div className="absolute bottom-0 w-full bg-white border-t border-gray-200 flex justify-around pb-6 pt-3 px-2 z-50 rounded-b-[2.5rem]">
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const isActive = location.pathname === tab.path || (tab.path !== "/biz" && location.pathname.startsWith(tab.path));
        return (
          <Link to={tab.path} key={tab.label} className={`flex flex-col items-center gap-1 ${isActive ? "text-green-500" : "text-gray-400"}`}>
            <Icon size={20} />
            <span className="text-[10px] font-medium">{tab.label}</span>
          </Link>
        );
      })}
    </div>
  );
};
