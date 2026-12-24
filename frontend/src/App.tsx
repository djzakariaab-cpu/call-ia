import React, { Suspense, lazy } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { useLanguage } from './contexts/LanguageContext';
import Dashboard from './components/Dashboard';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import InboundCalls from './pages/InboundCalls';
import OutboundCalls from './pages/OutboundCalls';
import Campaigns from './pages/Campaigns';
import Leads from './pages/Leads';
import Reception from './pages/Reception';
import Restaurant from './pages/Restaurant';
import InboundHome from './pages/InboundHome';
import InboundAgents from './pages/InboundAgents';
import Analytics from './pages/Analytics';
import SettingsPage from './pages/Settings';
import ClientDatabase from './pages/Database';
import AgentsManagement from './pages/AgentsManagement';
import AdminPanel from './pages/AdminPanel';
import Team from './pages/Team';
import AcceptInvite from './pages/AcceptInvite';
import ClientAgentView from './pages/ClientAgentView';
import Landing from './pages/Landing';
import Login from './pages/Login';
import Register from './pages/Register';
import VerifyAccount from './pages/VerifyAccount';
import ForgotPassword from './pages/ForgotPassword';
import ResetPassword from './pages/ResetPassword';
import Pricing from './pages/Pricing';
import Checkout from './pages/Checkout';
import ContactSales from './pages/ContactSales';
import Legal from './pages/Legal';
// Lazy: the Demo page pulls in the heavy ElevenLabs/WebRTC SDK, so it loads
// only when someone actually opens /demo (keeps the main bundle lean).
const Demo = lazy(() => import('./pages/Demo'));
import { useUser } from './contexts/UserContext';

function App() {
  const { user } = useUser();

  return (
    <Router>
      <Routes>
        {/* Public routes */}
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/verify-account" element={<VerifyAccount />} />
        <Route path="/pricing" element={<Pricing />} />
        <Route path="/checkout" element={<Checkout />} />
        <Route path="/contact-sales" element={<ContactSales />} />
        <Route path="/legal" element={<Legal />} />
        <Route path="/privacy" element={<Legal />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route
          path="/demo"
          element={
            <Suspense
              fallback={
                <div className="flex h-screen items-center justify-center aurora-bg">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-400" />
                </div>
              }
            >
              <Demo />
            </Suspense>
          }
        />
        <Route path="/accept-invite/:token" element={<AcceptInvite />} />

        {/* Protected routes */}
        <Route
          path="/dashboard/*"
          element={
            <ProtectedLayout>
              <Routes>
                <Route index element={<Dashboard />} />
                <Route path="inbound" element={<InboundCalls />} />
                <Route path="outbound" element={<OutboundCalls />} />
                <Route path="campaigns" element={<Campaigns />} />
                <Route path="leads" element={<Leads />} />
                <Route path="inbound-home" element={<InboundHome />} />
                <Route path="inbound-agents" element={<InboundAgents />} />
                <Route path="reception" element={<Reception />} />
                <Route path="restaurant" element={<Restaurant />} />
                <Route path="agents" element={<AgentsManagement />} />
                <Route path="database" element={<ClientDatabase />} />
                <Route path="analytics" element={<Analytics />} />
                <Route path="team" element={<Team />} />
                <Route path="settings" element={<SettingsPage />} />
                <Route path="admin" element={<AdminPanel />} />
              </Routes>
            </ProtectedLayout>
          }
        />

        {/* Catch all route */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Router>
  );
}

// Protected Layout Component
const ProtectedLayout = ({ children }: { children: React.ReactNode }) => {
  const { user, loading } = useUser();
  const [isSidebarOpen, setIsSidebarOpen] = React.useState(false);

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center aurora-bg">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-400" />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" />;
  }

  // Unverified accounts must confirm their email + phone before using the app.
  if (user.emailVerified === false || user.phoneVerified === false) {
    return <Navigate to="/verify-account" replace />;
  }

  return (
    <div className="flex h-screen aurora-bg text-slate-200">
      <div className="aurora-grid" aria-hidden="true" />
      {/* Mobile sidebar */}
      <div className={`fixed inset-0 z-40 lg:hidden ${isSidebarOpen ? 'block' : 'hidden'}`}>
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setIsSidebarOpen(false)} />
        <div className="relative flex-1 flex flex-col max-w-xs w-full">
          <div className="absolute top-0 right-0 -mr-12 pt-2">
            <button
              type="button"
              className="ml-1 flex items-center justify-center h-10 w-10 rounded-full focus:outline-none focus:ring-2 focus:ring-inset focus:ring-white"
              onClick={() => setIsSidebarOpen(false)}
            >
              <span className="sr-only">Close sidebar</span>
              <svg className="h-6 w-6 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
          <Sidebar currentPage="" onPageChange={() => setIsSidebarOpen(false)} />
        </div>
      </div>

      {/* Desktop sidebar */}
      <div className="hidden lg:flex lg:flex-shrink-0">
        <div className="flex flex-col w-64">
          <Sidebar currentPage="" onPageChange={() => {}} />
        </div>
      </div>

      <div className="flex-1 flex flex-col overflow-hidden">
        <Header onMenuClick={() => setIsSidebarOpen(true)} />
        {children}
      </div>
    </div>
  );
};

export default App;