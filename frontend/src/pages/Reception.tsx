import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarCheck, Clock, Plus, Trash2, X, RefreshCw, Phone, Mail, Video,
  MapPin, CheckCircle2, Loader2, CalendarDays, Wrench, Settings2,
} from 'lucide-react';
import { api } from '../lib/api';
import { useLanguage } from '../contexts/LanguageContext';
import { useFeatures } from '../hooks/useFeatures';
import { browserTimezone } from '../lib/timezones';
import TimezoneInput from '../components/TimezoneInput';

interface Service {
  id: string;
  name: string;
  description?: string;
  duration_mins: number;
  price?: string;
  mode: string;
  location?: string;
  confirm_channel: string;
  confirm_template?: string;
  active: boolean;
}
interface Appt {
  id: string;
  service_id: string;
  service_name?: string;
  contact_name?: string;
  contact_phone?: string;
  contact_email?: string;
  start_ts: number;
  end_ts: number;
  status: string;
  source: string;
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAYS_FR = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
const APPT_STATUSES = ['booked', 'confirmed', 'completed', 'cancelled', 'no_show'];

const statusCls = (s: string) =>
  ({
    booked: 'bg-indigo-500/15 text-indigo-300 border-indigo-400/30',
    confirmed: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
    completed: 'bg-sky-500/15 text-sky-300 border-sky-400/30',
    cancelled: 'bg-slate-500/15 text-slate-400 border-slate-400/20',
    no_show: 'bg-rose-500/15 text-rose-300 border-rose-400/30',
  } as Record<string, string>)[s] || 'bg-white/5 text-slate-300 border-white/10';

const modeIcon = (m: string) =>
  m === 'video' ? Video : m === 'in_person' ? MapPin : Phone;

const Reception = () => {
  const { language } = useLanguage();
  const en = language === 'en';
  const { usage } = useFeatures();
  const [tab, setTab] = useState<'appointments' | 'services' | 'hours'>('appointments');

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="p-6">
        <div className="flex justify-between items-center mb-6">
          <div>
            <h1 className="text-2xl font-bold text-white flex items-center">
              <CalendarCheck className="h-6 w-6 mr-2 text-indigo-300" />
              {en ? 'Reception' : 'Réception'}
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              {en
                ? 'Appointments booked by your AI receptionist on inbound calls.'
                : 'Rendez-vous pris par votre réceptionniste IA lors des appels entrants.'}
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
            ['appointments', CalendarDays, en ? 'Appointments' : 'Rendez-vous'],
            ['services', Wrench, en ? 'Services' : 'Services'],
            ['hours', Settings2, en ? 'Hours & settings' : 'Horaires'],
          ] as const).map(([id, Icon, label]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`flex items-center flex-shrink-0 whitespace-nowrap px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors ${
                tab === id
                  ? 'border-indigo-400 text-white'
                  : 'border-transparent text-slate-400 hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4 mr-2" />
              {label}
            </button>
          ))}
        </div>

        {tab === 'appointments' && <Appointments en={en} />}
        {tab === 'services' && <Services en={en} />}
        {tab === 'hours' && <Hours en={en} />}
      </div>
    </div>
  );
};

/* ------------------------------- Appointments ----------------------------- */

const Appointments = ({ en }: { en: boolean }) => {
  const [appts, setAppts] = useState<Appt[]>([]);
  const [loading, setLoading] = useState(true);
  const [showBook, setShowBook] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const now = Date.now() / 1000;
      const res = await api.listAppointments(now - 7 * 86400);
      setAppts(res.appointments || []);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    load();
  }, []);

  const setStatus = async (a: Appt, status: string) => {
    setAppts((xs) => xs.map((x) => (x.id === a.id ? { ...x, status } : x)));
    try {
      await api.updateAppointment(a.id, { status });
    } catch {
      load();
    }
  };

  const groups = useMemo(() => {
    const g: Record<string, Appt[]> = {};
    for (const a of appts) {
      const key = new Date(a.start_ts * 1000).toLocaleDateString();
      (g[key] ||= []).push(a);
    }
    return g;
  }, [appts]);

  const fmtTime = (ts: number) =>
    new Date(ts * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  return (
    <div>
      <div className="flex justify-end gap-2 mb-4">
        <button
          onClick={load}
          className="flex items-center px-3 py-2 bg-white/5 border border-white/10 text-slate-300 rounded-lg hover:bg-white/10 text-sm"
        >
          <RefreshCw className="h-4 w-4 mr-2" /> {en ? 'Refresh' : 'Actualiser'}
        </button>
        <button onClick={() => setShowBook(true)} className="btn-primary px-4 py-2 text-sm">
          <Plus className="h-4 w-4 mr-2" /> {en ? 'New appointment' : 'Nouveau rendez-vous'}
        </button>
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-8 w-8 animate-spin text-indigo-400" />
        </div>
      ) : appts.length === 0 ? (
        <div className="glass-card p-12 text-center text-slate-400">
          <CalendarCheck className="h-10 w-10 mx-auto mb-3 text-slate-600" />
          {en
            ? 'No appointments yet. They appear here when the AI receptionist books one.'
            : 'Aucun rendez-vous. Ils apparaissent ici quand la réceptionniste IA en réserve un.'}
        </div>
      ) : (
        <div className="space-y-6">
          {Object.entries(groups).map(([date, list]) => (
            <div key={date}>
              <p className="text-xs uppercase tracking-wide text-slate-500 mb-2">{date}</p>
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {list.map((a) => (
                  <div key={a.id} className="glass-card p-4">
                    <div className="flex items-start justify-between mb-2">
                      <div>
                        <p className="text-white font-semibold flex items-center">
                          <Clock className="h-4 w-4 mr-1.5 text-indigo-300" />
                          {fmtTime(a.start_ts)}
                        </p>
                        <p className="text-sm text-slate-300 mt-0.5">{a.service_name || '—'}</p>
                      </div>
                      <span className="text-[10px] px-2 py-0.5 rounded-full border bg-white/5 text-slate-400 border-white/10">
                        {a.source}
                      </span>
                    </div>
                    <div className="text-sm text-slate-400 space-y-0.5 mb-3">
                      {a.contact_name && <p>{a.contact_name}</p>}
                      {a.contact_phone && (
                        <p className="flex items-center text-xs">
                          <Phone className="h-3 w-3 mr-1.5" /> {a.contact_phone}
                        </p>
                      )}
                      {a.contact_email && (
                        <p className="flex items-center text-xs">
                          <Mail className="h-3 w-3 mr-1.5" /> {a.contact_email}
                        </p>
                      )}
                    </div>
                    <select
                      value={a.status}
                      onChange={(e) => setStatus(a, e.target.value)}
                      className={`text-xs font-medium px-2 py-1 rounded-md border bg-transparent outline-none cursor-pointer ${statusCls(
                        a.status
                      )}`}
                    >
                      {APPT_STATUSES.map((s) => (
                        <option key={s} value={s} className="bg-[#10162e] text-white">
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {showBook && <BookModal en={en} onClose={() => setShowBook(false)} onBooked={load} />}
    </div>
  );
};

const BookModal = ({ en, onClose, onBooked }: { en: boolean; onClose: () => void; onBooked: () => void }) => {
  const [services, setServices] = useState<Service[]>([]);
  const [serviceId, setServiceId] = useState('');
  const [date, setDate] = useState('');
  const [slots, setSlots] = useState<{ start_ts: number; label: string }[]>([]);
  const [slotTs, setSlotTs] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api.listServices(true).then((r) => {
      setServices(r.services || []);
      if (r.services?.[0]) setServiceId(r.services[0].id);
    });
  }, []);

  useEffect(() => {
    if (!serviceId || !date) return;
    setSlots([]);
    setSlotTs(null);
    api.getAvailability(serviceId, date).then((r) => setSlots(r.slots || []));
  }, [serviceId, date]);

  const book = async () => {
    if (!serviceId || slotTs == null) return;
    setBusy(true);
    setError('');
    try {
      await api.createAppointment({
        service_id: serviceId,
        start_ts: slotTs,
        contact_name: name,
        contact_email: email,
        contact_phone: phone,
      });
      onBooked();
      onClose();
    } catch (e: any) {
      setError(e.message || 'Booking failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-start justify-center overflow-y-auto py-8">
      <div className="glass-modal w-full max-w-lg m-4 p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-white">
            {en ? 'New appointment' : 'Nouveau rendez-vous'}
          </h2>
          <button onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        {services.length === 0 ? (
          <p className="text-sm text-slate-400">
            {en
              ? 'Create a service first (Services tab).'
              : 'Créez d’abord un service (onglet Services).'}
          </p>
        ) : (
          <div className="space-y-3">
            <label className="block text-xs text-slate-400">{en ? 'Service' : 'Service'}</label>
            <select
              value={serviceId}
              onChange={(e) => setServiceId(e.target.value)}
              className="input-glass text-sm"
            >
              {services.map((s) => (
                <option key={s.id} value={s.id} className="bg-[#10162e]">
                  {s.name} · {s.duration_mins} min
                </option>
              ))}
            </select>

            <label className="block text-xs text-slate-400">{en ? 'Date' : 'Date'}</label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="input-glass text-sm"
            />

            {date && (
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">
                  {en ? 'Available slots' : 'Créneaux disponibles'}
                </label>
                {slots.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    {en ? 'No free slots that day.' : 'Aucun créneau ce jour-là.'}
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {slots.map((s) => (
                      <button
                        key={s.start_ts}
                        onClick={() => setSlotTs(s.start_ts)}
                        className={`px-2.5 py-1 text-xs rounded-lg border ${
                          slotTs === s.start_ts
                            ? 'border-indigo-400/60 bg-indigo-500/20 text-white'
                            : 'border-white/10 text-slate-300 hover:bg-white/5'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={en ? 'Contact name' : 'Nom du contact'}
              className="input-glass text-sm"
            />
            <div className="flex gap-2">
              <input
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={en ? 'Email' : 'E-mail'}
                className="input-glass text-sm flex-1"
              />
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder={en ? 'Phone' : 'Téléphone'}
                className="input-glass text-sm flex-1"
              />
            </div>

            {error && <p className="text-sm text-rose-300">{error}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <button onClick={onClose} className="px-4 py-2 rounded-xl border border-white/15 text-sm text-slate-200 hover:bg-white/10">
                {en ? 'Cancel' : 'Annuler'}
              </button>
              <button onClick={book} disabled={busy || slotTs == null} className="btn-primary px-5 py-2 text-sm">
                {busy ? (en ? 'Booking…' : 'Réservation…') : en ? 'Book' : 'Réserver'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

/* --------------------------------- Services ------------------------------- */

const EMPTY_SERVICE = {
  name: '', description: '', duration_mins: 30, price: '', mode: 'phone',
  location: '', confirm_channel: 'email', confirm_template: '',
};

const Services = ({ en }: { en: boolean }) => {
  const [services, setServices] = useState<Service[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<any>(EMPTY_SERVICE);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      setServices((await api.listServices()).services || []);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    load();
  }, []);

  const openNew = () => {
    setForm(EMPTY_SERVICE);
    setEditingId(null);
    setShowForm(true);
  };
  const openEdit = (s: Service) => {
    setForm({ ...EMPTY_SERVICE, ...s });
    setEditingId(s.id);
    setShowForm(true);
  };

  const save = async () => {
    if (!form.name.trim()) return;
    setBusy(true);
    try {
      if (editingId) await api.updateService(editingId, form);
      else await api.createService(form);
      setShowForm(false);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const remove = async (s: Service) => {
    if (!window.confirm(en ? `Delete "${s.name}"?` : `Supprimer « ${s.name} » ?`)) return;
    await api.deleteService(s.id);
    load();
  };

  const toggleActive = async (s: Service) => {
    await api.updateService(s.id, { active: !s.active });
    load();
  };

  return (
    <div>
      <div className="flex justify-end mb-4">
        <button onClick={openNew} className="btn-primary px-4 py-2 text-sm">
          <Plus className="h-4 w-4 mr-2" /> {en ? 'Add service' : 'Ajouter un service'}
        </button>
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-8 w-8 animate-spin text-indigo-400" />
        </div>
      ) : services.length === 0 ? (
        <div className="glass-card p-12 text-center text-slate-400">
          {en ? 'No services yet. Add what callers can book.' : 'Aucun service. Ajoutez ce que les clients peuvent réserver.'}
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {services.map((s) => {
            const Icon = modeIcon(s.mode);
            return (
              <div key={s.id} className={`glass-card p-4 ${s.active ? '' : 'opacity-60'}`}>
                <div className="flex items-start justify-between mb-2">
                  <p className="text-white font-semibold">{s.name}</p>
                  <div className="flex gap-1.5">
                    <button onClick={() => openEdit(s)} className="text-slate-400 hover:text-white text-xs px-2 py-1 rounded border border-white/10">
                      {en ? 'Edit' : 'Modifier'}
                    </button>
                    <button onClick={() => remove(s)} className="text-rose-400 hover:text-rose-300">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 text-[11px] text-slate-400 mb-2">
                  <span className="px-2 py-0.5 rounded bg-white/5 border border-white/10 flex items-center">
                    <Clock className="h-3 w-3 mr-1" />{s.duration_mins} min
                  </span>
                  <span className="px-2 py-0.5 rounded bg-white/5 border border-white/10 flex items-center">
                    <Icon className="h-3 w-3 mr-1" />{s.mode}
                  </span>
                  {s.price && <span className="px-2 py-0.5 rounded bg-white/5 border border-white/10">{s.price}</span>}
                  <span className="px-2 py-0.5 rounded bg-white/5 border border-white/10">
                    {en ? 'confirm:' : 'confirm:'} {s.confirm_channel}
                  </span>
                </div>
                <button
                  onClick={() => toggleActive(s)}
                  className={`text-xs ${s.active ? 'text-emerald-300' : 'text-slate-500'}`}
                >
                  {s.active ? (en ? '● Active' : '● Actif') : en ? '○ Inactive' : '○ Inactif'}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {showForm && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-start justify-center overflow-y-auto py-8">
          <div className="glass-modal w-full max-w-lg m-4 p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-white">
                {editingId ? (en ? 'Edit service' : 'Modifier le service') : en ? 'New service' : 'Nouveau service'}
              </h2>
              <button onClick={() => setShowForm(false)} className="text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-3">
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder={en ? 'Service name (e.g. Consultation)' : 'Nom (ex. Consultation)'}
                className="input-glass text-sm"
              />
              <div className="flex gap-2">
                <input
                  type="number"
                  value={form.duration_mins}
                  onChange={(e) => setForm({ ...form, duration_mins: Number(e.target.value) })}
                  placeholder={en ? 'Duration (min)' : 'Durée (min)'}
                  className="input-glass text-sm flex-1"
                />
                <input
                  value={form.price}
                  onChange={(e) => setForm({ ...form, price: e.target.value })}
                  placeholder={en ? 'Price (optional)' : 'Prix (optionnel)'}
                  className="input-glass text-sm flex-1"
                />
              </div>
              <div className="flex gap-2">
                <select value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })} className="input-glass text-sm flex-1">
                  <option value="phone" className="bg-[#10162e]">{en ? 'Phone' : 'Téléphone'}</option>
                  <option value="in_person" className="bg-[#10162e]">{en ? 'In person' : 'En personne'}</option>
                  <option value="video" className="bg-[#10162e]">{en ? 'Video' : 'Vidéo'}</option>
                </select>
                <select value={form.confirm_channel} onChange={(e) => setForm({ ...form, confirm_channel: e.target.value })} className="input-glass text-sm flex-1">
                  <option value="email" className="bg-[#10162e]">{en ? 'Email confirm' : 'Confirm. e-mail'}</option>
                  <option value="sms" className="bg-[#10162e]">{en ? 'SMS confirm' : 'Confirm. SMS'}</option>
                  <option value="both" className="bg-[#10162e]">{en ? 'Email + SMS' : 'E-mail + SMS'}</option>
                  <option value="none" className="bg-[#10162e]">{en ? 'No confirmation' : 'Aucune'}</option>
                </select>
              </div>
              <input
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                placeholder={en ? 'Location / link (for in-person or video)' : 'Lieu / lien (en personne ou vidéo)'}
                className="input-glass text-sm"
              />
              <textarea
                value={form.confirm_template}
                onChange={(e) => setForm({ ...form, confirm_template: e.target.value })}
                rows={2}
                placeholder={
                  en
                    ? 'Confirmation message. Use {name} {service} {date} {time} {location}.'
                    : 'Message de confirmation. Variables : {name} {service} {date} {time} {location}.'
                }
                className="input-glass text-sm"
              />
              <div className="flex justify-end gap-2 pt-1">
                <button onClick={() => setShowForm(false)} className="px-4 py-2 rounded-xl border border-white/15 text-sm text-slate-200 hover:bg-white/10">
                  {en ? 'Cancel' : 'Annuler'}
                </button>
                <button onClick={save} disabled={busy || !form.name.trim()} className="btn-primary px-5 py-2 text-sm">
                  {busy ? '…' : en ? 'Save' : 'Enregistrer'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* ---------------------------------- Hours --------------------------------- */

const Hours = ({ en }: { en: boolean }) => {
  const [tz, setTz] = useState(browserTimezone);
  const [slotMin, setSlotMin] = useState(30);
  const [hours, setHours] = useState<Record<string, { start: string; end: string }[]>>({});
  const [agentId, setAgentId] = useState('');
  const [agents, setAgents] = useState<{ agent_id: string; name: string }[]>([]);
  const [googleConfigured, setGoogleConfigured] = useState(false);
  const [googleConnected, setGoogleConnected] = useState(false);
  const [reminders, setReminders] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  const loadSettings = () =>
    api.getReceptionSettings().then((r) => {
      const s = r.settings;
      setTz(s.timezone || browserTimezone());
      // First visit: save the browser's timezone so bookings match what is shown.
      if (!s.timezone) api.updateReceptionSettings({ timezone: browserTimezone() }).catch(() => {});
      setSlotMin(s.slot_minutes || 30);
      setHours(s.hours || {});
      setAgentId(s.inbound_agent_id || '');
      setGoogleConfigured(!!s.google_configured);
      setGoogleConnected(!!s.google_connected);
      setReminders(!!s.reminders_enabled);
      setLoading(false);
    });

  useEffect(() => {
    loadSettings();
    api
      .listAgentsDetailed()
      .then((r) => setAgents(r.agents || []))
      .catch(() => setAgents([]));
  }, []);

  const dayWindow = (d: number) => hours[String(d)]?.[0];
  const setDay = (d: number, win: { start: string; end: string } | null) => {
    setHours((h) => {
      const next = { ...h };
      if (win) next[String(d)] = [win];
      else delete next[String(d)];
      return next;
    });
  };

  const save = async () => {
    setBusy(true);
    setSaved(false);
    try {
      await api.updateReceptionSettings({
        timezone: tz,
        slot_minutes: slotMin,
        hours,
        inbound_agent_id: agentId || null,
        reminders_enabled: reminders,
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } finally {
      setBusy(false);
    }
  };

  const connectGoogle = async () => {
    try {
      const r = await api.googleConnectUrl();
      if (r.url) window.location.href = r.url;
    } catch (e) {
      console.error(e);
    }
  };
  const disconnectGoogle = async () => {
    await api.googleDisconnect();
    setGoogleConnected(false);
  };

  if (loading)
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="h-8 w-8 animate-spin text-indigo-400" />
      </div>
    );

  const dayNames = en ? DAYS : DAYS_FR;

  return (
    <div className="max-w-2xl">
      <div className="glass-card p-5 space-y-4">
        <div>
          <label className="block text-xs text-slate-400 mb-1">
            {en ? 'AI receptionist agent' : 'Agent réceptionniste IA'}
          </label>
          <select value={agentId} onChange={(e) => setAgentId(e.target.value)} className="input-glass text-sm">
            <option value="" className="bg-[#10162e]">
              {en ? '— None (no inbound booking) —' : '— Aucun (pas de réservation entrante) —'}
            </option>
            {agents.map((a) => (
              <option key={a.agent_id} value={a.agent_id} className="bg-[#10162e]">
                {a.name}
              </option>
            ))}
          </select>
          <p className="text-[11px] text-slate-500 mt-1">
            {en
              ? 'This agent gets the booking tools so it can check availability and book appointments on inbound calls.'
              : 'Cet agent reçoit les outils de réservation pour vérifier les disponibilités et prendre des rendez-vous lors des appels entrants.'}
          </p>
        </div>

        {googleConfigured && (
          <div className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] p-3">
            <div className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-indigo-300" />
              <div>
                <p className="text-sm text-slate-200">{en ? 'Google Calendar' : 'Google Agenda'}</p>
                <p className="text-[11px] text-slate-500">
                  {googleConnected
                    ? en
                      ? 'Connected — appointments mirror to your calendar.'
                      : 'Connecté — les rendez-vous sont copiés dans votre agenda.'
                    : en
                    ? 'Mirror booked appointments into your Google Calendar.'
                    : 'Copiez les rendez-vous dans votre Google Agenda.'}
                </p>
              </div>
            </div>
            {googleConnected ? (
              <button
                onClick={disconnectGoogle}
                className="text-xs px-3 py-1.5 rounded-lg border border-rose-400/30 text-rose-300 hover:bg-rose-500/10"
              >
                {en ? 'Disconnect' : 'Déconnecter'}
              </button>
            ) : (
              <button
                onClick={connectGoogle}
                className="text-xs px-3 py-1.5 rounded-lg border border-indigo-400/40 text-indigo-300 hover:bg-indigo-500/10"
              >
                {en ? 'Connect' : 'Connecter'}
              </button>
            )}
          </div>
        )}

        <div className="flex flex-wrap gap-3">
          <div className="flex-1">
            <label className="block text-xs text-slate-400 mb-1">{en ? 'Timezone' : 'Fuseau horaire'}</label>
            <TimezoneInput value={tz} onChange={setTz} />
          </div>
          <div className="w-40">
            <label className="block text-xs text-slate-400 mb-1">{en ? 'Slot size (min)' : 'Créneau (min)'}</label>
            <input type="number" value={slotMin} onChange={(e) => setSlotMin(Number(e.target.value))} className="input-glass text-sm" />
          </div>
        </div>

        <label className="flex items-start gap-2 text-sm text-slate-300 cursor-pointer">
          <input type="checkbox" checked={reminders} onChange={(e) => setReminders(e.target.checked)} className="mt-0.5 accent-indigo-500" />
          <span>
            {en ? 'Send appointment reminders (~24h before)' : 'Envoyer des rappels (~24h avant)'}
            <span className="block text-[11px] text-slate-500">
              {en
                ? 'Emails/texts the client a reminder using the service’s confirmation channel.'
                : 'Envoie au client un rappel via le canal de confirmation du service.'}
            </span>
          </span>
        </label>

        <div>
          <label className="block text-xs text-slate-400 mb-2">{en ? 'Business hours' : 'Heures d’ouverture'}</label>
          <div className="space-y-2">
            {dayNames.map((name, d) => {
              const win = dayWindow(d);
              return (
                <div key={d} className="flex items-center gap-3">
                  <label className="flex items-center w-28 text-sm text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={!!win}
                      onChange={(e) => setDay(d, e.target.checked ? { start: '09:00', end: '17:00' } : null)}
                      className="mr-2 accent-indigo-500"
                    />
                    {name}
                  </label>
                  {win ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="time"
                        value={win.start}
                        onChange={(e) => setDay(d, { ...win, start: e.target.value })}
                        className="input-glass text-sm py-1 w-36 min-w-[8.5rem]"
                      />
                      <span className="text-slate-500">→</span>
                      <input
                        type="time"
                        value={win.end}
                        onChange={(e) => setDay(d, { ...win, end: e.target.value })}
                        className="input-glass text-sm py-1 w-36 min-w-[8.5rem]"
                      />
                    </div>
                  ) : (
                    <span className="text-xs text-slate-600">{en ? 'Closed' : 'Fermé'}</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-3 pt-2">
          <button onClick={save} disabled={busy} className="btn-primary px-5 py-2 text-sm">
            {busy ? '…' : en ? 'Save' : 'Enregistrer'}
          </button>
          {saved && (
            <span className="text-sm text-emerald-300 flex items-center">
              <CheckCircle2 className="h-4 w-4 mr-1.5" /> {en ? 'Saved' : 'Enregistré'}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};

export default Reception;
