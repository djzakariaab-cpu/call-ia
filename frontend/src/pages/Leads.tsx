import React, { useEffect, useMemo, useState } from 'react';
import {
  Inbox, Phone, Mail, MapPin, Clock, Banknote, ArrowRightLeft,
  CheckCircle2, Search, RefreshCw, FileText, Trash2, X, Eye, History,
  PhoneCall, Trash,
} from 'lucide-react';
import { api } from '../lib/api';
import LazyRecording from '../components/LazyRecording';

interface CallRow {
  session_id: string;
  created_at: number;
  duration_secs: number | null;
  status: string;
  direction: string;
  call_successful: string | null;
  summary: string | null;
  agent_id: string | null;
  has_recording: boolean;
  is_source: boolean;
}

interface Lead {
  id: string;
  session_id: string;
  contact_name: string;
  phone_number: string;
  service_interest: string | null;
  intent: string | null;
  qualified: boolean;
  budget: string | null;
  callback_time: string | null;
  client_email: string | null;
  region: string | null;
  notes: string | null;
  summary: string | null;
  status: string;
  transferred: boolean;
  created_at: number;
  calls?: CallRow[];
}

const STATUSES = ['new', 'contacted', 'won', 'lost'] as const;
const FILTERS = ['all', 'new', 'contacted', 'won', 'lost'] as const;

const intentBadge = (intent: string | null) => {
  switch (intent) {
    case 'interested':
      return { label: 'Interested', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/25' };
    case 'callback':
      return { label: 'Callback', cls: 'bg-amber-500/15 text-amber-300 border-amber-400/25' };
    case 'not_interested':
      return { label: 'Not interested', cls: 'bg-slate-500/15 text-slate-300 border-slate-400/20' };
    case 'do_not_call':
      return { label: 'Do not call', cls: 'bg-rose-500/15 text-rose-300 border-rose-400/25' };
    default:
      return { label: '—', cls: 'bg-white/5 text-slate-400 border-white/10' };
  }
};

const statusCls = (s: string) =>
  ({
    new: 'bg-indigo-500/15 text-indigo-300 border-indigo-400/30',
    contacted: 'bg-sky-500/15 text-sky-300 border-sky-400/30',
    won: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
    lost: 'bg-slate-500/15 text-slate-300 border-slate-400/20',
  } as Record<string, string>)[s] || 'bg-white/5 text-slate-300 border-white/10';

const fmt = (ts: number) => (ts ? new Date(ts * 1000).toLocaleString() : '');

const fmtDuration = (secs: number | null) => {
  if (!secs) return '0:00';
  const m = Math.floor(secs / 60);
  const s = Math.round(secs % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
};

const Leads = () => {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Lead | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [clearing, setClearing] = useState(false);

  const fetchLeads = async () => {
    setLoading(true);
    try {
      const res = await api.listLeads();
      setLeads(res.leads || []);
    } catch (err) {
      console.error('Error fetching leads:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLeads();
  }, []);

  const openDetail = async (lead: Lead) => {
    setSelected(lead);
    setDetailLoading(true);
    try {
      const res = await api.getLead(lead.id);
      if (res.lead) setSelected(res.lead);
    } catch (err) {
      console.error('Error loading lead detail:', err);
    } finally {
      setDetailLoading(false);
    }
  };

  const setStatus = async (lead: Lead, status: string) => {
    const prev = lead.status;
    setLeads((ls) => ls.map((l) => (l.id === lead.id ? { ...l, status } : l)));
    setSelected((s) => (s && s.id === lead.id ? { ...s, status } : s));
    try {
      await api.updateLead(lead.id, { status });
    } catch (err) {
      console.error('Error updating lead:', err);
      setLeads((ls) => ls.map((l) => (l.id === lead.id ? { ...l, status: prev } : l)));
    }
  };

  const removeLead = async (lead: Lead) => {
    if (!window.confirm(`Delete the lead for ${lead.contact_name || lead.phone_number}?`)) return;
    const snapshot = leads;
    setLeads((ls) => ls.filter((l) => l.id !== lead.id));
    if (selected?.id === lead.id) setSelected(null);
    try {
      await api.deleteLead(lead.id);
    } catch (err) {
      console.error('Error deleting lead:', err);
      setLeads(snapshot); // restore on failure
    }
  };

  const clearTreated = async () => {
    const treated = leads.filter((l) => l.status !== 'new').length;
    if (treated === 0) return;
    if (
      !window.confirm(
        `Clear ${treated} treated lead${treated > 1 ? 's' : ''} (contacted / won / lost)? ` +
          `Pending "new" leads are kept. This can't be undone.`
      )
    )
      return;
    setClearing(true);
    try {
      await api.clearLeads(); // defaults to contacted/won/lost
      await fetchLeads();
    } catch (err) {
      console.error('Error clearing leads:', err);
    } finally {
      setClearing(false);
    }
  };

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: leads.length };
    for (const s of STATUSES) c[s] = leads.filter((l) => l.status === s).length;
    return c;
  }, [leads]);

  const treatedCount = counts.contacted + counts.won + counts.lost;

  const visible = leads.filter((l) => {
    if (filter !== 'all' && l.status !== filter) return false;
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return (
      (l.contact_name || '').toLowerCase().includes(q) ||
      (l.phone_number || '').includes(query) ||
      (l.client_email || '').toLowerCase().includes(q) ||
      (l.service_interest || '').toLowerCase().includes(q) ||
      (l.notes || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="p-6">
        <div className="flex justify-between items-center mb-6">
          <div>
            <h1 className="text-2xl font-bold text-white flex items-center">
              <Inbox className="h-6 w-6 mr-2 text-indigo-300" /> Leads
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Client needs captured from your AI calls — follow up, transfer, or close.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={clearTreated}
              disabled={treatedCount === 0 || clearing}
              title="Delete contacted / won / lost leads, keep pending ones"
              className="flex items-center px-3 py-2 bg-rose-500/10 border border-rose-400/30 text-rose-300 rounded-lg hover:bg-rose-500/20 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Trash className="h-4 w-4 mr-2" />
              {clearing ? 'Clearing…' : `Clear treated${treatedCount ? ` (${treatedCount})` : ''}`}
            </button>
            <button
              onClick={fetchLeads}
              className="flex items-center px-3 py-2 bg-white/5 border border-white/10 text-slate-300 rounded-lg hover:bg-white/10"
            >
              <RefreshCw className="h-4 w-4 mr-2" /> Refresh
            </button>
          </div>
        </div>

        {/* Filters + search */}
        <div className="flex flex-wrap items-center gap-2 mb-5">
          {FILTERS.map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium border capitalize ${
                filter === f
                  ? 'bg-gradient-to-r from-indigo-500 to-violet-500 text-white border-transparent'
                  : 'bg-white/5 text-slate-400 border-white/10 hover:text-white'
              }`}
            >
              {f === 'new' ? 'pending' : f} <span className="ml-1 opacity-70">{counts[f] ?? 0}</span>
            </button>
          ))}
          <div className="relative ml-auto">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, phone, email, need…"
              className="pl-9 pr-3 py-2 rounded-lg bg-white/5 border border-white/10 text-sm text-slate-200 placeholder-slate-500 outline-none focus:border-indigo-400/60"
            />
          </div>
        </div>

        {/* List */}
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-400" />
          </div>
        ) : visible.length === 0 ? (
          <div className="glass-card p-12 text-center text-slate-400">
            <Inbox className="h-10 w-10 mx-auto mb-3 text-slate-600" />
            No leads here. They appear automatically when a call captures a client need.
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {visible.map((lead) => {
              const badge = intentBadge(lead.intent);
              return (
                <div key={lead.id} className="glass-card glass-card-hover p-5 flex flex-col group">
                  <div className="flex items-start justify-between mb-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-white truncate">
                        {lead.contact_name || lead.phone_number}
                      </p>
                      <a
                        href={`tel:${lead.phone_number}`}
                        className="text-xs text-slate-500 hover:text-indigo-300 flex items-center mt-0.5 w-fit"
                      >
                        <Phone className="h-3 w-3 mr-1" /> {lead.phone_number}
                      </a>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <span className={`text-[11px] px-2 py-0.5 rounded-full border ${badge.cls}`}>
                        {badge.label}
                      </span>
                      {lead.transferred && (
                        <span className="text-[11px] px-2 py-0.5 rounded-full border bg-violet-500/15 text-violet-300 border-violet-400/25 flex items-center">
                          <ArrowRightLeft className="h-3 w-3 mr-1" /> Transferred
                        </span>
                      )}
                    </div>
                  </div>

                  {lead.service_interest && (
                    <div className="flex flex-wrap gap-1.5 mb-3">
                      {lead.service_interest.split(',').map((s, i) => (
                        <span
                          key={i}
                          className="text-[11px] px-2 py-0.5 rounded-md bg-indigo-500/10 text-indigo-200 border border-indigo-400/20"
                        >
                          {s.trim()}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="space-y-1.5 text-sm text-slate-300 mb-3">
                    {lead.callback_time && (
                      <p className="flex items-center">
                        <Clock className="h-3.5 w-3.5 mr-2 text-amber-400/80" />
                        <span className="text-amber-200/90">{lead.callback_time}</span>
                      </p>
                    )}
                    {lead.client_email && (
                      <a
                        href={`mailto:${lead.client_email}`}
                        className="flex items-center truncate hover:text-indigo-300"
                      >
                        <Mail className="h-3.5 w-3.5 mr-2 text-slate-500" />
                        {lead.client_email}
                      </a>
                    )}
                    {lead.budget && (
                      <p className="flex items-center"><Banknote className="h-3.5 w-3.5 mr-2 text-slate-500" />{lead.budget}</p>
                    )}
                    {lead.region && (
                      <p className="flex items-center"><MapPin className="h-3.5 w-3.5 mr-2 text-slate-500" />{lead.region}</p>
                    )}
                  </div>

                  {(lead.notes || lead.summary) && (
                    <p className="text-xs text-slate-400 bg-white/[0.03] border border-white/[0.06] rounded-lg p-2.5 mb-3 flex">
                      <FileText className="h-3.5 w-3.5 mr-2 mt-0.5 flex-shrink-0 text-slate-500" />
                      <span className="line-clamp-3">{lead.notes || lead.summary}</span>
                    </p>
                  )}

                  <div className="mt-auto flex items-center justify-between pt-2 border-t border-white/[0.06]">
                    <span className="text-[11px] text-slate-600">{fmt(lead.created_at)}</span>
                    <div className="flex items-center gap-1.5">
                      {lead.qualified && <CheckCircle2 className="h-4 w-4 text-emerald-400" />}
                      <button
                        onClick={() => openDetail(lead)}
                        title="View details & call history"
                        className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-white/10"
                      >
                        <Eye className="h-4 w-4" />
                      </button>
                      <button
                        onClick={() => removeLead(lead)}
                        title="Delete lead"
                        className="p-1.5 rounded-md text-slate-500 hover:text-rose-300 hover:bg-rose-500/10"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                      <select
                        value={lead.status}
                        onChange={(e) => setStatus(lead, e.target.value)}
                        className={`text-xs font-medium px-2 py-1 rounded-md border bg-transparent outline-none cursor-pointer ${statusCls(lead.status)}`}
                      >
                        {STATUSES.map((s) => (
                          <option key={s} value={s} className="bg-[#10162e] text-white capitalize">
                            {s === 'new' ? 'pending' : s}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Detail modal */}
      {selected && (
        <LeadDetailModal
          lead={selected}
          loading={detailLoading}
          onClose={() => setSelected(null)}
          onStatus={(status) => setStatus(selected, status)}
          onDelete={() => removeLead(selected)}
        />
      )}
    </div>
  );
};

const successBadge = (s: string | null) => {
  if (s === 'success') return { label: 'Success', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/25' };
  if (s === 'failure') return { label: 'Failed', cls: 'bg-rose-500/15 text-rose-300 border-rose-400/25' };
  return { label: '—', cls: 'bg-white/5 text-slate-400 border-white/10' };
};

interface ModalProps {
  lead: Lead;
  loading: boolean;
  onClose: () => void;
  onStatus: (status: string) => void;
  onDelete: () => void;
}

const LeadDetailModal = ({ lead, loading, onClose, onStatus, onDelete }: ModalProps) => {
  const badge = intentBadge(lead.intent);
  const calls = lead.calls || [];

  const Field = ({ icon: Icon, label, value, href }: any) =>
    value ? (
      <div className="flex items-start gap-2.5">
        <Icon className="h-4 w-4 mt-0.5 text-slate-500 flex-shrink-0" />
        <div className="min-w-0">
          <p className="text-[11px] uppercase tracking-wide text-slate-500">{label}</p>
          {href ? (
            <a href={href} className="text-sm text-indigo-300 hover:text-indigo-200 break-words">{value}</a>
          ) : (
            <p className="text-sm text-slate-200 break-words">{value}</p>
          )}
        </div>
      </div>
    ) : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="glass-modal w-full max-w-2xl max-h-[88vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 p-5 border-b border-white/10 bg-[#0d1228]/95 backdrop-blur-xl">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-white truncate">
              {lead.contact_name || lead.phone_number}
            </h2>
            <div className="flex items-center flex-wrap gap-2 mt-1.5">
              <span className={`text-[11px] px-2 py-0.5 rounded-full border ${badge.cls}`}>{badge.label}</span>
              {lead.qualified && (
                <span className="text-[11px] px-2 py-0.5 rounded-full border bg-emerald-500/15 text-emerald-300 border-emerald-400/25 flex items-center">
                  <CheckCircle2 className="h-3 w-3 mr-1" /> Qualified
                </span>
              )}
              {lead.transferred && (
                <span className="text-[11px] px-2 py-0.5 rounded-full border bg-violet-500/15 text-violet-300 border-violet-400/25 flex items-center">
                  <ArrowRightLeft className="h-3 w-3 mr-1" /> Transferred
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <select
              value={lead.status}
              onChange={(e) => onStatus(e.target.value)}
              className={`text-xs font-medium px-2 py-1.5 rounded-md border bg-transparent outline-none cursor-pointer ${statusCls(lead.status)}`}
            >
              {STATUSES.map((s) => (
                <option key={s} value={s} className="bg-[#10162e] text-white capitalize">
                  {s === 'new' ? 'pending' : s}
                </option>
              ))}
            </select>
            <button onClick={onClose} className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-white/10">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5">
          {/* Contact + need fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field icon={Phone} label="Phone" value={lead.phone_number} href={`tel:${lead.phone_number}`} />
            <Field icon={Mail} label="Email" value={lead.client_email} href={lead.client_email ? `mailto:${lead.client_email}` : undefined} />
            <Field icon={Clock} label="Callback time" value={lead.callback_time} />
            <Field icon={Banknote} label="Budget" value={lead.budget} />
            <Field icon={MapPin} label="Region" value={lead.region} />
            <Field icon={FileText} label="Services" value={lead.service_interest} />
          </div>

          {(lead.notes || lead.summary) && (
            <div className="space-y-3">
              {lead.notes && (
                <div>
                  <p className="text-[11px] uppercase tracking-wide text-slate-500 mb-1">Notes</p>
                  <p className="text-sm text-slate-300 bg-white/[0.03] border border-white/[0.06] rounded-lg p-3">{lead.notes}</p>
                </div>
              )}
              {lead.summary && lead.summary !== lead.notes && (
                <div>
                  <p className="text-[11px] uppercase tracking-wide text-slate-500 mb-1">Call summary</p>
                  <p className="text-sm text-slate-300 bg-white/[0.03] border border-white/[0.06] rounded-lg p-3">{lead.summary}</p>
                </div>
              )}
            </div>
          )}

          {/* Call history */}
          <div>
            <p className="text-sm font-semibold text-white flex items-center mb-2">
              <History className="h-4 w-4 mr-2 text-indigo-300" /> Call history
              {calls.length > 0 && <span className="ml-2 text-xs text-slate-500">{calls.length}</span>}
            </p>
            {loading ? (
              <div className="flex justify-center py-6">
                <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-indigo-400" />
              </div>
            ) : calls.length === 0 ? (
              <p className="text-sm text-slate-500 py-2">No calls recorded for this number.</p>
            ) : (
              <div className="space-y-2.5">
                {calls.map((c) => {
                  const sb = successBadge(c.call_successful);
                  return (
                    <div key={c.session_id} className="rounded-lg border border-white/[0.08] bg-white/[0.02] p-3">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 text-sm text-slate-300">
                          <PhoneCall className="h-3.5 w-3.5 text-slate-500" />
                          <span>{fmt(c.created_at)}</span>
                          {c.is_source && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-400/20">
                              source
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-slate-500 capitalize">{c.direction}</span>
                          <span className="text-xs text-slate-400">{fmtDuration(c.duration_secs)}</span>
                          <span className={`text-[11px] px-2 py-0.5 rounded-full border ${sb.cls}`}>{sb.label}</span>
                        </div>
                      </div>
                      {c.summary && <p className="text-xs text-slate-400 mt-2 line-clamp-2">{c.summary}</p>}
                      {c.has_recording && (
                        <LazyRecording url={api.audioUrl(c.session_id)} />
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between p-4 border-t border-white/10">
          <span className="text-[11px] text-slate-600">Captured {fmt(lead.created_at)}</span>
          <button
            onClick={onDelete}
            className="flex items-center px-3 py-1.5 text-sm text-rose-300 hover:bg-rose-500/10 rounded-lg border border-rose-400/30"
          >
            <Trash2 className="h-4 w-4 mr-2" /> Delete lead
          </button>
        </div>
      </div>
    </div>
  );
};

export default Leads;
