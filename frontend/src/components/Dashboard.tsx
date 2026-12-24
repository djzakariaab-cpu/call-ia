import { useEffect, useState } from 'react';
import { Phone, Clock, UserCheck, Users, RefreshCcw, PhoneIncoming, PhoneOutgoing } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { useUser } from '../contexts/UserContext';
import { api } from '../lib/api';

interface Summary {
  total_calls: number;
  inbound_count: number;
  outbound_count: number;
  avg_duration_secs: number;
  success_rate: number;
  active_agents: number;
  outcomes: { success: number; failure: number; unknown: number };
}

interface CallSession {
  session_id: string;
  contact_name: string;
  phone_number: string;
  status: string;
  created_at: number;
  duration_secs: number | null;
}

interface Usage {
  plan: string;
  included_minutes: number | null;
  unlimited: boolean;
  used_minutes: number;
  calls: number;
  remaining_minutes: number | null;
  overage_minutes: number;
  overage_cost: number;
  overage_rate: number | null;
  percent_used: number | null;
  blocked: boolean;
  blocked_reason: string | null;
  account_wide: boolean;
  trial?: { ends_at: number | null; days_left: number | null; expired: boolean };
}

const formatDuration = (secs: number | null) => {
  if (secs === null || secs === undefined) return '—';
  const m = Math.floor(secs / 60);
  const s = Math.round(secs % 60);
  return `${m}m ${s.toString().padStart(2, '0')}s`;
};

const statusStyle = (status: string) => {
  switch (status) {
    case 'done':
      return 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/20';
    case 'failed':
      return 'bg-rose-500/15 text-rose-300 border border-rose-400/20';
    case 'initiated':
      return 'bg-amber-500/15 text-amber-300 border border-amber-400/20';
    default:
      return 'bg-white/10 text-slate-300 border border-white/10';
  }
};

const Dashboard = () => {
  const { language, t } = useLanguage();
  const { user } = useUser();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [recent, setRecent] = useState<CallSession[]>([]);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const en = language === 'en';

  const load = async () => {
    setLoading(true);
    try {
      const [sum, sessions, usageRes] = await Promise.all([
        api.analyticsSummary(7),
        api.listSessions(),
        api.getUsage().catch(() => null),
      ]);
      setSummary(sum as Summary);
      setRecent((sessions.sessions || []).slice(0, 5));
      if (usageRes?.usage) setUsage(usageRes.usage as Usage);
      setError('');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const callMetrics = [
    {
      icon: Phone,
      label: t('totalCalls'),
      value: summary ? String(summary.total_calls) : '—',
      gradient: 'from-indigo-500 to-violet-500',
      glow: 'shadow-indigo-500/40',
      tint: '#6366f1',
    },
    {
      icon: Clock,
      label: t('avgHandleTime'),
      value: summary ? formatDuration(summary.avg_duration_secs) : '—',
      gradient: 'from-sky-500 to-cyan-400',
      glow: 'shadow-sky-500/40',
      tint: '#0ea5e9',
    },
    {
      icon: UserCheck,
      label: t('resolutionRate'),
      value: summary ? `${summary.success_rate}%` : '—',
      gradient: 'from-emerald-500 to-teal-400',
      glow: 'shadow-emerald-500/40',
      tint: '#10b981',
    },
    {
      icon: Users,
      label: t('activeAgents'),
      value: summary ? String(summary.active_agents) : '—',
      gradient: 'from-fuchsia-500 to-pink-500',
      glow: 'shadow-fuchsia-500/40',
      tint: '#d946ef',
    },
  ];

  return (
    <main className="flex-1 overflow-y-auto p-6">
      <div className="flex items-end justify-between mb-8 animate-fade-up">
        <div>
          <h1 className="text-3xl font-bold text-white tracking-tight">
            {language === 'en' ? 'Welcome back' : 'Bon retour'}
            {user?.name ? (
              <>
                , <span className="text-gradient">{user.name.split(' ')[0]}</span>
              </>
            ) : null}
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            {language === 'en'
              ? "Here's what your AI agents have been up to this week."
              : 'Voici ce que vos agents IA ont accompli cette semaine.'}
          </p>
        </div>
        <button
          onClick={load}
          disabled={loading}
          className="btn-ghost px-4 py-2 text-sm"
        >
          <RefreshCcw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
          {t('refresh')}
        </button>
      </div>

      {error && (
        <div className="mb-4 rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-sm text-rose-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
        {callMetrics.map((metric, i) => (
          <div
            key={metric.label}
            className="group relative overflow-hidden glass-card glass-card-hover p-6 animate-fade-up"
            style={{ animationDelay: `${i * 70}ms` }}
          >
            <div
              className="absolute -top-12 -right-12 h-36 w-36 rounded-full blur-3xl opacity-20 group-hover:opacity-40 transition-opacity duration-500 pointer-events-none"
              style={{ background: metric.tint }}
              aria-hidden="true"
            />
            <div className="relative flex items-center">
              <div
                className={`rounded-xl p-3 bg-gradient-to-br ${metric.gradient} shadow-lg ${metric.glow}`}
              >
                <metric.icon className="h-6 w-6 text-white" />
              </div>
              <div className="ml-4">
                <p className="text-sm font-medium text-slate-400">{metric.label}</p>
                <p className="text-3xl font-bold text-white tracking-tight">{metric.value}</p>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Plan usage (minute metering) */}
      {usage && (
        <div className="glass-card p-6 mb-8 animate-fade-up" style={{ animationDelay: '240ms' }}>
          <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center rounded-full bg-indigo-500/15 border border-indigo-400/25 px-3 py-1 text-sm font-medium text-indigo-300">
                {usage.plan}
                {usage.account_wide ? ` · ${en ? 'account-wide' : 'tout le compte'}` : ''}
              </span>
              <h2 className="text-base font-semibold text-white">
                {en ? 'AI minutes this month' : 'Minutes IA ce mois-ci'}
              </h2>
            </div>
            <div className="text-sm text-slate-400">
              {usage.unlimited ? (
                <>
                  <span className="font-semibold text-white">{usage.used_minutes}</span> min ·{' '}
                  {usage.calls} {en ? 'calls' : 'appels'} ·{' '}
                  <span className="text-emerald-300">{en ? 'unlimited' : 'illimité'}</span>
                </>
              ) : (
                <>
                  <span className="font-semibold text-white">{usage.used_minutes}</span>
                  {' / '}
                  {usage.included_minutes} min
                  {usage.overage_minutes > 0 ? (
                    <span className="ml-2 text-amber-300">
                      +{usage.overage_minutes} min{' '}
                      {usage.overage_cost > 0 &&
                        `(≈ $${usage.overage_cost} ${en ? 'overage' : 'dépassement'})`}
                    </span>
                  ) : (
                    <span className="ml-2 text-slate-500">
                      {usage.remaining_minutes} min {en ? 'left' : 'restantes'}
                    </span>
                  )}
                </>
              )}
            </div>
          </div>

          {!usage.unlimited && usage.percent_used !== null && (
            <div className="w-full bg-white/[0.07] rounded-full h-2.5 overflow-hidden">
              <div
                className={`h-2.5 rounded-full transition-all duration-700 ${
                  usage.percent_used >= 100
                    ? 'bg-gradient-to-r from-rose-500 to-red-500'
                    : usage.percent_used >= 80
                    ? 'bg-gradient-to-r from-amber-400 to-orange-500'
                    : 'bg-gradient-to-r from-indigo-500 to-fuchsia-500'
                }`}
                style={{ width: `${Math.min(100, usage.percent_used)}%` }}
              />
            </div>
          )}

          {usage.trial && !usage.blocked && usage.trial.days_left !== null && (
            <p className="mt-3 text-xs text-slate-500">
              {en
                ? `Free trial — ${usage.trial.days_left} day${usage.trial.days_left === 1 ? '' : 's'} left`
                : `Essai gratuit — ${usage.trial.days_left} jour${usage.trial.days_left === 1 ? '' : 's'} restant${usage.trial.days_left === 1 ? '' : 's'}`}
            </p>
          )}

          {usage.blocked && (
            <div className="mt-4 rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
              {usage.blocked_reason ||
                (en ? 'Calling is paused — upgrade your plan.' : 'Les appels sont suspendus — passez au forfait supérieur.')}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 glass-card animate-fade-up" style={{ animationDelay: '280ms' }}>
          <div className="px-6 py-4 border-b border-white/[0.07] flex items-center justify-between">
            <h2 className="text-lg font-semibold text-white">
              {language === 'en' ? 'Recent Calls' : 'Appels Récents'}
            </h2>
            <span className="live-dot" />
          </div>
          {recent.length === 0 ? (
            <div className="px-6 py-10 text-center text-sm text-slate-500">
              {language === 'en' ? 'No calls yet.' : 'Aucun appel pour le moment.'}
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {recent.map((call) => (
                <div
                  key={call.session_id}
                  className="px-6 py-4 flex items-center justify-between transition-colors hover:bg-white/[0.04]"
                >
                  <div>
                    <h3 className="text-sm font-medium text-white">
                      {call.contact_name || call.phone_number}
                    </h3>
                    <p className="text-sm text-slate-500">
                      {new Date(call.created_at * 1000).toLocaleString()}
                    </p>
                  </div>
                  <div className="flex items-center space-x-4">
                    <span className="text-sm text-slate-400 font-mono">
                      {formatDuration(call.duration_secs)}
                    </span>
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${statusStyle(call.status)}`}
                    >
                      {call.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="glass-card animate-fade-up" style={{ animationDelay: '350ms' }}>
          <div className="px-6 py-4 border-b border-white/[0.07]">
            <h2 className="text-lg font-semibold text-white">
              {language === 'en' ? 'This Week' : 'Cette Semaine'}
            </h2>
          </div>
          <div className="p-6 space-y-4">
            <div className="flex items-center justify-between">
              <span className="flex items-center text-sm text-slate-400">
                <PhoneIncoming className="h-4 w-4 mr-2 text-emerald-400" />
                {language === 'en' ? 'Inbound' : 'Entrants'}
              </span>
              <span className="text-lg font-bold text-white">
                {summary?.inbound_count ?? '—'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="flex items-center text-sm text-slate-400">
                <PhoneOutgoing className="h-4 w-4 mr-2 text-sky-400" />
                {language === 'en' ? 'Outbound' : 'Sortants'}
              </span>
              <span className="text-lg font-bold text-white">
                {summary?.outbound_count ?? '—'}
              </span>
            </div>
            <div className="h-px bg-gradient-to-r from-transparent via-white/15 to-transparent" />
            <div className="flex items-center justify-between">
              <span className="flex items-center text-sm text-slate-400">
                <UserCheck className="h-4 w-4 mr-2 text-indigo-400" />
                {language === 'en' ? 'Successful' : 'Réussis'}
              </span>
              <span className="text-lg font-bold text-emerald-400">
                {summary?.outcomes.success ?? '—'}
              </span>
            </div>

            {/* Success-rate ring */}
            {summary && (
              <div className="pt-4 flex flex-col items-center">
                <div className="relative h-28 w-28">
                  <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
                    <circle cx="50" cy="50" r="42" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="10" />
                    <circle
                      cx="50"
                      cy="50"
                      r="42"
                      fill="none"
                      stroke="url(#ringGradient)"
                      strokeWidth="10"
                      strokeLinecap="round"
                      strokeDasharray={`${(summary.success_rate / 100) * 263.9} 263.9`}
                      className="transition-all duration-1000 ease-out"
                    />
                    <defs>
                      <linearGradient id="ringGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="#818cf8" />
                        <stop offset="100%" stopColor="#e879f9" />
                      </linearGradient>
                    </defs>
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-xl font-bold text-white">{summary.success_rate}%</span>
                    <span className="text-[10px] uppercase tracking-wider text-slate-500">
                      {language === 'en' ? 'success' : 'succès'}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </main>
  );
};

export default Dashboard;
