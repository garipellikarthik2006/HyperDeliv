import { NavLink, useLocation } from "react-router-dom";
import {
  Bike,
  ClipboardList,
  Compass,
  LayoutDashboard,
  Package,
  Printer,
  Settings,
  User,
  Users,
  Utensils,
  Wallet,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";

function getTabsForRole(role) {
  if (role === "food_vendor") {
    return [
      { to: "/vendor", label: "Queue", icon: ClipboardList, end: true },
      { to: "/vendor/menu", label: "Menu", icon: Utensils },
      { to: "/vendor/earnings", label: "Earnings", icon: Wallet },
      { to: "/account", label: "Profile", icon: User, end: true },
    ];
  }
  if (role === "print_vendor") {
    return [
      { to: "/vendor", label: "Queue", icon: ClipboardList, end: true },
      { to: "/vendor/rates", label: "Rates", icon: Printer },
      { to: "/vendor/earnings", label: "Earnings", icon: Wallet },
      { to: "/account", label: "Profile", icon: User, end: true },
    ];
  }
  if (role === "agent") {
    return [
      { to: "/agent", label: "Active", icon: Bike, end: true, matchPaths: ["/agent/route"] },
      { to: "/agent/available", label: "Pickups", icon: Package },
      { to: "/agent/earnings", label: "Earnings", icon: Wallet },
      { to: "/account", label: "Profile", icon: User, end: true },
    ];
  }
  if (role === "admin") {
    return [
      { to: "/admin", label: "Overview", icon: LayoutDashboard, end: true },
      { to: "/admin/users", label: "Users", icon: Users },
      { to: "/admin/orders", label: "Orders", icon: ClipboardList },
      { to: "/admin/settings", label: "Settings", icon: Settings },
    ];
  }
  return [
    { to: "/dashboard", label: "Home", icon: Compass, end: true },
    { to: "/food", label: "Food", icon: Utensils },
    { to: "/courier", label: "Parcel", icon: Package },
    { to: "/print", label: "Print", icon: Printer },
    { to: "/orders", label: "Orders", icon: ClipboardList, matchPaths: ["/orders", "/tracking"] },
  ];
}

export default function MobileBottomNav() {
  const { user } = useAuth();
  const location = useLocation();
  if (!user) return null;

  const tabs = getTabsForRole(user.role);

  return (
    <nav
      className="mobile-bottom-nav"
      style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
      aria-label="Quick mobile navigation"
    >
      {tabs.map((item) => {
        const Icon = item.icon;
        const extraActive =
          item.matchPaths?.some((prefix) => location.pathname.startsWith(prefix)) || false;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) => `mobile-tab ${isActive || extraActive ? "active" : ""}`}
          >
            <Icon size={19} />
            <span>{item.label}</span>
          </NavLink>
        );
      })}
    </nav>
  );
}
