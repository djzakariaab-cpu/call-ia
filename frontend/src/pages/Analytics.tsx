import { useState, useEffect } from 'react';
import { TrendingUp, Clock, Users, PhoneCall, RefreshCcw } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { api } from '../lib/api';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  Title,
  Tooltip,
  Legend,
  ArcElement,
} from 'chart.js';
import { Line, Bar, Doughnut } from 'react-chartjs-2';

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  Title,
  Tooltip,
  Legend,
  ArcElement
);

interface Summary {
  total_calls: number;
  inbound_count: number;
  outbound_count: number;
  avg_duration_secs: number;
  success_rate: number;
  active_agents: number;
  outcomes: { success: number; failure: number; unknown: number };
  by_day: { labels: string[]; inbound: number[]; outbound: number[] };
  by_hour: number[];
  by_agent: { name: string; count: number }[];
}

const RANGE_TO_DAYS: Record<string, number> = { '24h': 1, '7d': 7, '30d': 30, '90d': 90 };

const formatDuration = (secs: number) => {
  const m = Math.floor(secs / 60);
  const s = Math.round(secs % 60);
  return `${m}m ${s.toString().padStart(2, '0')}s`;
};

const Analytics = () => {
  const { t, language } = useLanguage();
  const [isLoading, setIsLoading] = useState(false);
  const [timeRange, setTimeRange] = useState('7d');
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState('');

  const refreshData = async () => {
    setIsLoading(true);
    try {
      const res = await api.analyticsSummary(RANGE_TO_DAYS[timeRange] || 7);
      setData(res as Summary);
      setError('');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    refreshData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeRange]);

  const metrics = [
    {
      label: t('totalCalls'),
      value: data ? String(data.total_calls) : '—',
      icon: PhoneCall,
      gradient: 'from-indigo-500 to-violet-500',
      tint: '#6366f1',
    },
    {
      label: t('avgHandleTime'),
      value: data ? formatDuration(data.avg_duration_secs) : '—',
      icon: Clock,
      gradient: 'from-sky-500 to-cyan-400',
      tint: '#0ea5e9',
    },
    {
      label: t('resolutionRate'),
      value: data ? `${data.success_rate}%` : '—',
      icon: TrendingUp,
      gradient: 'from-emerald-500 to-teal-400',
      tint: '#10b981',
    },
    {
      label: t('activeAgents'),
      value: data ? String(data.active_agents) : '—',
      icon: Users,
      gradient: 'from-fuchsia-500 to-pink-500',
      tint: '#d946ef',
    },
  ];

  const callVolumeData = {
    labels: data?.by_day.labels ?? [],
    datasets: [
      {
        label: t('inboundCalls'),
        data: data?.by_day.inbound ?? [],
        borderColor: 'rgb(99, 102, 241)',
        backgroundColor: 'rgba(99, 102, 241, 0.5)',
        tension: 0.4,
      },
      {
        label: t('outboundCalls'),
        data: data?.by_day.outbound ?? [],
        borderColor: 'rgb(14, 165, 233)',
        backgroundColor: 'rgba(14, 165, 233, 0.5)',
        tension: 0.4,
      },
    ],
  };

  const outcomeData = {
    labels: [
      language === 'en' ? 'Successful' : 'Réussis',
      language === 'en' ? 'Failed' : 'Échoués',
      language === 'en' ? 'Unknown' : 'Inconnus',
    ],
    datasets: [
      {
        data: data
          ? [data.outcomes.success, data.outcomes.failure, data.outcomes.unknown]
          : [0, 0, 0],
        backgroundColor: [
          'rgba(34, 197, 94, 0.8)',
          'rgba(239, 68, 68, 0.8)',
          'rgba(148, 163, 184, 0.8)',
        ],
        borderColor: ['rgb(34, 197, 94)', 'rgb(239, 68, 68)', 'rgb(148, 163, 184)'],
        borderWidth: 1,
      },
    ],
  };

  const peakHoursData = {
    labels: Array.from({ length: 24 }, (_, h) => `${h}:00`),
    datasets: [
      {
        label: t('callVolumeTrends'),
        data: data?.by_hour ?? [],
        backgroundColor: 'rgba(99, 102, 241, 0.8)',
      },
    ],
  };

  const agentPerformanceData = {
    labels: data?.by_agent.map((a) => a.name) ?? [],
    datasets: [
      {
        label: t('totalCalls'),
        data: data?.by_agent.map((a) => a.count) ?? [],
        backgroundColor: 'rgba(14, 165, 233, 0.8)',
      },
    ],
  };

  // Dark-theme chart defaults (legend / axes / gridlines).
  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { position: 'top' as const, labels: { color: '#94a3b8' } },
    },
    scales: {
      x: {
        ticks: { color: '#64748b' },
        grid: { color: 'rgba(255, 255, 255, 0.06)' },
      },
      y: {
        ticks: { color: '#64748b' },
        grid: { color: 'rgba(255, 255, 255, 0.06)' },
      },
    },
  };

  // Doughnut charts have no cartesian axes.
  const doughnutOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { position: 'top' as const, labels: { color: '#94a3b8' } },
    },
  };

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="flex justify-between items-center mb-6">
        <div>
          <h1 className="text-2xl font-bold text-white">
            {language === 'en' ? 'Analytics' : 'Analytiques'}
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            {language === 'en'
              ? 'Live metrics from your ElevenLabs calls'
              : 'Métriques en direct de vos appels ElevenLabs'}
          </p>
        </div>
        <div className="flex items-center space-x-4">
          <select
            value={timeRange}
            onChange={(e) => setTimeRange(e.target.value)}
            className="input-glass py-2 pl-3 pr-10 text-base [&>option]:bg-[#0d1228]"
          >
            <option value="24h">{t('lastDay')}</option>
            <option value="7d">{t('lastWeek')}</option>
            <option value="30d">{t('lastMonth')}</option>
            <option value="90d">{t('last3Months')}</option>
          </select>
          <button
            onClick={refreshData}
            disabled={isLoading}
            className={`flex items-center px-4 py-2 rounded-xl ${
              isLoading ? 'bg-white/10' : 'bg-gradient-to-r from-indigo-500 to-violet-500 shadow-lg shadow-indigo-500/30 hover:from-indigo-400 hover:to-violet-400'
            } text-white transition-colors duration-200`}
          >
            <RefreshCcw className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
            {t('refresh')}
          </button>
        </div>
      </div>

      {error && <div className="mb-4 text-sm text-rose-400">{error}</div>}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
        {metrics.map((metric) => (
          <div
            key={metric.label}
            className="group relative overflow-hidden glass-card glass-card-hover p-6"
          >
            <div
              className="absolute -top-12 -right-12 h-36 w-36 rounded-full blur-3xl opacity-20 group-hover:opacity-40 transition-opacity duration-500 pointer-events-none"
              style={{ background: metric.tint }}
              aria-hidden="true"
            />
            <div className="relative flex items-center">
              <div className={`rounded-xl p-3 bg-gradient-to-br ${metric.gradient} shadow-lg`}>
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-card p-6">
          <h2 className="text-lg font-medium text-white mb-4">{t('callVolumeTrends')}</h2>
          <div className="h-64">
            <Line data={callVolumeData} options={chartOptions} />
          </div>
        </div>

        <div className="glass-card p-6">
          <h2 className="text-lg font-medium text-white mb-4">
            {language === 'en' ? 'Call Outcomes' : 'Résultats des Appels'}
          </h2>
          <div className="h-64">
            <Doughnut data={outcomeData} options={doughnutOptions} />
          </div>
        </div>

        <div className="glass-card p-6">
          <h2 className="text-lg font-medium text-white mb-4">{t('peakHours')}</h2>
          <div className="h-64">
            <Bar data={peakHoursData} options={chartOptions} />
          </div>
        </div>

        <div className="glass-card p-6">
          <h2 className="text-lg font-medium text-white mb-4">{t('agentPerformance')}</h2>
          <div className="h-64">
            <Bar data={agentPerformanceData} options={chartOptions} />
          </div>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="glass-card p-6">
          <p className="text-sm font-medium text-slate-400">
            {language === 'en' ? 'Inbound' : 'Entrants'}
          </p>
          <p className="text-2xl font-semibold text-emerald-400">{data?.inbound_count ?? '—'}</p>
        </div>
        <div className="glass-card p-6">
          <p className="text-sm font-medium text-slate-400">
            {language === 'en' ? 'Outbound' : 'Sortants'}
          </p>
          <p className="text-2xl font-semibold text-sky-400">{data?.outbound_count ?? '—'}</p>
        </div>
        <div className="glass-card p-6">
          <p className="text-sm font-medium text-slate-400">
            {language === 'en' ? 'Successful Calls' : 'Appels Réussis'}
          </p>
          <p className="text-2xl font-semibold text-indigo-300">
            {data?.outcomes.success ?? '—'}
          </p>
        </div>
      </div>
    </div>
  );
};

export default Analytics;
