import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Gauge, CalendarCheck, UtensilsCrossed, Phone, Clock, Users as UsersIcon,
  ShoppingBag, ArrowRight, Loader2, CalendarDays,
} from 'lucide-react';
import { api } from '../lib/api';
import { useLanguage } from '../contexts/LanguageContext';
import { useFeatures } from '../hooks/useFeatures';

const fmtTime = (ts: number) =>
  ts ? new Date(ts * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—';

const isToday = (ts: number) => {
  if (!ts) return false;
  const d = new Date(ts * 1000);
  const n = new Date();
  return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
};

const InboundHome = () => {
  const { language } = useLanguage();
  const en = language === 'en';
  const navigate = useNavigate();
  const { usage } = useFeatures();

  const [appointments, setAppointments] = useState<any[]>([]);
  const [reservations, setReservations] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const now = Date.now() / 1000;
    const weekAhead = now + 7 * 86400;
    Promise.allSettled([
      api.listAppointments(now - 3600, weekAhead),
      api.listReservations(now - 3600, weekAhead),
      api.listOrders(),
    ])
      .then(([a, r, o]) => {
        if (a.status === 'fulfilled') setAppointments(a.value.appointments || []);
        if (r.status === 'fulfilled') setReservations(r.value.reservations || []);
        if (o.status === 'fulfilled') setOrders(o.value.orders || []);
      })
      .finally(() => setLoading(false));
  }, []);

  // Merged "today" timeline: appointments + reservations, sorted by time.
  const todayTimeline = useMemo(() => {
    const items = [
      ...appointments
        .filter((a) => isToday(a.start_ts) && a.status !== 'cancelled')
        .map((a) => ({ kind: 'appt', ts: a.start_ts, title: a.service_name || (en ? 'Appointment' : 'Rendez-vous'), who: a.contact_name, meta: null })),
      ...reservations
        .filter((r) => isToday(r.start_ts) && r.status !== 'cancelled')
        .map((r) => ({ kind: 'resv', ts: r.start_ts, title: en ? 'Table' : 'Table', who: r.contact_name, meta: `${r.party_size} ${en ? 'guests' : 'pers.'}` })),
    ];
    return items.sort((x, y) => x.ts - y.ts);
  }, [appointments, reservations, en]);

  const upcomingAppts = appointments.filter((a) => a.start_ts >= Date.now() / 1000 && a.status !== 'cancelled').length;
  const upcomingResv = reservations.filter((r) => r.start_ts >= Date.now() / 1000 && r.status !== 'cancelled').length;
  const newOrders = orders.filter((o) => ['new', 'preparing'].includes(o.status)).length;
  const recentOrders = orders.slice(0, 5);

  const stats = [
    { label: en ? 'Inbound minutes' : 'Minutes entrantes', value: usage?.inbound_minutes ?? 0, sub: `${usage?.inbound_calls ?? 0} ${en ? 'calls this month' : 'appels ce mois'}`, icon: Phone },
    { label: en ? 'Upcoming appointments' : 'Rendez-vous à venir', value: upcomingAppts, sub: en ? 'next 7 days' : '7 prochains jours', icon: CalendarCheck },
    { label: en ? 'Upcoming reservations' : 'Réservations à venir', value: upcomingResv, sub: en ? 'next 7 days' : '7 prochains jours', icon: CalendarDays },
    { label: en ? 'Open orders' : 'Commandes ouvertes', value: newOrders, sub: en ? 'new / preparing' : 'nouvelles / en cours', icon: ShoppingBag },
  ];

  const quickLinks = [
    { label: en ? 'Reception' : 'Réception', desc: en ? 'Appointments & services' : 'Rendez-vous & services', icon: CalendarCheck, to: '/dashboard/reception' },
    { label: 'Restaurant', desc: en ? 'Reservations & orders' : 'Réservations & commandes', icon: UtensilsCrossed, to: '/dashboard/restaurant' },
    { label: en ? 'Inbound calls' : 'Appels entrants', desc: en ? 'Live call feed' : 'Flux des appels', icon: Phone, to: '/dashboard/inbound' },
  ];

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="p-6">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-white flex items-center">
            <Gauge className="h-6 w-6 mr-2 text-indigo-300" />
            {en ? 'Inbound overview' : 'Aperçu entrant'}
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            {en
              ? 'Everything your AI receptionist handled on inbound calls.'
              : 'Tout ce que votre réceptionniste IA a géré lors des appels entrants.'}
          </p>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
          {stats.map((s) => (
            <div key={s.label} className="glass-card p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs text-slate-500">{s.label}</p>
                <s.icon className="h-4 w-4 text-indigo-300/70" />
              </div>
              <p className="mt-1 text-2xl font-bold text-white">{s.value}</p>
              <p className="text-[11px] text-slate-500 mt-0.5">{s.sub}</p>
            </div>
          ))}
        </div>

        {loading ? (
          <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-indigo-400" /></div>
        ) : (
          <div className="grid gap-5 lg:grid-cols-3">
            {/* Today's schedule */}
            <div className="lg:col-span-2 glass-card p-5">
              <h2 className="text-sm font-semibold text-white flex items-center mb-3">
                <Clock className="h-4 w-4 mr-2 text-indigo-300" />
                {en ? "Today's schedule" : "Aujourd'hui"}
              </h2>
              {todayTimeline.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">
                  {en ? 'Nothing booked for today.' : 'Rien de prévu aujourd’hui.'}
                </p>
              ) : (
                <div className="space-y-2">
                  {todayTimeline.map((it, i) => (
                    <div key={i} className="flex items-center gap-3 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2">
                      <span className="text-sm font-semibold text-white w-14">{fmtTime(it.ts)}</span>
                      <span className={`h-7 w-7 rounded-lg flex items-center justify-center flex-shrink-0 ${it.kind === 'appt' ? 'bg-indigo-500/15 text-indigo-300' : 'bg-emerald-500/15 text-emerald-300'}`}>
                        {it.kind === 'appt' ? <CalendarCheck className="h-4 w-4" /> : <UtensilsCrossed className="h-4 w-4" />}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm text-slate-200 truncate">{it.title}{it.who ? ` — ${it.who}` : ''}</p>
                        {it.meta && <p className="text-xs text-slate-500 flex items-center"><UsersIcon className="h-3 w-3 mr-1" />{it.meta}</p>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Recent orders */}
            <div className="glass-card p-5">
              <h2 className="text-sm font-semibold text-white flex items-center mb-3">
                <ShoppingBag className="h-4 w-4 mr-2 text-indigo-300" />
                {en ? 'Recent orders' : 'Commandes récentes'}
              </h2>
              {recentOrders.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">
                  {en ? 'No orders yet.' : 'Aucune commande.'}
                </p>
              ) : (
                <div className="space-y-2">
                  {recentOrders.map((o) => (
                    <div key={o.id} className="flex items-center justify-between rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2">
                      <div className="min-w-0">
                        <p className="text-sm text-slate-200 truncate">
                          {(o.items || []).map((it: any) => `${it.qty ? it.qty + '× ' : ''}${it.name}`).join(', ') || o.notes || '—'}
                        </p>
                        <p className="text-[11px] text-slate-500">{o.fulfillment} · {o.status}</p>
                      </div>
                      <span className="text-sm font-semibold text-white flex-shrink-0">{(o.total || 0).toFixed(0)}$</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Quick links */}
        <div className="grid gap-3 sm:grid-cols-3 mt-5">
          {quickLinks.map((q) => (
            <button
              key={q.to}
              onClick={() => navigate(q.to)}
              className="glass-card glass-card-hover p-4 text-left flex items-center justify-between group"
            >
              <div className="flex items-center">
                <span className="h-10 w-10 rounded-xl bg-indigo-500/15 text-indigo-300 flex items-center justify-center mr-3">
                  <q.icon className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-white">{q.label}</p>
                  <p className="text-xs text-slate-500">{q.desc}</p>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 text-slate-500 group-hover:text-indigo-300 group-hover:translate-x-0.5 transition-all" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

export default InboundHome;
