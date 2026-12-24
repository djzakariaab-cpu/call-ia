import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  Search,
  Languages,
  Menu,
  Users,
  PhoneCall,
  Megaphone,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Clock,
  FileText,
  Mail,
  Inbox,
  X,
  Trash2,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../contexts/LanguageContext';
import { useUser } from '../contexts/UserContext';
import { api } from '../lib/api';

interface HeaderProps {
  onMenuClick: () => void;
}

interface SearchResults {
  contacts: { id: string; name: string; phone_number: string; status: string }[];
  calls: {
    session_id: string;
    contact_name: string;
    phone_number: string;
    status: string;
    summary: string;
  }[];
  campaigns: { id: string; name: string; status: string }[];
}

interface Notification {
  id: string;
  type: string;
  ts: number;
  [key: string]: any;
}

// Per-user so two accounts on one browser don't share read-state.
const seenKeyFor = (userId?: string) => `notifications_seen_at_${userId ?? 'anon'}`;

const Header: React.FC<HeaderProps> = ({ onMenuClick }) => {
  const { language, setLanguage, t } = useLanguage();
  const en = language === 'en';
  const navigate = useNavigate();
  const { user } = useUser();

  // --- Global search -----------------------------------------------------
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResults | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    clearTimeout(debounceRef.current);
    if (query.trim().length < 2) {
      setResults(null);
      return;
    }
    setSearching(true);
    debounceRef.current = setTimeout(async () => {
      try {
        const res = await api.search(query);
        setResults(res.results);
        setSearchOpen(true);
      } catch {
        /* ignore */
      } finally {
        setSearching(false);
      }
    }, 250);
    return () => clearTimeout(debounceRef.current);
  }, [query]);

  // Ctrl+K / Cmd+K focuses the search field.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
      }
      if (e.key === 'Escape') {
        setSearchOpen(false);
        setNotifOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const goTo = useCallback(
    (path: string, state?: any) => {
      setSearchOpen(false);
      setQuery('');
      navigate(path, state ? { state } : undefined);
    },
    [navigate]
  );

  const hasResults =
    results &&
    (results.contacts.length > 0 || results.calls.length > 0 || results.campaigns.length > 0);

  // --- Notifications ------------------------------------------------------
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);
  // `seenAt` drives the badge; `highlightSince` keeps just-read items visually
  // flagged for the current viewing (so opening doesn't instantly un-highlight).
  const [seenAt, setSeenAt] = useState<number>(0);
  const [highlightSince, setHighlightSince] = useState<number>(0);
  const notifRef = useRef<HTMLDivElement>(null);

  const seenKey = seenKeyFor(user?.id);

  // Load the per-user "seen" marker once the user is known (or it changes).
  useEffect(() => {
    const v = Number(localStorage.getItem(seenKey) || 0);
    setSeenAt(v);
    setHighlightSince(v);
  }, [seenKey]);

  const loadNotifications = useCallback(async () => {
    try {
      const res = await api.getNotifications();
      setNotifications(res.notifications || []);
    } catch {
      /* not logged in / backend down */
    }
  }, []);

  useEffect(() => {
    loadNotifications();
    const interval = setInterval(loadNotifications, 60000);
    return () => clearInterval(interval);
  }, [loadNotifications]);

  // Live status items (usage/trial warnings) are re-stamped every fetch, so they
  // must never count toward "unread" — only real events do.
  const unread = notifications.filter((n) => !n.live && n.ts > seenAt).length;

  const markSeen = () => {
    setHighlightSince(seenAt); // remember the pre-open threshold for highlighting
    const now = Date.now() / 1000;
    setSeenAt(now);
    localStorage.setItem(seenKey, String(now));
  };

  const openNotifications = () => {
    const next = !notifOpen;
    setNotifOpen(next);
    // Opening the panel = reading it: clear the badge now, no matter how it's
    // later closed (button, outside-click or Escape).
    if (next) {
      loadNotifications();
      markSeen();
    }
  };

  const dismissOne = async (id: string) => {
    setNotifications((list) => list.filter((n) => n.id !== id));
    try {
      await api.dismissNotification(id);
    } catch {
      /* best-effort */
    }
  };

  const clearAll = async () => {
    setNotifications([]);
    try {
      await api.clearNotifications();
    } catch {
      /* best-effort */
    }
  };

  // Close panels on outside click.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const timeAgo = (ts: number) => {
    const diff = Math.max(0, Date.now() / 1000 - ts);
    if (diff < 60) return en ? 'just now' : 'à l’instant';
    if (diff < 3600) {
      const m = Math.floor(diff / 60);
      return en ? `${m} min ago` : `il y a ${m} min`;
    }
    if (diff < 86400) {
      const h = Math.floor(diff / 3600);
      return en ? `${h}h ago` : `il y a ${h} h`;
    }
    const d = Math.floor(diff / 86400);
    return en ? `${d}d ago` : `il y a ${d} j`;
  };

  const notifContent = (n: Notification): { icon: React.ElementType; color: string; text: string; path: string } => {
    switch (n.type) {
      case 'call_completed': {
        const outcome =
          n.call_successful === 'success'
            ? en
              ? ' — interested!'
              : ' — intéressé !'
            : n.call_successful === 'failure'
            ? en
              ? ' — not interested'
              : ' — pas intéressé'
            : '';
        return {
          icon: CheckCircle2,
          color: n.call_successful === 'success' ? 'text-emerald-400' : 'text-sky-400',
          text: (en ? `Call with ${n.contact_name} completed` : `Appel avec ${n.contact_name} terminé`) + outcome,
          path: '/dashboard/outbound',
        };
      }
      case 'call_failed':
        return {
          icon: XCircle,
          color: 'text-rose-400',
          text: en ? `Call with ${n.contact_name} failed` : `Appel avec ${n.contact_name} échoué`,
          path: '/dashboard/outbound',
        };
      case 'campaign_done':
        return {
          icon: Megaphone,
          color: 'text-indigo-300',
          text: en
            ? `Campaign “${n.name}” ${n.status === 'canceled' ? 'canceled' : 'finished'} — ${n.completed}/${n.total} reached`
            : `Campagne « ${n.name} » ${n.status === 'canceled' ? 'annulée' : 'terminée'} — ${n.completed}/${n.total} joints`,
          path: '/dashboard/campaigns',
        };
      case 'scheduled_failed':
        return {
          icon: Clock,
          color: 'text-amber-300',
          text: en
            ? `Scheduled call to ${n.contact_name} failed`
            : `Appel planifié vers ${n.contact_name} échoué`,
          path: '/dashboard/outbound',
        };
      case 'usage_warning':
        return {
          icon: AlertTriangle,
          color: 'text-amber-300',
          text: en
            ? `You've used ${n.percent_used}% of your monthly minutes (${n.remaining_minutes} min left)`
            : `Vous avez utilisé ${n.percent_used} % de vos minutes mensuelles (${n.remaining_minutes} min restantes)`,
          path: '/pricing',
        };
      case 'limit_reached':
        return {
          icon: AlertTriangle,
          color: 'text-rose-400',
          text: n.reason || (en ? 'Calling is paused — upgrade your plan.' : 'Appels suspendus — forfait à mettre à niveau.'),
          path: '/pricing',
        };
      case 'new_lead': {
        const svc = n.service_interest ? ` — ${n.service_interest}` : '';
        const tag = n.transferred
          ? en ? ' (transferred live)' : ' (transféré en direct)'
          : n.intent === 'callback'
          ? en ? ' (wants a callback)' : ' (souhaite un rappel)'
          : '';
        return {
          icon: Inbox,
          color: 'text-emerald-400',
          text:
            (en ? `New lead: ${n.contact_name}` : `Nouveau prospect : ${n.contact_name}`) +
            svc + tag,
          path: '/dashboard/leads',
        };
      }
      case 'sales_request':
        return {
          icon: Mail,
          color: 'text-fuchsia-300',
          text: en
            ? `New sales request from ${n.name}${n.company ? ` (${n.company})` : ''}`
            : `Nouvelle demande commerciale de ${n.name}${n.company ? ` (${n.company})` : ''}`,
          path: '/dashboard/admin',
        };
      case 'trial_ending':
        return {
          icon: Clock,
          color: 'text-amber-300',
          text: en
            ? `Your free trial ends in ${n.days_left} day${n.days_left === 1 ? '' : 's'}`
            : `Votre essai gratuit se termine dans ${n.days_left} jour${n.days_left === 1 ? '' : 's'}`,
          path: '/pricing',
        };
      default:
        return { icon: Bell, color: 'text-slate-400', text: n.type, path: '/dashboard' };
    }
  };

  return (
    <header className="sticky top-0 z-30 bg-[#0a0f22]/70 backdrop-blur-2xl border-b border-white/[0.07]">
      <div className="px-4 sm:px-6">
        <div className="flex items-center justify-between h-16">
          <div className="flex items-center flex-1">
            <button
              type="button"
              className="lg:hidden -ml-1 mr-2 h-10 w-10 inline-flex items-center justify-center rounded-xl text-slate-400 hover:bg-white/10 hover:text-white transition-colors"
              onClick={onMenuClick}
            >
              <span className="sr-only">Open sidebar</span>
              <Menu className="h-6 w-6" />
            </button>

            {/* Global search */}
            <div ref={searchBoxRef} className="relative max-w-lg w-full lg:max-w-md">
              <label htmlFor="search" className="sr-only">
                {t('search')}
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Search className={`h-4 w-4 ${searching ? 'text-indigo-300 animate-pulse' : 'text-slate-500'}`} />
                </div>
                <input
                  id="search"
                  ref={inputRef}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onFocus={() => results && setSearchOpen(true)}
                  className="block w-full pl-9 pr-14 py-2 rounded-xl border border-white/10 bg-white/[0.05] text-sm text-slate-200 placeholder-slate-500 outline-none transition-all focus:border-indigo-400/60 focus:ring-2 focus:ring-indigo-500/25 focus:bg-white/[0.08]"
                  placeholder={en ? 'Search contacts, calls, campaigns…' : 'Rechercher contacts, appels, campagnes…'}
                  type="search"
                  autoComplete="off"
                />
                <kbd className="absolute right-3 top-1/2 -translate-y-1/2 hidden sm:block text-[10px] text-slate-500 border border-white/10 rounded px-1.5 py-0.5">
                  Ctrl K
                </kbd>
              </div>

              {/* Results dropdown */}
              {searchOpen && results && (
                <div className="absolute mt-2 w-full glass-modal overflow-hidden text-sm max-h-[28rem] overflow-y-auto">
                  {!hasResults && (
                    <p className="px-4 py-6 text-center text-slate-500">
                      {en ? 'No results for' : 'Aucun résultat pour'} “{query}”
                    </p>
                  )}

                  {results.contacts.length > 0 && (
                    <div>
                      <p className="px-4 pt-3 pb-1 text-[11px] uppercase tracking-wider text-slate-500">
                        {en ? 'Contacts' : 'Contacts'}
                      </p>
                      {results.contacts.map((c) => (
                        <button
                          key={c.id}
                          onClick={() => goTo('/dashboard/database', { search: c.name || c.phone_number })}
                          className="w-full flex items-center px-4 py-2.5 hover:bg-white/[0.06] text-left"
                        >
                          <Users className="h-4 w-4 mr-3 text-sky-400 flex-shrink-0" />
                          <span className="text-white font-medium">{c.name || c.phone_number}</span>
                          <span className="ml-2 text-slate-500">{c.phone_number}</span>
                          <span className="ml-auto text-xs text-slate-500">{c.status}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {results.calls.length > 0 && (
                    <div>
                      <p className="px-4 pt-3 pb-1 text-[11px] uppercase tracking-wider text-slate-500">
                        {en ? 'Calls' : 'Appels'}
                      </p>
                      {results.calls.map((c) => (
                        <button
                          key={c.session_id}
                          onClick={() => goTo('/dashboard/outbound')}
                          className="w-full flex items-start px-4 py-2.5 hover:bg-white/[0.06] text-left"
                        >
                          <PhoneCall className="h-4 w-4 mr-3 mt-0.5 text-indigo-300 flex-shrink-0" />
                          <span className="min-w-0">
                            <span className="block text-white font-medium truncate">
                              {c.contact_name || c.phone_number}
                              <span className="ml-2 text-xs font-normal text-slate-500">{c.status}</span>
                            </span>
                            {c.summary && (
                              <span className="block text-xs text-slate-500 truncate">
                                <FileText className="inline h-3 w-3 mr-1" />
                                {c.summary}
                              </span>
                            )}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  {results.campaigns.length > 0 && (
                    <div className="pb-2">
                      <p className="px-4 pt-3 pb-1 text-[11px] uppercase tracking-wider text-slate-500">
                        {en ? 'Campaigns' : 'Campagnes'}
                      </p>
                      {results.campaigns.map((c) => (
                        <button
                          key={c.id}
                          onClick={() => goTo('/dashboard/campaigns')}
                          className="w-full flex items-center px-4 py-2.5 hover:bg-white/[0.06] text-left"
                        >
                          <Megaphone className="h-4 w-4 mr-3 text-fuchsia-300 flex-shrink-0" />
                          <span className="text-white font-medium">{c.name}</span>
                          <span className="ml-auto text-xs text-slate-500">{c.status}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <button
              onClick={() => setLanguage(en ? 'fr' : 'en')}
              className="inline-flex items-center justify-center min-w-[40px] h-10 px-2.5 rounded-xl text-slate-400 hover:bg-white/10 hover:text-white transition-colors"
              aria-label={`Switch to ${en ? 'French' : 'English'}`}
            >
              <Languages className="h-5 w-5" />
              <span className="hidden sm:block ml-2 text-sm font-medium">{en ? 'FR' : 'EN'}</span>
            </button>

            {/* Notifications */}
            <div ref={notifRef} className="relative">
              <button
                onClick={openNotifications}
                className="relative inline-flex items-center justify-center w-10 h-10 rounded-xl text-slate-400 hover:bg-white/10 hover:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40 transition-colors"
                aria-label={t('notifications')}
              >
                <Bell className="h-5 w-5" />
                {unread > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-gradient-to-r from-rose-500 to-fuchsia-500 text-[10px] font-bold text-white flex items-center justify-center ring-2 ring-[#0a0f22]">
                    {unread > 9 ? '9+' : unread}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-96 glass-modal overflow-hidden text-sm">
                  <div className="px-4 py-3 border-b border-white/[0.07] flex items-center justify-between">
                    <h3 className="font-semibold text-white">
                      {en ? 'Notifications' : 'Notifications'}
                    </h3>
                    {notifications.length > 0 ? (
                      <button
                        onClick={clearAll}
                        className="inline-flex items-center text-xs text-slate-400 hover:text-white transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5 mr-1" />
                        {en ? 'Clear all' : 'Tout effacer'}
                      </button>
                    ) : (
                      <span className="text-xs text-slate-500">
                        {en ? 'last 48h' : 'dernières 48 h'}
                      </span>
                    )}
                  </div>
                  <div className="max-h-96 overflow-y-auto">
                    {notifications.length === 0 ? (
                      <p className="px-4 py-8 text-center text-slate-500">
                        {en ? 'Nothing yet — your AI is warming up.' : 'Rien pour le moment — votre IA s’échauffe.'}
                      </p>
                    ) : (
                      notifications.map((n) => {
                        const { icon: Icon, color, text, path } = notifContent(n);
                        const isUnread = !n.live && n.ts > highlightSince;
                        return (
                          <div
                            key={n.id}
                            className={`relative group border-b border-white/[0.04] ${
                              isUnread ? 'bg-indigo-500/[0.06]' : ''
                            }`}
                          >
                            <button
                              onClick={() => {
                                setNotifOpen(false);
                                navigate(path);
                              }}
                              className="w-full flex items-start px-4 py-3 pr-9 text-left hover:bg-white/[0.06]"
                            >
                              <Icon className={`h-4 w-4 mr-3 mt-0.5 flex-shrink-0 ${color}`} />
                              <span className="min-w-0 flex-1">
                                <span className={`block leading-snug ${isUnread ? 'text-white' : 'text-slate-400'}`}>
                                  {text}
                                </span>
                                <span className="block mt-0.5 text-xs text-slate-600">{timeAgo(n.ts)}</span>
                              </span>
                              {isUnread && (
                                <span className="ml-2 mt-1.5 h-2 w-2 rounded-full bg-indigo-400 flex-shrink-0" />
                              )}
                            </button>
                            <button
                              onClick={() => dismissOne(n.id)}
                              title={en ? 'Dismiss' : 'Ignorer'}
                              className="absolute right-2 top-2.5 p-1 rounded-md text-slate-500 hover:text-white hover:bg-white/10 opacity-0 group-hover:opacity-100 transition-opacity"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </header>
  );
};

export default Header;
