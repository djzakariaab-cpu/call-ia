import React, { useEffect, useMemo, useState } from 'react';
import {
  UtensilsCrossed, CalendarDays, ShoppingBag, BookOpen, Settings2, Plus, Trash2,
  X, RefreshCw, Phone, Users as UsersIcon, Clock, Loader2, CheckCircle2, Truck, Package,
} from 'lucide-react';
import { api } from '../lib/api';
import { useLanguage } from '../contexts/LanguageContext';
import { useFeatures } from '../hooks/useFeatures';
import { browserTimezone } from '../lib/timezones';
import TimezoneInput from '../components/TimezoneInput';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAYS_FR = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
const RES_STATUSES = ['booked', 'confirmed', 'seated', 'completed', 'cancelled', 'no_show'];
const ORDER_STATUSES = ['new', 'preparing', 'ready', 'completed', 'cancelled'];

const statusCls = (s: string) =>
  ({
    booked: 'bg-indigo-500/15 text-indigo-300 border-indigo-400/30',
    confirmed: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
    seated: 'bg-sky-500/15 text-sky-300 border-sky-400/30',
    completed: 'bg-slate-500/15 text-slate-300 border-slate-400/20',
    cancelled: 'bg-rose-500/15 text-rose-300 border-rose-400/30',
    no_show: 'bg-rose-500/15 text-rose-300 border-rose-400/30',
    new: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
    preparing: 'bg-indigo-500/15 text-indigo-300 border-indigo-400/30',
    ready: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
  } as Record<string, string>)[s] || 'bg-white/5 text-slate-300 border-white/10';

const fmtTime = (ts: number) =>
  ts ? new Date(ts * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—';
const fmtDate = (ts: number) => (ts ? new Date(ts * 1000).toLocaleDateString() : '');

const Restaurant = () => {
  const { language } = useLanguage();
  const en = language === 'en';
  const { usage } = useFeatures();
  const [tab, setTab] = useState<'reservations' | 'orders' | 'menu' | 'settings'>('reservations');

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="p-6">
        <div className="flex justify-between items-start mb-6">
          <div>
            <h1 className="text-2xl font-bold text-white flex items-center">
              <UtensilsCrossed className="h-6 w-6 mr-2 text-indigo-300" /> Restaurant
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              {en
                ? 'Table reservations and orders taken by your AI on inbound calls.'
                : 'Réservations et commandes prises par votre IA lors des appels entrants.'}
            </p>
          </div>
          {usage && (
            <div className="glass-card px-4 py-2.5 text-right">
              <p className="text-[11px] uppercase tracking-wide text-slate-500">
                {en ? 'Inbound this month' : 'Entrant ce mois'}
              </p>
              <p className="text-lg font-bold text-white">
                {usage.inbound_minutes ?? 0} <span className="text-xs font-normal text-slate-500">min</span>
                <span className="ml-2 text-xs font-normal text-slate-500">· {usage.inbound_calls ?? 0} {en ? 'calls' : 'appels'}</span>
              </p>
            </div>
          )}
        </div>

        <div className="flex gap-2 mb-6 border-b border-white/10 overflow-x-auto">
          {([
            ['reservations', CalendarDays, en ? 'Reservations' : 'Réservations'],
            ['orders', ShoppingBag, en ? 'Orders' : 'Commandes'],
            ['menu', BookOpen, 'Menu'],
            ['settings', Settings2, en ? 'Settings' : 'Réglages'],
          ] as const).map(([id, Icon, label]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`flex items-center flex-shrink-0 whitespace-nowrap px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors ${
                tab === id ? 'border-indigo-400 text-white' : 'border-transparent text-slate-400 hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4 mr-2" />
              {label}
            </button>
          ))}
        </div>

        {tab === 'reservations' && <Reservations en={en} />}
        {tab === 'orders' && <Orders en={en} />}
        {tab === 'menu' && <Menu en={en} />}
        {tab === 'settings' && <RestaurantSettings en={en} />}
      </div>
    </div>
  );
};

/* ------------------------------ Reservations ------------------------------ */

const Reservations = ({ en }: { en: boolean }) => {
  const [list, setList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showBook, setShowBook] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      setList((await api.listReservations(Date.now() / 1000 - 7 * 86400)).reservations || []);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    load();
  }, []);

  const setStatus = async (r: any, status: string) => {
    setList((xs) => xs.map((x) => (x.id === r.id ? { ...x, status } : x)));
    try {
      await api.updateReservation(r.id, { status });
    } catch {
      load();
    }
  };

  const groups = useMemo(() => {
    const g: Record<string, any[]> = {};
    for (const r of list) (g[fmtDate(r.start_ts)] ||= []).push(r);
    return g;
  }, [list]);

  return (
    <div>
      <div className="flex justify-end gap-2 mb-4">
        <button onClick={load} className="flex items-center px-3 py-2 bg-white/5 border border-white/10 text-slate-300 rounded-lg hover:bg-white/10 text-sm">
          <RefreshCw className="h-4 w-4 mr-2" /> {en ? 'Refresh' : 'Actualiser'}
        </button>
        <button onClick={() => setShowBook(true)} className="btn-primary px-4 py-2 text-sm">
          <Plus className="h-4 w-4 mr-2" /> {en ? 'New reservation' : 'Nouvelle réservation'}
        </button>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-indigo-400" /></div>
      ) : list.length === 0 ? (
        <div className="glass-card p-12 text-center text-slate-400">
          <CalendarDays className="h-10 w-10 mx-auto mb-3 text-slate-600" />
          {en ? 'No reservations yet.' : 'Aucune réservation.'}
        </div>
      ) : (
        <div className="space-y-6">
          {Object.entries(groups).map(([date, rs]) => (
            <div key={date}>
              <p className="text-xs uppercase tracking-wide text-slate-500 mb-2">{date}</p>
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {rs.map((r) => (
                  <div key={r.id} className="glass-card p-4">
                    <div className="flex items-start justify-between mb-2">
                      <div>
                        <p className="text-white font-semibold flex items-center">
                          <Clock className="h-4 w-4 mr-1.5 text-indigo-300" />{fmtTime(r.start_ts)}
                        </p>
                        <p className="text-sm text-slate-300 mt-0.5 flex items-center">
                          <UsersIcon className="h-3.5 w-3.5 mr-1.5 text-slate-500" />
                          {r.party_size} {en ? 'guests' : 'pers.'}
                          {r.seating_pref && <span className="ml-2 text-xs text-slate-500">· {r.seating_pref}</span>}
                        </p>
                      </div>
                      <span className="text-[10px] px-2 py-0.5 rounded-full border bg-white/5 text-slate-400 border-white/10">{r.source}</span>
                    </div>
                    <div className="text-sm text-slate-400 space-y-0.5 mb-2">
                      {r.contact_name && <p>{r.contact_name}</p>}
                      {r.contact_phone && <p className="flex items-center text-xs"><Phone className="h-3 w-3 mr-1.5" />{r.contact_phone}</p>}
                      {r.special_requests && <p className="text-xs text-amber-200/80">“{r.special_requests}”</p>}
                    </div>
                    <select value={r.status} onChange={(e) => setStatus(r, e.target.value)}
                      className={`text-xs font-medium px-2 py-1 rounded-md border bg-transparent outline-none cursor-pointer ${statusCls(r.status)}`}>
                      {RES_STATUSES.map((s) => <option key={s} value={s} className="bg-[#10162e] text-white">{s}</option>)}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {showBook && <ReserveModal en={en} onClose={() => setShowBook(false)} onBooked={load} />}
    </div>
  );
};

const ReserveModal = ({ en, onClose, onBooked }: { en: boolean; onClose: () => void; onBooked: () => void }) => {
  const [date, setDate] = useState('');
  const [party, setParty] = useState(2);
  const [slots, setSlots] = useState<{ start_ts: number; label: string }[]>([]);
  const [slotTs, setSlotTs] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [seating, setSeating] = useState('');
  const [requests, setRequests] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!date) return;
    setSlots([]); setSlotTs(null);
    api.getRestaurantAvailability(date, party).then((r) => setSlots(r.slots || []));
  }, [date, party]);

  const book = async () => {
    if (slotTs == null) return;
    setBusy(true); setError('');
    try {
      await api.createReservation({
        start_ts: slotTs, party_size: party, contact_name: name, contact_phone: phone,
        seating_pref: seating, special_requests: requests,
      });
      onBooked(); onClose();
    } catch (e: any) {
      setError(e.message || 'Failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-start justify-center overflow-y-auto py-8">
      <div className="glass-modal w-full max-w-lg m-4 p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-white">{en ? 'New reservation' : 'Nouvelle réservation'}</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-white"><X className="h-5 w-5" /></button>
        </div>
        <div className="space-y-3">
          <div className="flex gap-2">
            <div className="flex-1">
              <label className="block text-xs text-slate-400 mb-1">{en ? 'Date' : 'Date'}</label>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="input-glass text-sm" />
            </div>
            <div className="w-32">
              <label className="block text-xs text-slate-400 mb-1">{en ? 'Guests' : 'Personnes'}</label>
              <input type="number" min={1} value={party} onChange={(e) => setParty(Number(e.target.value))} className="input-glass text-sm" />
            </div>
          </div>
          {date && (
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">{en ? 'Available times' : 'Heures disponibles'}</label>
              {slots.length === 0 ? (
                <p className="text-xs text-slate-500">{en ? 'No tables that day.' : 'Aucune table ce jour-là.'}</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {slots.map((s) => (
                    <button key={s.start_ts} onClick={() => setSlotTs(s.start_ts)}
                      className={`px-2.5 py-1 text-xs rounded-lg border ${slotTs === s.start_ts ? 'border-indigo-400/60 bg-indigo-500/20 text-white' : 'border-white/10 text-slate-300 hover:bg-white/5'}`}>
                      {s.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={en ? 'Name' : 'Nom'} className="input-glass text-sm" />
          <div className="flex gap-2">
            <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={en ? 'Phone' : 'Téléphone'} className="input-glass text-sm flex-1" />
            <input value={seating} onChange={(e) => setSeating(e.target.value)} placeholder={en ? 'Seating pref.' : 'Préférence'} className="input-glass text-sm flex-1" />
          </div>
          <input value={requests} onChange={(e) => setRequests(e.target.value)} placeholder={en ? 'Special requests' : 'Demandes spéciales'} className="input-glass text-sm" />
          {error && <p className="text-sm text-rose-300">{error}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <button onClick={onClose} className="px-4 py-2 rounded-xl border border-white/15 text-sm text-slate-200 hover:bg-white/10">{en ? 'Cancel' : 'Annuler'}</button>
            <button onClick={book} disabled={busy || slotTs == null} className="btn-primary px-5 py-2 text-sm">{busy ? '…' : en ? 'Book' : 'Réserver'}</button>
          </div>
        </div>
      </div>
    </div>
  );
};

/* --------------------------------- Orders --------------------------------- */

const Orders = ({ en }: { en: boolean }) => {
  const [list, setList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      setList((await api.listOrders()).orders || []);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    load();
  }, []);

  const setStatus = async (o: any, status: string) => {
    setList((xs) => xs.map((x) => (x.id === o.id ? { ...x, status } : x)));
    try {
      await api.updateOrder(o.id, { status });
    } catch {
      load();
    }
  };

  return (
    <div>
      <div className="flex justify-end mb-4">
        <button onClick={load} className="flex items-center px-3 py-2 bg-white/5 border border-white/10 text-slate-300 rounded-lg hover:bg-white/10 text-sm">
          <RefreshCw className="h-4 w-4 mr-2" /> {en ? 'Refresh' : 'Actualiser'}
        </button>
      </div>
      {loading ? (
        <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-indigo-400" /></div>
      ) : list.length === 0 ? (
        <div className="glass-card p-12 text-center text-slate-400">
          <ShoppingBag className="h-10 w-10 mx-auto mb-3 text-slate-600" />
          {en ? 'No orders yet.' : 'Aucune commande.'}
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {list.map((o) => (
            <div key={o.id} className="glass-card p-4">
              <div className="flex items-start justify-between mb-2">
                <span className="flex items-center text-sm text-slate-200">
                  {o.fulfillment === 'delivery' ? <Truck className="h-4 w-4 mr-1.5 text-indigo-300" /> : <Package className="h-4 w-4 mr-1.5 text-indigo-300" />}
                  {o.fulfillment === 'delivery' ? (en ? 'Delivery' : 'Livraison') : (en ? 'Pickup' : 'À emporter')}
                </span>
                <span className="text-white font-semibold">{(o.total || 0).toFixed(2)}$</span>
              </div>
              <div className="text-sm text-slate-300 mb-2">
                {(o.items || []).map((it: any, i: number) => (
                  <p key={i}>{it.qty ? `${it.qty}× ` : ''}{it.name}</p>
                ))}
                {o.notes && !(o.items || []).length && <p>{o.notes}</p>}
              </div>
              <div className="text-xs text-slate-500 space-y-0.5 mb-2">
                {o.requested_time_ts && <p>{en ? 'For' : 'Pour'} {fmtTime(o.requested_time_ts)}</p>}
                {o.contact_name && <p>{o.contact_name}</p>}
                {o.contact_phone && <p className="flex items-center"><Phone className="h-3 w-3 mr-1.5" />{o.contact_phone}</p>}
                {o.fulfillment === 'delivery' && o.address && <p>{o.address}</p>}
              </div>
              <select value={o.status} onChange={(e) => setStatus(o, e.target.value)}
                className={`text-xs font-medium px-2 py-1 rounded-md border bg-transparent outline-none cursor-pointer ${statusCls(o.status)}`}>
                {ORDER_STATUSES.map((s) => <option key={s} value={s} className="bg-[#10162e] text-white">{s}</option>)}
              </select>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

/* ---------------------------------- Menu ---------------------------------- */

const Menu = ({ en }: { en: boolean }) => {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<any>({ category: '', name: '', price: '', description: '' });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      setItems((await api.listMenu()).menu || []);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    load();
  }, []);

  const save = async () => {
    if (!form.name.trim()) return;
    setBusy(true);
    try {
      const data = { ...form, price: parseFloat(form.price) || 0 };
      if (editingId) await api.updateMenuItem(editingId, data);
      else await api.createMenuItem(data);
      setForm({ category: '', name: '', price: '', description: '' });
      setEditingId(null);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const grouped = useMemo(() => {
    const g: Record<string, any[]> = {};
    for (const it of items) (g[it.category || 'Général'] ||= []).push(it);
    return g;
  }, [items]);

  return (
    <div className="max-w-3xl">
      <div className="glass-card p-4 mb-5">
        <p className="text-sm font-medium text-slate-300 mb-3">
          {editingId ? (en ? 'Edit item' : 'Modifier l’article') : en ? 'Add menu item' : 'Ajouter au menu'}
        </p>
        <div className="flex gap-2 mb-2">
          <input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder={en ? 'Category' : 'Catégorie'} className="input-glass text-sm w-40" />
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={en ? 'Item name' : 'Nom du plat'} className="input-glass text-sm flex-1" />
          <input value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} placeholder="$" type="number" step="0.01" className="input-glass text-sm w-24" />
        </div>
        <div className="flex gap-2">
          <input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder={en ? 'Description (optional)' : 'Description (optionnel)'} className="input-glass text-sm flex-1" />
          <button onClick={save} disabled={busy || !form.name.trim()} className="btn-primary px-4 py-2 text-sm">
            <Plus className="h-4 w-4 mr-1" />{editingId ? (en ? 'Save' : 'Enregistrer') : en ? 'Add' : 'Ajouter'}
          </button>
          {editingId && (
            <button onClick={() => { setEditingId(null); setForm({ category: '', name: '', price: '', description: '' }); }} className="px-3 py-2 rounded-xl border border-white/15 text-sm text-slate-300">{en ? 'Cancel' : 'Annuler'}</button>
          )}
        </div>
        <p className="text-[11px] text-slate-500 mt-2">
          {en
            ? 'Tip: also upload your full menu to the agent’s knowledge base (Agents → Fine-tune → Knowledge) so it can answer questions and total orders.'
            : 'Astuce : téléversez aussi votre menu complet dans la base de connaissances de l’agent (Agents → Affiner → Connaissances) pour qu’il réponde et calcule les totaux.'}
        </p>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-indigo-400" /></div>
      ) : items.length === 0 ? (
        <div className="glass-card p-12 text-center text-slate-400">{en ? 'No menu items yet.' : 'Aucun article au menu.'}</div>
      ) : (
        <div className="space-y-5">
          {Object.entries(grouped).map(([cat, its]) => (
            <div key={cat}>
              <p className="text-xs uppercase tracking-wide text-slate-500 mb-2">{cat}</p>
              <div className="space-y-1.5">
                {its.map((it) => (
                  <div key={it.id} className="flex items-center justify-between glass-card px-4 py-2.5">
                    <div className="min-w-0">
                      <p className="text-white text-sm font-medium">{it.name} <span className="text-slate-400 font-normal">· {(it.price || 0).toFixed(2)}$</span></p>
                      {it.description && <p className="text-xs text-slate-500 truncate">{it.description}</p>}
                    </div>
                    <div className="flex gap-1.5 flex-shrink-0">
                      <button onClick={() => { setEditingId(it.id); setForm({ category: it.category || '', name: it.name, price: String(it.price ?? ''), description: it.description || '' }); }}
                        className="text-slate-400 hover:text-white text-xs px-2 py-1 rounded border border-white/10">{en ? 'Edit' : 'Modifier'}</button>
                      <button onClick={async () => { await api.deleteMenuItem(it.id); load(); }} className="text-rose-400 hover:text-rose-300"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

/* -------------------------------- Settings -------------------------------- */

const RestaurantSettings = ({ en }: { en: boolean }) => {
  const [s, setS] = useState<any>(null);
  const [hours, setHours] = useState<Record<string, { start: string; end: string }[]>>({});
  const [agents, setAgents] = useState<{ agent_id: string; name: string }[]>([]);
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    api.getRestaurantSettings().then((r) => {
      const tz = r.settings.timezone || browserTimezone();
      setS({ ...r.settings, timezone: tz });
      // First visit: save the browser's timezone so bookings match what is shown.
      if (!r.settings.timezone) api.updateRestaurantSettings({ timezone: tz }).catch(() => {});
      setHours(r.settings.hours || {});
    });
    api.listAgentsDetailed().then((r) => setAgents(r.agents || [])).catch(() => setAgents([]));
  }, []);

  const setField = (k: string, v: any) => setS((p: any) => ({ ...p, [k]: v }));
  const dayWindow = (d: number) => hours[String(d)]?.[0];
  const setDay = (d: number, win: { start: string; end: string } | null) =>
    setHours((h) => { const n = { ...h }; if (win) n[String(d)] = [win]; else delete n[String(d)]; return n; });

  const save = async () => {
    setBusy(true); setSaved(false);
    try {
      await api.updateRestaurantSettings({
        name: s.name, timezone: s.timezone, capacity: s.capacity, turn_minutes: s.turn_minutes,
        slot_minutes: s.slot_minutes, ordering_enabled: s.ordering_enabled,
        reservations_enabled: s.reservations_enabled, reminders_enabled: s.reminders_enabled,
        adapter: s.adapter, webhook_url: s.webhook_url, inbound_agent_id: s.inbound_agent_id || null, hours,
        ...(secret ? { webhook_secret: secret } : {}),
      });
      setSecret('');
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } finally {
      setBusy(false);
    }
  };

  if (!s) return <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-indigo-400" /></div>;
  const dayNames = en ? DAYS : DAYS_FR;

  return (
    <div className="max-w-2xl space-y-5">
      <div className="glass-card p-5 space-y-4">
        <div className="flex flex-wrap gap-3">
          <div className="flex-1">
            <label className="block text-xs text-slate-400 mb-1">{en ? 'Restaurant name' : 'Nom du restaurant'}</label>
            <input value={s.name || ''} onChange={(e) => setField('name', e.target.value)} className="input-glass text-sm" />
          </div>
          <div className="w-40">
            <label className="block text-xs text-slate-400 mb-1">{en ? 'Capacity (seats)' : 'Capacité (places)'}</label>
            <input type="number" value={s.capacity} onChange={(e) => setField('capacity', Number(e.target.value))} className="input-glass text-sm" />
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          <div className="flex-1">
            <label className="block text-xs text-slate-400 mb-1">{en ? 'Timezone' : 'Fuseau horaire'}</label>
            <TimezoneInput value={s.timezone || ''} onChange={(z) => setField('timezone', z)} />
          </div>
          <div className="w-32">
            <label className="block text-xs text-slate-400 mb-1">{en ? 'Slot (min)' : 'Créneau (min)'}</label>
            <input type="number" value={s.slot_minutes} onChange={(e) => setField('slot_minutes', Number(e.target.value))} className="input-glass text-sm" />
          </div>
          <div className="w-32">
            <label className="block text-xs text-slate-400 mb-1">{en ? 'Table hold (min)' : 'Table (min)'}</label>
            <input type="number" value={s.turn_minutes} onChange={(e) => setField('turn_minutes', Number(e.target.value))} className="input-glass text-sm" />
          </div>
        </div>
        <div className="flex gap-4">
          <label className="flex items-center text-sm text-slate-300 cursor-pointer">
            <input type="checkbox" checked={s.reservations_enabled} onChange={(e) => setField('reservations_enabled', e.target.checked)} className="mr-2 accent-indigo-500" />
            {en ? 'Reservations' : 'Réservations'}
          </label>
          <label className="flex items-center text-sm text-slate-300 cursor-pointer">
            <input type="checkbox" checked={s.ordering_enabled} onChange={(e) => setField('ordering_enabled', e.target.checked)} className="mr-2 accent-indigo-500" />
            {en ? 'Online orders' : 'Commandes'}
          </label>
          <label className="flex items-center text-sm text-slate-300 cursor-pointer">
            <input type="checkbox" checked={s.reminders_enabled} onChange={(e) => setField('reminders_enabled', e.target.checked)} className="mr-2 accent-indigo-500" />
            {en ? 'Reminders (~24h)' : 'Rappels (~24h)'}
          </label>
        </div>

        <div>
          <label className="block text-xs text-slate-400 mb-2">{en ? 'Opening hours' : 'Heures d’ouverture'}</label>
          <div className="space-y-2">
            {dayNames.map((name, d) => {
              const win = dayWindow(d);
              return (
                <div key={d} className="flex items-center gap-3">
                  <label className="flex items-center w-28 text-sm text-slate-300 cursor-pointer">
                    <input type="checkbox" checked={!!win} onChange={(e) => setDay(d, e.target.checked ? { start: '11:00', end: '22:00' } : null)} className="mr-2 accent-indigo-500" />
                    {name}
                  </label>
                  {win ? (
                    <div className="flex items-center gap-2">
                      <input type="time" value={win.start} onChange={(e) => setDay(d, { ...win, start: e.target.value })} className="input-glass text-sm py-1 w-36 min-w-[8.5rem]" />
                      <span className="text-slate-500">→</span>
                      <input type="time" value={win.end} onChange={(e) => setDay(d, { ...win, end: e.target.value })} className="input-glass text-sm py-1 w-36 min-w-[8.5rem]" />
                    </div>
                  ) : <span className="text-xs text-slate-600">{en ? 'Closed' : 'Fermé'}</span>}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Integration */}
      <div className="glass-card p-5 space-y-3">
        <p className="text-sm font-medium text-slate-300">{en ? 'Integration' : 'Intégration'}</p>
        <p className="text-[11px] text-slate-500">
          {en
            ? 'New reservations & orders are pushed to your system as signed webhook events. Point the URL at your POS, OpenTable/Toast via their API, or a bridge like Zapier/Make.'
            : 'Les nouvelles réservations et commandes sont envoyées à votre système via des webhooks signés. Pointez l’URL vers votre caisse, OpenTable/Toast (via leur API) ou un pont comme Zapier/Make.'}
        </p>
        <div className="flex gap-2">
          <select value={s.adapter} onChange={(e) => setField('adapter', e.target.value)} className="input-glass text-sm w-40">
            {(s.adapters || ['webhook']).map((a: string) => <option key={a} value={a} className="bg-[#10162e]">{a}</option>)}
          </select>
          <input value={s.webhook_url || ''} onChange={(e) => setField('webhook_url', e.target.value)} placeholder="https://your-system.com/webhook" className="input-glass text-sm flex-1" />
        </div>
        <input value={secret} onChange={(e) => setSecret(e.target.value)} type="password"
          placeholder={s.webhook_secret_set ? (en ? 'Signing secret (set — leave blank to keep)' : 'Secret de signature (défini — vide pour garder)') : (en ? 'Signing secret (optional)' : 'Secret de signature (optionnel)')}
          className="input-glass text-sm" />
      </div>

      {/* Agent */}
      <div className="glass-card p-5 space-y-2">
        <label className="block text-xs text-slate-400">{en ? 'AI restaurant agent' : 'Agent restaurant IA'}</label>
        <select value={s.inbound_agent_id || ''} onChange={(e) => setField('inbound_agent_id', e.target.value)} className="input-glass text-sm">
          <option value="" className="bg-[#10162e]">{en ? '— None —' : '— Aucun —'}</option>
          {agents.map((a) => <option key={a.agent_id} value={a.agent_id} className="bg-[#10162e]">{a.name}</option>)}
        </select>
        <p className="text-[11px] text-slate-500">
          {en
            ? 'This agent gets the reservation + order tools for inbound calls.'
            : 'Cet agent reçoit les outils de réservation et de commande pour les appels entrants.'}
        </p>
      </div>

      <div className="flex items-center gap-3">
        <button onClick={save} disabled={busy} className="btn-primary px-5 py-2 text-sm">{busy ? '…' : en ? 'Save' : 'Enregistrer'}</button>
        {saved && <span className="text-sm text-emerald-300 flex items-center"><CheckCircle2 className="h-4 w-4 mr-1.5" />{en ? 'Saved' : 'Enregistré'}</span>}
      </div>
    </div>
  );
};

export default Restaurant;
