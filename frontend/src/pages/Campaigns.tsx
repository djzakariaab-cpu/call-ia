import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Megaphone,
  Plus,
  Play,
  Pause,
  XCircle,
  Trash2,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  CheckCircle,
  Lock,
} from 'lucide-react';
import Select from 'react-select';
import { useLanguage } from '../contexts/LanguageContext';
import AgentSelector from '../components/AgentSelector';
import { useFeatures } from '../hooks/useFeatures';
import { api } from '../lib/api';

interface Contact {
  id: string;
  first_name: string;
  last_name: string;
  phone_number: string;
}

interface CampaignProgress {
  total: number;
  pending: number;
  calling: number;
  completed: number;
  failed: number;
  canceled: number;
}

interface Campaign {
  id: string;
  name: string;
  agent_id: string | null;
  status: 'draft' | 'scheduled' | 'running' | 'paused' | 'completed' | 'canceled';
  max_concurrent: number;
  max_attempts: number;
  scheduled_at: number | null;
  created_at: number;
  progress: CampaignProgress;
  items?: CampaignItem[];
}

interface CampaignItem {
  id: string;
  contact_name: string;
  phone_number: string;
  status: string;
  attempts: number;
  last_error: string | null;
}

const STATUS_STYLES: Record<Campaign['status'], string> = {
  draft: 'bg-white/10 text-slate-200',
  scheduled: 'bg-sky-500/15 text-sky-300',
  running: 'bg-emerald-500/15 text-emerald-300',
  paused: 'bg-amber-500/15 text-amber-300',
  completed: 'bg-indigo-500/20 text-indigo-300',
  canceled: 'bg-rose-500/15 text-rose-300',
};

const ITEM_STATUS_STYLES: Record<string, string> = {
  pending: 'bg-white/10 text-slate-200',
  calling: 'bg-emerald-500/15 text-emerald-300',
  completed: 'bg-indigo-500/20 text-indigo-300',
  failed: 'bg-rose-500/15 text-rose-300',
  canceled: 'bg-white/10 text-slate-400',
};

const Campaigns = () => {
  const { language } = useLanguage();
  const en = language === 'en';

  const { features } = useFeatures();
  const campaignsLocked = features ? !features.campaigns : false;

  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [expandedItems, setExpandedItems] = useState<CampaignItem[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  // Create modal state.
  const [showModal, setShowModal] = useState(false);
  const [name, setName] = useState('');
  const [agentId, setAgentId] = useState<string | null>(null);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [selectedContactIds, setSelectedContactIds] = useState<string[]>([]);
  const [allContacts, setAllContacts] = useState(false);
  const [maxConcurrent, setMaxConcurrent] = useState(1);
  const [maxAttempts, setMaxAttempts] = useState(2);
  const [scheduledAt, setScheduledAt] = useState('');
  const [startNow, setStartNow] = useState(true);
  const [creating, setCreating] = useState(false);

  const flash = (type: 'ok' | 'error', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 6000);
  };

  const refresh = useCallback(async () => {
    try {
      const res = await api.listCampaigns();
      setCampaigns(res.campaigns || []);
    } catch (err: any) {
      flash('error', err.message || 'Failed to load campaigns');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Live-update while any campaign is running or about to run.
  const hasActive = campaigns.some((c) => ['running', 'scheduled'].includes(c.status));
  useEffect(() => {
    if (!hasActive) return;
    const interval = setInterval(refresh, 5000);
    return () => clearInterval(interval);
  }, [hasActive, refresh]);

  // Load per-contact rows when a campaign card is expanded (and keep them fresh).
  useEffect(() => {
    if (!expanded) return;
    let stale = false;
    const load = () =>
      api
        .getCampaign(expanded)
        .then((res) => !stale && setExpandedItems(res.campaign?.items || []))
        .catch(() => {});
    load();
    const interval = setInterval(load, 5000);
    return () => {
      stale = true;
      clearInterval(interval);
    };
  }, [expanded, campaigns]);

  const openModal = async () => {
    setShowModal(true);
    setName('');
    setAgentId(null);
    setSelectedContactIds([]);
    setAllContacts(false);
    setMaxConcurrent(1);
    setMaxAttempts(2);
    setScheduledAt('');
    setStartNow(true);
    try {
      const res = await api.listContacts();
      setContacts(res.contacts || []);
    } catch (err: any) {
      flash('error', err.message || 'Failed to load contacts');
    }
  };

  const handleCreate = async () => {
    if (!name.trim()) {
      flash('error', en ? 'Give the campaign a name.' : 'Donnez un nom à la campagne.');
      return;
    }
    if (!allContacts && selectedContactIds.length === 0) {
      flash('error', en ? 'Pick at least one contact.' : 'Choisissez au moins un contact.');
      return;
    }
    setCreating(true);
    try {
      const res = await api.createCampaign({
        name: name.trim(),
        agentId: agentId || undefined,
        contactIds: allContacts ? undefined : selectedContactIds,
        allContacts: allContacts || undefined,
        maxConcurrent,
        maxAttempts,
        scheduledAt: !startNow && scheduledAt ? scheduledAt : undefined,
      });
      if (startNow) {
        await api.startCampaign(res.campaign.id);
      }
      setShowModal(false);
      flash(
        'ok',
        en
          ? `Campaign created (${res.queued} contacts queued${startNow ? ', dialing…' : ''}).`
          : `Campagne créée (${res.queued} contacts en file${startNow ? ', appels en cours…' : ''}).`
      );
      refresh();
    } catch (err: any) {
      flash('error', err.message || 'Failed to create campaign');
    } finally {
      setCreating(false);
    }
  };

  const action = async (id: string, fn: (id: string) => Promise<any>, okText: string) => {
    setBusyId(id);
    try {
      await fn(id);
      flash('ok', okText);
      await refresh();
    } catch (err: any) {
      flash('error', err.message || 'Action failed');
    } finally {
      setBusyId(null);
    }
  };

  const contactOptions = useMemo(
    () =>
      contacts.map((c) => ({
        value: c.id,
        label: `${c.first_name} ${c.last_name}`.trim() || c.phone_number,
      })),
    [contacts]
  );

  const pct = (p: CampaignProgress) => {
    const done = p.completed + p.failed + p.canceled;
    return p.total ? Math.round((done / p.total) * 100) : 0;
  };

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="p-6">
        <div className="flex justify-between items-center mb-6">
          <div>
            <h1 className="text-2xl font-bold text-white">
              {en ? 'Campaigns' : 'Campagnes'}
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              {en
                ? 'Call an entire contact list automatically with an AI agent.'
                : 'Appelez automatiquement toute une liste de contacts avec un agent IA.'}
            </p>
          </div>
          <button
            onClick={openModal}
            disabled={campaignsLocked}
            className="flex items-center px-4 py-2 bg-gradient-to-r from-indigo-500 to-violet-500 shadow-lg shadow-indigo-500/30 text-white rounded-lg hover:from-indigo-400 hover:to-violet-400 disabled:opacity-40 disabled:pointer-events-none"
          >
            <Plus className="h-5 w-5 mr-2" />
            {en ? 'New campaign' : 'Nouvelle campagne'}
          </button>
        </div>

        {campaignsLocked && (
          <div className="mb-6 flex items-start gap-3 rounded-xl border border-indigo-400/30 bg-indigo-500/10 p-4">
            <Lock className="h-5 w-5 flex-shrink-0 text-indigo-300 mt-0.5" />
            <div className="text-sm">
              <p className="font-medium text-white">
                {en ? 'Bulk campaigns are a paid feature' : 'Les campagnes en masse sont une fonction payante'}
              </p>
              <p className="mt-0.5 text-slate-400">
                {en
                  ? 'Upgrade to a paid plan to call entire contact lists automatically. On the Free Trial you can place test calls to your own verified number.'
                  : 'Passez à un forfait payant pour appeler des listes entières automatiquement. En essai gratuit, vous pouvez faire des appels test vers votre propre numéro vérifié.'}
              </p>
            </div>
          </div>
        )}

        {feedback && (
          <div
            className={`mb-4 flex items-center rounded-lg p-3 text-sm ${
              feedback.type === 'ok'
                ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-400/30'
                : 'bg-rose-500/10 text-rose-300 border border-rose-400/30'
            }`}
          >
            {feedback.type === 'ok' ? (
              <CheckCircle className="h-5 w-5 mr-2" />
            ) : (
              <AlertCircle className="h-5 w-5 mr-2" />
            )}
            {feedback.text}
          </div>
        )}

        {loading ? (
          <div className="flex justify-center py-16">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-400" />
          </div>
        ) : campaigns.length === 0 ? (
          <div className="glass-card p-12 text-center text-slate-400">
            <Megaphone className="h-10 w-10 mx-auto text-slate-600 mb-3" />
            <p className="text-sm">
              {en
                ? 'No campaigns yet. Create one to start bulk calling.'
                : 'Aucune campagne. Créez-en une pour lancer des appels en masse.'}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {campaigns.map((c) => (
              <div key={c.id} className="glass-card">
                <div className="p-6">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center min-w-0">
                      <div className="h-10 w-10 rounded-full bg-indigo-500/20 flex items-center justify-center flex-shrink-0">
                        <Megaphone className="h-5 w-5 text-indigo-300" />
                      </div>
                      <div className="ml-4 min-w-0">
                        <h2 className="text-lg font-medium text-white truncate">{c.name}</h2>
                        <p className="text-sm text-slate-400">
                          {c.progress.total} {en ? 'contacts' : 'contacts'}
                          {c.status === 'scheduled' && c.scheduled_at
                            ? ` · ${en ? 'starts' : 'départ'} ${new Date(
                                c.scheduled_at * 1000
                              ).toLocaleString()}`
                            : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center space-x-2">
                      <span
                        className={`px-3 py-1 rounded-full text-sm font-medium ${STATUS_STYLES[c.status]}`}
                      >
                        {c.status}
                      </span>
                      {['draft', 'scheduled', 'paused'].includes(c.status) && (
                        <button
                          title={en ? 'Start' : 'Démarrer'}
                          disabled={busyId === c.id}
                          onClick={() =>
                            action(c.id, api.startCampaign, en ? 'Campaign started.' : 'Campagne démarrée.')
                          }
                          className="p-2 rounded-lg text-emerald-300 hover:bg-emerald-500/10 disabled:opacity-40"
                        >
                          <Play className="h-5 w-5" />
                        </button>
                      )}
                      {c.status === 'running' && (
                        <button
                          title={en ? 'Pause' : 'Mettre en pause'}
                          disabled={busyId === c.id}
                          onClick={() =>
                            action(c.id, api.pauseCampaign, en ? 'Campaign paused.' : 'Campagne en pause.')
                          }
                          className="p-2 rounded-lg text-amber-300 hover:bg-amber-500/10 disabled:opacity-40"
                        >
                          <Pause className="h-5 w-5" />
                        </button>
                      )}
                      {['draft', 'scheduled', 'running', 'paused'].includes(c.status) && (
                        <button
                          title={en ? 'Cancel' : 'Annuler'}
                          disabled={busyId === c.id}
                          onClick={() =>
                            action(c.id, api.cancelCampaign, en ? 'Campaign canceled.' : 'Campagne annulée.')
                          }
                          className="p-2 rounded-lg text-rose-400 hover:bg-rose-500/10 disabled:opacity-40"
                        >
                          <XCircle className="h-5 w-5" />
                        </button>
                      )}
                      {['completed', 'canceled', 'draft'].includes(c.status) && (
                        <button
                          title={en ? 'Delete' : 'Supprimer'}
                          disabled={busyId === c.id}
                          onClick={() =>
                            action(c.id, api.deleteCampaign, en ? 'Campaign deleted.' : 'Campagne supprimée.')
                          }
                          className="p-2 rounded-lg text-slate-400 hover:bg-white/10 disabled:opacity-40"
                        >
                          <Trash2 className="h-5 w-5" />
                        </button>
                      )}
                      <button
                        onClick={() => setExpanded(expanded === c.id ? null : c.id)}
                        className="p-2 rounded-lg text-slate-400 hover:bg-white/10"
                      >
                        {expanded === c.id ? (
                          <ChevronUp className="h-5 w-5" />
                        ) : (
                          <ChevronDown className="h-5 w-5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Progress bar */}
                  <div className="mt-4">
                    <div className="flex justify-between text-xs text-slate-400 mb-1">
                      <span>
                        {c.progress.completed} {en ? 'done' : 'terminés'} · {c.progress.calling}{' '}
                        {en ? 'calling' : 'en appel'} · {c.progress.pending}{' '}
                        {en ? 'pending' : 'en attente'} · {c.progress.failed}{' '}
                        {en ? 'failed' : 'échoués'}
                      </span>
                      <span>{pct(c.progress)}%</span>
                    </div>
                    <div className="w-full bg-white/10 rounded-full h-2 overflow-hidden">
                      <div
                        className="bg-gradient-to-r from-indigo-500 to-violet-500 shadow-lg shadow-indigo-500/30 h-2 rounded-full transition-all"
                        style={{ width: `${pct(c.progress)}%` }}
                      />
                    </div>
                  </div>

                  {/* Per-contact detail */}
                  {expanded === c.id && (
                    <div className="mt-4 border-t border-white/[0.07] pt-4">
                      {expandedItems.length === 0 ? (
                        <p className="text-sm text-slate-500">{en ? 'Loading…' : 'Chargement…'}</p>
                      ) : (
                        <div className="divide-y divide-white/[0.05] max-h-72 overflow-y-auto">
                          {expandedItems.map((item) => (
                            <div key={item.id} className="flex items-center justify-between py-2">
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-white truncate">
                                  {item.contact_name || item.phone_number}
                                </p>
                                <p className="text-xs text-slate-400">
                                  {item.phone_number}
                                  {item.attempts > 1 ? ` · ${item.attempts} ${en ? 'attempts' : 'tentatives'}` : ''}
                                  {item.last_error ? ` · ${item.last_error}` : ''}
                                </p>
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                                  ITEM_STATUS_STYLES[item.status] || 'bg-white/10 text-slate-200'
                                }`}
                              >
                                {item.status}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Create modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="glass-modal p-6 w-full max-w-2xl m-4 max-h-[90vh] overflow-y-auto">
            <h2 className="text-xl font-semibold mb-6">
              {en ? 'New campaign' : 'Nouvelle campagne'}
            </h2>

            <div className="space-y-6">
              <div>
                <label className="block text-sm font-medium text-slate-200 mb-2">
                  {en ? 'Name' : 'Nom'}
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={en ? 'June prospects follow-up' : 'Relance prospects juin'}
                  className="w-full input-glass"
                />
              </div>

              <AgentSelector selectedAgent={agentId} onAgentSelect={setAgentId} />

              <div>
                <label className="block text-sm font-medium text-slate-200 mb-2">
                  {en ? 'Contacts' : 'Contacts'}
                </label>
                <label className="flex items-center text-sm text-slate-400 mb-2">
                  <input
                    type="checkbox"
                    checked={allContacts}
                    onChange={(e) => setAllContacts(e.target.checked)}
                    className="rounded border-white/15 text-indigo-300 focus:ring-indigo-500 mr-2"
                  />
                  {en ? `All my contacts (${contacts.length})` : `Tous mes contacts (${contacts.length})`}
                </label>
                {!allContacts && (
                  <Select classNamePrefix="rs"
                    isMulti
                    options={contactOptions}
                    value={contactOptions.filter((o) => selectedContactIds.includes(o.value))}
                    onChange={(options) =>
                      setSelectedContactIds((options || []).map((o: any) => o.value))
                    }
                    placeholder={en ? 'Pick contacts…' : 'Choisir des contacts…'}
                    menuPortalTarget={document.body}
                    styles={{ menuPortal: (base) => ({ ...base, zIndex: 70 }) }}
                  />
                )}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-200 mb-2">
                    {en ? 'Simultaneous calls' : 'Appels simultanés'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={maxConcurrent}
                    onChange={(e) => setMaxConcurrent(Math.max(1, Math.min(10, Number(e.target.value) || 1)))}
                    className="w-full input-glass"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-200 mb-2">
                    {en ? 'Attempts per contact' : 'Tentatives par contact'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={5}
                    value={maxAttempts}
                    onChange={(e) => setMaxAttempts(Math.max(1, Math.min(5, Number(e.target.value) || 1)))}
                    className="w-full input-glass"
                  />
                </div>
              </div>

              <div>
                <label className="flex items-center text-sm text-slate-400 mb-2">
                  <input
                    type="checkbox"
                    checked={startNow}
                    onChange={(e) => setStartNow(e.target.checked)}
                    className="rounded border-white/15 text-indigo-300 focus:ring-indigo-500 mr-2"
                  />
                  {en ? 'Start dialing immediately' : 'Commencer les appels immédiatement'}
                </label>
                {!startNow && (
                  <input
                    type="datetime-local"
                    value={scheduledAt}
                    onChange={(e) => setScheduledAt(e.target.value)}
                    className="w-full input-glass"
                  />
                )}
              </div>

              <div className="flex justify-end space-x-2 mt-6">
                <button
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 border border-white/15 rounded-lg text-sm font-medium text-slate-200 hover:bg-white/5"
                >
                  {en ? 'Cancel' : 'Annuler'}
                </button>
                <button
                  onClick={handleCreate}
                  disabled={creating}
                  className="px-4 py-2 bg-gradient-to-r from-indigo-500 to-violet-500 shadow-lg shadow-indigo-500/30 text-white rounded-lg text-sm font-medium hover:from-indigo-400 hover:to-violet-400 disabled:opacity-40"
                >
                  {creating
                    ? en
                      ? 'Creating…'
                      : 'Création…'
                    : en
                    ? 'Create campaign'
                    : 'Créer la campagne'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Campaigns;
