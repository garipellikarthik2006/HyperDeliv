import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext.jsx";
import { OrderDraftProvider } from "./context/OrderDraftContext.jsx";
import { ToastProvider } from "./context/ToastContext.jsx";
import { FavoritesProvider } from "./context/FavoritesContext.jsx";
import { CompareProvider } from "./context/CompareContext.jsx";
import MarketplaceHeader from "./components/MarketplaceHeader.jsx";
import MobileBottomNav from "./components/MobileBottomNav.jsx";
import Footer from "./components/Footer.jsx";
import SupportChatbot from "./components/SupportChatbot.jsx";
import { getHomeRouteForRole } from "./lib/format.js";

import HomePage from "./pages/HomePage.jsx";
import LoginPage from "./pages/LoginPage.jsx";
import RegisterPage from "./pages/RegisterPage.jsx";
import ForgotPasswordPage from "./pages/ForgotPasswordPage.jsx";
import LegalPage from "./pages/LegalPage.jsx";
import DashboardPage from "./pages/DashboardPage.jsx";
import SearchPage from "./pages/SearchPage.jsx";
import FoodKitchensPage from "./pages/FoodKitchensPage.jsx";
import FoodMenuPage from "./pages/FoodMenuPage.jsx";
import DishDetailPage from "./pages/DishDetailPage.jsx";
import FavoritesPage from "./pages/FavoritesPage.jsx";
import RewardsPage from "./pages/RewardsPage.jsx";
import SubscriptionsPage from "./pages/SubscriptionsPage.jsx";
import WalletBillingPage from "./pages/WalletBillingPage.jsx";
import SupportPage from "./pages/SupportPage.jsx";
import FoodCartPage from "./pages/FoodCartPage.jsx";
import CourierLocationsPage from "./pages/CourierLocationsPage.jsx";
import CourierParcelPage from "./pages/CourierParcelPage.jsx";
import PrintShopsPage from "./pages/PrintShopsPage.jsx";
import PrintUploadPage from "./pages/PrintUploadPage.jsx";
import CheckoutDeliveryPage from "./pages/CheckoutDeliveryPage.jsx";
import CheckoutPaymentPage from "./pages/CheckoutPaymentPage.jsx";
import OrderSuccessPage from "./pages/OrderSuccessPage.jsx";
import OrdersPage from "./pages/OrdersPage.jsx";
import TrackingPage from "./pages/TrackingPage.jsx";
import AccountPage from "./pages/AccountPage.jsx";
import VendorDashboardPage from "./pages/VendorDashboardPage.jsx";
import VendorMenuFormPage from "./pages/VendorMenuFormPage.jsx";
import VendorAssignAgentPage from "./pages/VendorAssignAgentPage.jsx";
import VendorBusinessPage from "./pages/VendorBusinessPage.jsx";
import NotificationsPage from "./pages/NotificationsPage.jsx";
import AgentDashboardPage from "./pages/AgentDashboardPage.jsx";
import AgentRoutePage from "./pages/AgentRoutePage.jsx";
import AgentKycPage from "./pages/AgentKycPage.jsx";
import AdminDashboardPage from "./pages/AdminDashboardPage.jsx";
import AdminLogisticsPage from "./pages/AdminLogisticsPage.jsx";
import AdminBusinessPage from "./pages/AdminBusinessPage.jsx";
import ComparePage from "./pages/ComparePage.jsx";
import BrandStoresPage from "./pages/BrandStoresPage.jsx";
import ReturnsPage from "./pages/ReturnsPage.jsx";

function RequireAuth({ roles, children }) {
  const { user, isLoading } = useAuth();
  if (isLoading) {
    return (
      <div className="wrap spinner-center">
        <div className="spinner" />
        <span>Loading HyperDeliv...</span>
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) {
    return <Navigate to={getHomeRouteForRole(user.role)} replace />;
  }
  return children;
}

function AppShell({ children }) {
  const location = useLocation();
  const isCheckout =
    location.pathname === "/checkout/delivery" || location.pathname === "/checkout/payment";
  const isFlush = ["/", "/login", "/register", "/forgot-password"].includes(location.pathname);

  return (
    <>
      <MarketplaceHeader minimal={isCheckout} />
      <main className={isFlush ? "mp-main-flush" : "mp-main"}>{children}</main>
      {!isCheckout && !["/login", "/register", "/forgot-password"].includes(location.pathname) && <Footer />}
      {!isCheckout && <MobileBottomNav />}
      {!isCheckout && <SupportChatbot />}
    </>
  );
}

export default function App() {
  return (
    <ToastProvider>
        <AuthProvider>
          <FavoritesProvider>
            <OrderDraftProvider>
              <BrowserRouter>
                <CompareProvider>
                <AppShell>
                  <Routes>
                    {/* Public */}
                    <Route path="/" element={<HomePage />} />
                    <Route path="/login" element={<LoginPage />} />
                    <Route path="/register" element={<RegisterPage />} />
                    <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                    <Route path="/terms" element={<LegalPage doc="terms" />} />
                    <Route path="/privacy" element={<LegalPage doc="privacy" />} />
                    <Route path="/refund-policy" element={<LegalPage doc="refund" />} />

                    {/* Marketplace Home, Search & History */}
                    <Route path="/dashboard" element={<RequireAuth roles={["customer"]}><DashboardPage /></RequireAuth>} />
                    <Route path="/search" element={<SearchPage />} />
                    <Route path="/favorites" element={<RequireAuth><FavoritesPage /></RequireAuth>} />
                    <Route path="/compare" element={<ComparePage />} />
                    <Route path="/stores" element={<BrandStoresPage />} />
                    <Route path="/stores/:vendorId" element={<BrandStoresPage />} />
                    <Route path="/returns" element={<RequireAuth><ReturnsPage /></RequireAuth>} />
                    <Route path="/rewards" element={<RequireAuth roles={["customer"]}><RewardsPage /></RequireAuth>} />
                    <Route path="/subscriptions" element={<RequireAuth roles={["customer"]}><SubscriptionsPage /></RequireAuth>} />
                    <Route path="/wallet" element={<RequireAuth roles={["customer"]}><WalletBillingPage /></RequireAuth>} />
                    <Route path="/support" element={<RequireAuth><SupportPage /></RequireAuth>} />
                    <Route path="/orders" element={<RequireAuth roles={["customer"]}><OrdersPage /></RequireAuth>} />
                    <Route path="/tracking" element={<RequireAuth><TrackingPage /></RequireAuth>} />
                    <Route path="/tracking/:orderCode" element={<RequireAuth><TrackingPage /></RequireAuth>} />

                    {/* Multi-page Food Flow */}
                    <Route path="/food" element={<RequireAuth roles={["customer"]}><FoodKitchensPage /></RequireAuth>} />
                    <Route path="/food/kitchen/:kitchenId" element={<RequireAuth roles={["customer"]}><FoodMenuPage /></RequireAuth>} />
                    <Route path="/food/kitchen/:kitchenId/item/:itemId" element={<DishDetailPage />} />
                    <Route path="/food/cart" element={<RequireAuth roles={["customer"]}><FoodCartPage /></RequireAuth>} />

                  {/* Multi-page Courier Flow */}
                  <Route path="/courier" element={<RequireAuth roles={["customer"]}><CourierLocationsPage /></RequireAuth>} />
                  <Route path="/courier/parcel" element={<RequireAuth roles={["customer"]}><CourierParcelPage /></RequireAuth>} />

                  {/* Multi-page Print Flow */}
                  <Route path="/print" element={<RequireAuth roles={["customer"]}><PrintShopsPage /></RequireAuth>} />
                  <Route path="/print/upload" element={<RequireAuth roles={["customer"]}><PrintUploadPage /></RequireAuth>} />

                  {/* Secure Focused Checkout Flow */}
                  <Route path="/checkout/delivery" element={<RequireAuth roles={["customer"]}><CheckoutDeliveryPage /></RequireAuth>} />
                  <Route path="/checkout/payment" element={<RequireAuth roles={["customer"]}><CheckoutPaymentPage /></RequireAuth>} />
                  <Route path="/checkout/success/:orderCode" element={<RequireAuth roles={["customer"]}><OrderSuccessPage /></RequireAuth>} />

                  {/* Account Pages */}
                  <Route path="/account" element={<RequireAuth><AccountPage section="profile" /></RequireAuth>} />
                  <Route path="/account/security" element={<RequireAuth><AccountPage section="security" /></RequireAuth>} />
                  <Route path="/notifications" element={<RequireAuth><NotificationsPage /></RequireAuth>} />
                  <Route path="/account/addresses" element={<RequireAuth roles={["customer"]}><AccountPage section="addresses" /></RequireAuth>} />
                  <Route path="/account/addresses/new" element={<RequireAuth roles={["customer"]}><AccountPage section="addresses-new" /></RequireAuth>} />

                  {/* Vendor Top-Nav Workspace */}
                  <Route path="/vendor" element={<RequireAuth roles={["food_vendor", "print_vendor"]}><VendorDashboardPage section="orders" /></RequireAuth>} />
                  <Route path="/vendor/orders/:orderCode/assign-agent" element={<RequireAuth roles={["food_vendor", "print_vendor"]}><VendorAssignAgentPage /></RequireAuth>} />
                  <Route path="/vendor/menu" element={<RequireAuth roles={["food_vendor"]}><VendorDashboardPage section="catalog" /></RequireAuth>} />
                  <Route path="/vendor/menu/new" element={<RequireAuth roles={["food_vendor"]}><VendorMenuFormPage /></RequireAuth>} />
                  <Route path="/vendor/menu/:itemId/edit" element={<RequireAuth roles={["food_vendor"]}><VendorMenuFormPage /></RequireAuth>} />
                  <Route path="/vendor/rates" element={<RequireAuth roles={["print_vendor"]}><VendorDashboardPage section="catalog" /></RequireAuth>} />
                  <Route path="/vendor/earnings" element={<RequireAuth roles={["food_vendor", "print_vendor"]}><VendorDashboardPage section="earnings" /></RequireAuth>} />
                  <Route path="/vendor/business" element={<RequireAuth roles={["food_vendor", "print_vendor"]}><VendorBusinessPage /></RequireAuth>} />

                  {/* Delivery Agent Top-Nav Workspace */}
                  <Route path="/agent" element={<RequireAuth roles={["agent"]}><AgentDashboardPage section="active" /></RequireAuth>} />
                  <Route path="/agent/route/:orderCode" element={<RequireAuth roles={["agent", "admin"]}><AgentRoutePage /></RequireAuth>} />
                  <Route path="/agent/available" element={<RequireAuth roles={["agent"]}><AgentDashboardPage section="available" /></RequireAuth>} />
                  <Route path="/agent/earnings" element={<RequireAuth roles={["agent"]}><AgentDashboardPage section="earnings" /></RequireAuth>} />
                  <Route path="/agent/kyc" element={<RequireAuth roles={["agent"]}><AgentKycPage /></RequireAuth>} />

                  {/* Admin Top-Nav Workspace */}
                  <Route path="/admin" element={<RequireAuth roles={["admin"]}><AdminDashboardPage section="overview" /></RequireAuth>} />
                  <Route path="/admin/users" element={<RequireAuth roles={["admin"]}><AdminDashboardPage section="users" /></RequireAuth>} />
                  <Route path="/admin/orders" element={<RequireAuth roles={["admin"]}><AdminDashboardPage section="orders" /></RequireAuth>} />
                  <Route path="/admin/logistics" element={<RequireAuth roles={["admin"]}><AdminLogisticsPage /></RequireAuth>} />
                  <Route path="/admin/business" element={<RequireAuth roles={["admin"]}><AdminBusinessPage /></RequireAuth>} />
                  <Route path="/admin/settings" element={<RequireAuth roles={["admin"]}><AdminDashboardPage section="settings" /></RequireAuth>} />

                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </AppShell>
                </CompareProvider>
            </BrowserRouter>
          </OrderDraftProvider>
        </FavoritesProvider>
      </AuthProvider>
    </ToastProvider>
  );
}
