import React from 'react';
import { Phone, PhoneOutgoing, BarChart2, Settings, Database, Users, UsersRound, LogOut, Home, Crown, Clock, Megaphone, ShieldCheck, Inbox, CalendarCheck, UtensilsCrossed, ChevronDown, Gauge, Bot } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { useUser } from '../contexts/UserContext';
import { useFeatures } from '../hooks/useFeatures';
import { useNavigate, useLocation } from 'react-router-dom';

interface SidebarProps {
  currentPage: string;
  onPageChange: (page: string) => void;
}

const Sidebar: React.FC<SidebarProps> = ({ onPageChange }) => {
  const { t, language } = useLanguage();
  const { user, logout, getRemainingTrialDays } = useUser();
  const { usage } = useFeatures();
  const navigate = useNavigate();
  const location = useLocation();
  // Inbound add-on gate: hide the whole Inbound section when the org lacks it.
  // Defaults to shown until usage loads (avoids a flash of the section vanishing).
  const inboundEnabled = usage ? usage.inbound_enabled !== false : true;

  const en = language === 'en';
  const navGroups = [
    {
      id: 'main',
      label: null as string | null,
      items: [
        { id: 'dashboard', path: '/dashboard', icon: Home, label: en ? 'Dashboard' : 'Tableau de bord' },
      ],
    },
    {
      id: 'outbound',
      label: en ? 'Outbound' : 'Sortant',
      items: [
        { id: 'outbound', path: '/dashboard/outbound', icon: PhoneOutgoing, label: t('outboundCalls') },
        { id: 'campaigns', path: '/dashboard/campaigns', icon: Megaphone, label: en ? 'Campaigns' : 'Campagnes' },
        { id: 'leads', path: '/dashboard/leads', icon: Inbox, label: en ? 'Leads' : 'Prospects' },
      ],
    },
    {
      id: 'inbound',
      label: en ? 'Inbound' : 'Entrant',
      items: [
        { id: 'inbound-home', path: '/dashboard/inbound-home', icon: Gauge, label: en ? 'Overview' : 'Aperçu', adminOnly: true },
        { id: 'inbound', path: '/dashboard/inbound', icon: Phone, label: t('inboundCalls'), adminOnly: true },
        { id: 'reception', path: '/dashboard/reception', icon: CalendarCheck, label: en ? 'Reception' : 'Réception', adminOnly: true },
        { id: 'restaurant', path: '/dashboard/restaurant', icon: UtensilsCrossed, label: 'Restaurant', adminOnly: true },
        { id: 'inbound-agents', path: '/dashboard/inbound-agents', icon: Bot, label: en ? 'Inbound agents' : 'Agents entrants', adminOnly: true },
      ],
    },
    {
      id: 'workspace',
      label: en ? 'Workspace' : 'Espace de travail',
      items: [
        { id: 'agents', path: '/dashboard/agents', icon: Users, label: en ? 'Agents' : 'Agents' },
        { id: 'database', path: '/dashboard/database', icon: Database, label: en ? 'Contacts' : 'Contacts' },
        { id: 'analytics', path: '/dashboard/analytics', icon: BarChart2, label: en ? 'Analytics' : 'Analytiques' },
        { id: 'team', path: '/dashboard/team', icon: UsersRound, label: en ? 'Team' : 'Équipe' },
        { id: 'settings', path: '/dashboard/settings', icon: Settings, label: en ? 'Settings' : 'Paramètres' },
        { id: 'admin', path: '/dashboard/admin', icon: ShieldCheck, label: en ? 'Admin Panel' : 'Panneau Admin', adminOnly: true },
      ],
    },
  ];

  const isAdmin = user?.role === 'admin' || user?.role === 'superadmin';
  const allItems = navGroups.flatMap((g) => g.items);

  const [collapsed, setCollapsed] = React.useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem('navCollapsed') || '{}');
    } catch {
      return {};
    }
  });
  const toggleGroup = (id: string) =>
    setCollapsed((c) => {
      const next = { ...c, [id]: !c[id] };
      localStorage.setItem('navCollapsed', JSON.stringify(next));
      return next;
    });

  const getCurrentPage = () => {
    const currentItem = allItems.find((item) => item.path === location.pathname);
    return currentItem ? currentItem.id : '';
  };

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const getPlanColor = (plan?: string) => {
    switch (plan) {
      case 'Professional':
        return 'bg-indigo-500/15 text-indigo-300 border-indigo-400/30';
      case 'Enterprise':
        return 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-400/30';
      case 'Starter':
        return 'bg-sky-500/15 text-sky-300 border-sky-400/30';
      case 'Free Trial':
        return 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30';
      default:
        return 'bg-white/5 text-slate-300 border-white/10';
    }
  };

  const handleNavigation = (path: string) => {
    navigate(path);
    onPageChange(path);
  };

  const remainingDays = getRemainingTrialDays();

  return (
    <div className="h-full bg-[#0a0f22]/80 backdrop-blur-2xl border-r border-white/[0.07] flex flex-col">
      {/* Brand — click to go to the landing page */}
      <button
        type="button"
        onClick={() => navigate('/')}
        title={language === 'en' ? 'Go to home page' : 'Aller à l’accueil'}
        className="flex items-center gap-3 px-5 h-16 border-b border-white/[0.07] w-full hover:bg-white/[0.04] transition-colors"
      >
        <div className="relative h-9 w-9 rounded-xl bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 flex items-center justify-center shadow-lg shadow-indigo-500/40">
          <Phone className="h-5 w-5 text-white" />
          <div className="absolute inset-0 rounded-xl bg-gradient-to-br from-indigo-500 to-fuchsia-500 blur-md opacity-50 -z-10" />
        </div>
        <h1 className="text-lg font-bold tracking-tight text-white">
          Call<span className="text-gradient">-IA</span>
        </h1>
      </button>

      {/* Nav */}
      <nav className="flex-1 px-3 py-3 overflow-y-auto">
        {navGroups.map((group) => {
          // Hide the Inbound section entirely when the org lacks the add-on.
          if (group.id === 'inbound' && !inboundEnabled) return null;
          const items = group.items.filter((i) => !(i as any).adminOnly || isAdmin);
          if (items.length === 0) return null;
          const isCollapsed = !!collapsed[group.id];
          return (
            <div key={group.id} className="mb-1">
              {group.label && (
                <button
                  onClick={() => toggleGroup(group.id)}
                  className="w-full flex items-center justify-between px-3 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500 hover:text-slate-300 transition-colors"
                >
                  <span>{group.label}</span>
                  <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${isCollapsed ? '-rotate-90' : ''}`} />
                </button>
              )}
              {!isCollapsed &&
                items.map((item) => {
                  const active = getCurrentPage() === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => handleNavigation(item.path)}
                      className={`group relative w-full flex items-center px-3 py-2.5 mt-0.5 text-sm font-medium rounded-xl transition-all duration-200 ${
                        active
                          ? 'bg-gradient-to-r from-indigo-500/90 to-violet-500/90 text-white shadow-lg shadow-indigo-500/30'
                          : 'text-slate-400 hover:bg-white/[0.06] hover:text-white'
                      }`}
                    >
                      {active && (
                        <span className="absolute left-0 top-1/2 -translate-y-1/2 -translate-x-3 h-6 w-1 rounded-full bg-gradient-to-b from-indigo-400 to-fuchsia-400" />
                      )}
                      <item.icon
                        className={`h-5 w-5 mr-3 transition-transform duration-200 group-hover:scale-110 ${
                          active ? 'text-white' : 'text-slate-500 group-hover:text-indigo-300'
                        }`}
                      />
                      {item.label}
                    </button>
                  );
                })}
            </div>
          );
        })}
      </nav>

      {/* Footer */}
      <div className="p-3 border-t border-white/[0.07] space-y-3">
        <div className={`flex items-center px-3 py-2 rounded-xl border text-sm font-medium ${getPlanColor(user?.plan)}`}>
          <Crown className="h-4 w-4 mr-2" />
          <span>{user?.plan || 'Free Trial'}</span>
        </div>

        {user?.plan === 'Free Trial' && remainingDays > 0 && (
          <div className="flex items-center px-3 py-2 rounded-xl border bg-amber-500/10 text-amber-300 border-amber-400/30 text-sm font-medium">
            <Clock className="h-4 w-4 mr-2" />
            <span>
              {remainingDays} {t('daysRemaining')}
            </span>
          </div>
        )}

        <div className="flex items-center rounded-xl bg-white/[0.04] border border-white/[0.07] p-2.5">
          <div className="h-9 w-9 rounded-full overflow-hidden bg-white/10 flex-shrink-0 ring-2 ring-indigo-400/30">
            {user?.avatar ? (
              <img src={user.avatar} alt={user?.name || 'User'} className="h-full w-full object-cover" />
            ) : (
              <div className="h-full w-full flex items-center justify-center bg-gradient-to-br from-indigo-500/40 to-fuchsia-500/40">
                <span className="text-base font-semibold text-white">
                  {user?.name?.charAt(0).toUpperCase() || 'U'}
                </span>
              </div>
            )}
          </div>
          <div className="ml-3 min-w-0">
            <p className="text-sm font-medium text-white truncate">{user?.name || 'Guest'}</p>
            <p className="text-xs text-slate-500 capitalize truncate">{user?.role || t('supportAgent')}</p>
          </div>
        </div>

        <button
          onClick={handleLogout}
          className="w-full flex items-center px-3 py-2 text-sm font-medium text-rose-400 hover:bg-rose-500/10 rounded-xl transition-colors"
        >
          <LogOut className="h-5 w-5 mr-3" />
          {language === 'en' ? 'Logout' : 'Déconnexion'}
        </button>
      </div>
    </div>
  );
};

export default Sidebar;
