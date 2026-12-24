import React, { useState, useEffect } from 'react';
import { PhoneOutgoing, Plus, Calendar, Clock, AlertCircle, CheckCircle, Info } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { useFeatures } from '../hooks/useFeatures';
import AgentSelector from '../components/AgentSelector';
import ClientSelector from '../components/ClientSelector';
import RecentCalls from '../components/RecentCalls';
import { api } from '../lib/api';

interface Contact {
  id: string;
  first_name: string;
  last_name: string;
  phone_number: string;
  profession: string;
}

interface ScheduledCall {
  id: number | string;
  contact: string;
  phoneNumber: string;
  scheduledTime: string;
  purpose: string;
  agentId: string | null;
  status: 'Scheduled' | 'Auto' | 'In Progress' | 'Completed' | 'Failed';
  sessionId?: string;
  // Set when the call lives in the backend scheduler (fires automatically).
  backendId?: string;
}

const OutboundCalls = () => {
  const { t, language } = useLanguage();
  const en = language === 'en';
  const { features, usage } = useFeatures();
  const ownNumberOnly = features?.calls === 'own_number';
  const ownNumber = (usage as any)?.phone_number;
  const [testingCall, setTestingCall] = useState(false);
  const [selectedAgent, setSelectedAgent] = useState<string | null>(null);
  const [selectedClient, setSelectedClient] = useState<Contact | null>(null);
  const [scheduledCalls, setScheduledCalls] = useState<ScheduledCall[]>([]);

  const [showNewCallModal, setShowNewCallModal] = useState(false);
  const [callPurpose, setCallPurpose] = useState('');
  const [scheduledTime, setScheduledTime] = useState('');
  const [busyCallId, setBusyCallId] = useState<number | string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const flash = (type: 'ok' | 'error', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 6000);
  };

  // Backend rows removed from the view by the user (they stay in the backend's
  // history, we just stop showing them).
  const dismissedRef = React.useRef<Set<string>>(new Set());

  // Load backend-scheduled calls (fired automatically by the server) and keep
  // them fresh so cards flip to In Progress / Completed when they dispatch.
  const syncBackendScheduled = React.useCallback(async () => {
    try {
      const res = await api.listScheduledCalls();
      const rows = (res.scheduled_calls || []).filter(
        (r: any) => r.status !== 'canceled' && !dismissedRef.current.has(r.id)
      );
      setScheduledCalls((calls) => {
        const local = calls.filter((c) => !c.backendId);
        const remote: ScheduledCall[] = [];
        for (const r of rows) {
          const prev = calls.find((c) => c.backendId === r.id);
          // Once a card has progressed past Auto (dispatched / manually
          // re-called), the live-session poller owns its status.
          if (prev && prev.status !== 'Auto' && r.status !== 'pending') {
            remote.push(prev);
            continue;
          }
          // Calls that fired/failed before this page load belong to Recent
          // Calls (history) — resurrecting them as cards just duplicates it.
          if (!prev && r.status !== 'pending') continue;
          remote.push({
            id: r.id,
            backendId: r.id,
            contact: r.contact_name || r.phone_number,
            phoneNumber: r.phone_number,
            scheduledTime: new Date(r.scheduled_at * 1000).toISOString(),
            purpose: '',
            agentId: r.agent_id,
            sessionId: r.session_id || undefined,
            status:
              r.status === 'pending'
                ? 'Auto'
                : r.status === 'failed'
                ? 'Failed'
                : r.session_id
                ? 'In Progress'
                : 'Completed',
          });
        }
        return [...remote, ...local];
      });
    } catch {
      /* not logged in yet or backend down -- ignore */
    }
  }, []);

  useEffect(() => {
    syncBackendScheduled();
    const interval = setInterval(syncBackendScheduled, 10000);
    return () => clearInterval(interval);
  }, [syncBackendScheduled]);

  // Place a call now through the backend (token attached by the api client).
  const handleStartCall = async (callId: number | string) => {
    const call = scheduledCalls.find((c) => c.id === callId);
    if (!call) return;
    setBusyCallId(callId);
    try {
      const res = await api.makeCall(call.phoneNumber, call.contact, call.agentId || undefined);
      setScheduledCalls((calls) =>
        calls.map((c) =>
          c.id === callId ? { ...c, status: 'In Progress', sessionId: res.session_id } : c
        )
      );
      flash('ok', `Call to ${call.contact} initiated (${res.status}).`);
    } catch (err: any) {
      flash('error', err.message || 'Failed to start call');
    } finally {
      setBusyCallId(null);
    }
  };

  // Cancel a scheduled call: in the backend scheduler when it lives there,
  // otherwise just remove the local card.
  const handleCancel = async (callId: number | string) => {
    const call = scheduledCalls.find((c) => c.id === callId);
    if (call?.backendId) {
      if (call.status === 'Auto') {
        setBusyCallId(callId);
        try {
          await api.cancelScheduledCall(call.backendId);
          flash('ok', `Scheduled call to ${call.contact} canceled.`);
        } catch (err: any) {
          flash('error', err.message || 'Failed to cancel scheduled call');
          setBusyCallId(null);
          return;
        }
        setBusyCallId(null);
      }
      dismissedRef.current.add(call.backendId);
    }
    setScheduledCalls((calls) => calls.filter((c) => c.id !== callId));
  };

  // Hang up a live call via the backend (Twilio).
  const handleHangup = async (callId: number | string) => {
    const call = scheduledCalls.find((c) => c.id === callId);
    if (!call?.sessionId) {
      flash('error', 'No live call to hang up.');
      return;
    }
    setBusyCallId(callId);
    try {
      await api.hangupCall(call.sessionId);
      setScheduledCalls((calls) =>
        calls.map((c) => (c.id === callId ? { ...c, status: 'Scheduled' } : c))
      );
      flash('ok', `Call to ${call.contact} ended.`);
    } catch (err: any) {
      flash('error', err.message || 'Failed to hang up');
    } finally {
      setBusyCallId(null);
    }
  };

  // Poll live calls; when the backend marks them ended, flip the card to Completed.
  useEffect(() => {
    const live = scheduledCalls.filter((c) => c.status === 'In Progress' && c.sessionId);
    if (live.length === 0) return;
    const interval = setInterval(async () => {
      await Promise.all(
        live.map(async (c) => {
          try {
            const res = await api.getSession(c.sessionId!);
            const st = res.session?.status;
            if (st && st !== 'initiated') {
              setScheduledCalls((calls) =>
                calls.map((x) => (x.id === c.id ? { ...x, status: 'Completed' } : x))
              );
            }
          } catch {
            /* ignore transient errors */
          }
        })
      );
    }, 5000);
    return () => clearInterval(interval);
  }, [scheduledCalls]);

  const handleNewCall = () => {
    setShowNewCallModal(true);
    setSelectedAgent(null);
    setSelectedClient(null);
    setCallPurpose('');
    setScheduledTime('');
  };

  const [modalBusy, setModalBusy] = useState(false);

  // Free trial: call the user's own verified number so they can hear the AI.
  const callMyNumber = async () => {
    if (!ownNumber || testingCall) return;
    setTestingCall(true);
    const label = en ? 'My number (test)' : 'Mon numéro (test)';
    try {
      const res = await api.makeCall(ownNumber, label, selectedAgent || undefined);
      setScheduledCalls((calls) => [
        {
          id: Date.now(),
          contact: label,
          phoneNumber: ownNumber,
          scheduledTime: new Date().toISOString(),
          purpose: 'test',
          agentId: selectedAgent,
          status: 'In Progress',
          sessionId: res.session_id,
        },
        ...calls,
      ]);
      flash(
        'ok',
        en
          ? 'Calling your number now — pick up to talk to the AI.'
          : 'Appel de votre numéro en cours — répondez pour parler à l’IA.'
      );
    } catch (err: any) {
      flash('error', err.message || 'Failed to start call');
    } finally {
      setTestingCall(false);
    }
  };

  // Place the call immediately from the modal.
  const handleCallNow = async () => {
    if (!selectedClient) {
      flash('error', language === 'en' ? 'Please select a contact.' : 'Veuillez sélectionner un contact.');
      return;
    }
    const contact = `${selectedClient.first_name} ${selectedClient.last_name}`.trim();
    setModalBusy(true);
    try {
      const res = await api.makeCall(selectedClient.phone_number, contact, selectedAgent || undefined);
      setScheduledCalls((calls) => [
        {
          id: Date.now(),
          contact,
          phoneNumber: selectedClient.phone_number,
          scheduledTime: new Date().toISOString(),
          purpose: callPurpose,
          agentId: selectedAgent,
          status: 'In Progress',
          sessionId: res.session_id,
        },
        ...calls,
      ]);
      setShowNewCallModal(false);
      flash('ok', language === 'en' ? `Calling ${contact} now…` : `Appel de ${contact} en cours…`);
    } catch (err: any) {
      flash('error', err.message || 'Failed to start call');
    } finally {
      setModalBusy(false);
    }
  };

  // Schedule for later: the backend dispatcher places the call automatically.
  const handleScheduleCall = async () => {
    if (!selectedClient) {
      flash('error', language === 'en' ? 'Please select a contact.' : 'Veuillez sélectionner un contact.');
      return;
    }
    if (!scheduledTime) {
      flash(
        'error',
        language === 'en'
          ? 'Pick a date and time to schedule — or use “Call now”.'
          : 'Choisissez une date et une heure — ou utilisez « Appeler maintenant ».'
      );
      return;
    }
    if (new Date(scheduledTime).getTime() <= Date.now()) {
      flash(
        'error',
        language === 'en' ? 'The scheduled time must be in the future.' : 'L’heure planifiée doit être dans le futur.'
      );
      return;
    }
    const contact = `${selectedClient.first_name} ${selectedClient.last_name}`.trim();
    setModalBusy(true);
    try {
      await api.createScheduledCall({
        phoneNumber: selectedClient.phone_number,
        scheduledAt: new Date(scheduledTime).getTime() / 1000,
        contactName: contact,
        agentId: selectedAgent || undefined,
        contactId: selectedClient.id,
      });
      setShowNewCallModal(false);
      flash(
        'ok',
        language === 'en'
          ? `Call to ${contact} scheduled for ${new Date(scheduledTime).toLocaleString()} — it will be placed automatically.`
          : `Appel à ${contact} planifié pour ${new Date(scheduledTime).toLocaleString()} — il sera lancé automatiquement.`
      );
      syncBackendScheduled();
    } catch (err: any) {
      flash('error', err.message || 'Failed to schedule call');
    } finally {
      setModalBusy(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="p-6">
        <div className="flex justify-between items-center mb-6">
          <div>
            <h1 className="text-2xl font-bold text-white">{t('outboundCallsTitle')}</h1>
            <p className="mt-1 text-sm text-slate-400">{t('outboundCallsDesc')}</p>
          </div>
          <button
            onClick={handleNewCall}
            className="flex items-center px-4 py-2 bg-gradient-to-r from-indigo-500 to-violet-500 shadow-lg shadow-indigo-500/30 text-white rounded-lg hover:from-indigo-400 hover:to-violet-400"
          >
            <Plus className="h-5 w-5 mr-2" />
            {t('scheduleNewCall')}
          </button>
        </div>

        {ownNumberOnly && (
          <div className="mb-4 flex flex-col sm:flex-row sm:items-center gap-3 rounded-lg border border-indigo-400/30 bg-indigo-500/10 p-3 text-sm text-indigo-200">
            <Info className="h-5 w-5 flex-shrink-0 text-indigo-300" />
            <span className="flex-1">
              {en
                ? 'Free Trial: you can place test calls only to your own verified number'
                : 'Essai gratuit : vous pouvez appeler uniquement votre propre numéro vérifié'}
              {ownNumber ? ` (${ownNumber})` : ''}.{' '}
              {en
                ? 'Upgrade to a paid plan to call anyone.'
                : 'Passez à un forfait payant pour appeler n’importe qui.'}
            </span>
            {ownNumber && (
              <button
                onClick={callMyNumber}
                disabled={testingCall}
                className="flex-shrink-0 inline-flex items-center px-4 py-2 rounded-lg text-white bg-gradient-to-r from-indigo-500 to-violet-500 shadow-lg shadow-indigo-500/30 hover:from-indigo-400 hover:to-violet-400 disabled:opacity-50 disabled:pointer-events-none"
              >
                <PhoneOutgoing className="h-4 w-4 mr-2" />
                {testingCall
                  ? en
                    ? 'Calling…'
                    : 'Appel…'
                  : en
                  ? 'Call my number (test)'
                  : 'Appeler mon numéro (test)'}
              </button>
            )}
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

        {scheduledCalls.length === 0 ? (
          <div className="glass-card p-12 text-center text-slate-400">
            <PhoneOutgoing className="h-10 w-10 mx-auto text-slate-600 mb-3" />
            <p className="text-sm">No calls yet. Click “{t('scheduleNewCall')}” to add one.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6">
            {scheduledCalls.map((call) => (
              <div key={call.id} className="glass-card">
                <div className="p-6">
                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center">
                      <div className="h-10 w-10 rounded-full bg-indigo-500/20 flex items-center justify-center">
                        <PhoneOutgoing className="h-5 w-5 text-indigo-300" />
                      </div>
                      <div className="ml-4">
                        <h2 className="text-lg font-medium text-white">{call.contact}</h2>
                        <p className="text-sm text-slate-400">{call.phoneNumber}</p>
                      </div>
                    </div>
                    <span
                      className={`px-3 py-1 rounded-full text-sm font-medium ${
                        call.status === 'In Progress'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : call.status === 'Completed'
                          ? 'bg-white/10 text-slate-200'
                          : call.status === 'Failed'
                          ? 'bg-rose-500/15 text-rose-300'
                          : call.status === 'Auto'
                          ? 'bg-fuchsia-500/15 text-fuchsia-300'
                          : 'bg-sky-500/15 text-sky-300'
                      }`}
                    >
                      {call.status === 'In Progress'
                        ? t('callInProgress')
                        : call.status === 'Completed'
                        ? 'Completed'
                        : call.status === 'Failed'
                        ? language === 'en'
                          ? 'Failed'
                          : 'Échoué'
                        : call.status === 'Auto'
                        ? language === 'en'
                          ? 'Auto — fires at scheduled time'
                          : 'Auto — appel à l’heure prévue'
                        : t('scheduled')}
                    </span>
                  </div>

                  <div className="border-t border-white/10 pt-4">
                    <div className="grid grid-cols-2 gap-4">
                      <div className="flex items-center">
                        <Calendar className="h-5 w-5 text-slate-500 mr-2" />
                        <span className="text-sm text-slate-400">
                          {new Date(call.scheduledTime).toLocaleDateString()}
                        </span>
                      </div>
                      <div className="flex items-center">
                        <Clock className="h-5 w-5 text-slate-500 mr-2" />
                        <span className="text-sm text-slate-400">
                          {new Date(call.scheduledTime).toLocaleTimeString()}
                        </span>
                      </div>
                    </div>
                    <div className="mt-4">
                      <h3 className="text-sm font-medium text-white">{t('purpose')}</h3>
                      <p className="mt-1 text-sm text-slate-400">{call.purpose}</p>
                    </div>
                    <div className="mt-4 flex justify-end space-x-2">
                      {call.status === 'In Progress' ? (
                        <button
                          onClick={() => handleHangup(call.id)}
                          className="px-4 py-2 bg-rose-600 text-white rounded-lg text-sm font-medium hover:bg-rose-500 disabled:opacity-40"
                          disabled={busyCallId === call.id}
                        >
                          {busyCallId === call.id ? 'Hanging up…' : 'Hang up'}
                        </button>
                      ) : call.status === 'Auto' ? (
                        <button
                          onClick={() => handleCancel(call.id)}
                          className="px-4 py-2 border border-rose-400/40 text-rose-300 rounded-lg text-sm font-medium hover:bg-rose-500/10 disabled:opacity-50"
                          disabled={busyCallId === call.id}
                        >
                          {busyCallId === call.id
                            ? language === 'en'
                              ? 'Canceling…'
                              : 'Annulation…'
                            : t('cancel')}
                        </button>
                      ) : call.status === 'Completed' || call.status === 'Failed' ? (
                        <>
                          <button
                            onClick={() => handleCancel(call.id)}
                            className="px-4 py-2 border border-white/15 text-slate-200 rounded-lg text-sm font-medium hover:bg-white/5"
                          >
                            {language === 'en' ? 'Remove' : 'Retirer'}
                          </button>
                          <button
                            onClick={() => handleStartCall(call.id)}
                            className="px-4 py-2 bg-gradient-to-r from-indigo-500 to-violet-500 shadow-lg shadow-indigo-500/30 text-white rounded-lg text-sm font-medium hover:from-indigo-400 hover:to-violet-400 disabled:opacity-40"
                            disabled={busyCallId === call.id}
                          >
                            {language === 'en' ? 'Call again' : 'Rappeler'}
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            onClick={() => handleCancel(call.id)}
                            className="px-4 py-2 border border-white/15 text-slate-200 rounded-lg text-sm font-medium hover:bg-white/5"
                            disabled={busyCallId === call.id}
                          >
                            {t('cancel')}
                          </button>
                          <button
                            onClick={() => handleStartCall(call.id)}
                            className="px-4 py-2 bg-gradient-to-r from-indigo-500 to-violet-500 shadow-lg shadow-indigo-500/30 text-white rounded-lg text-sm font-medium hover:from-indigo-400 hover:to-violet-400 disabled:opacity-40"
                            disabled={busyCallId === call.id}
                          >
                            {busyCallId === call.id ? t('initiatingCall') : t('startCall')}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        <RecentCalls />
      </div>

      {showNewCallModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="glass-modal p-6 w-full max-w-2xl m-4 max-h-[90vh] overflow-y-auto">
            <h2 className="text-xl font-semibold mb-6">{t('scheduleNewCall')}</h2>

            <div className="space-y-6">
              <ClientSelector
                onClientSelect={(_id, client) => setSelectedClient(client)}
                selectedClient={selectedClient?.id}
              />

              <AgentSelector
                selectedAgent={selectedAgent}
                onAgentSelect={(agentId) => setSelectedAgent(agentId)}
              />

              <div>
                <label className="block text-sm font-medium text-slate-200 mb-2">
                  {t('purpose')}
                </label>
                <textarea
                  value={callPurpose}
                  onChange={(e) => setCallPurpose(e.target.value)}
                  className="w-full input-glass"
                  rows={3}
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-200 mb-2">
                  {t('scheduledTime')}
                </label>
                <input
                  type="datetime-local"
                  value={scheduledTime}
                  onChange={(e) => setScheduledTime(e.target.value)}
                  className="w-full input-glass"
                />
                <p className="mt-1.5 text-xs text-slate-500">
                  {language === 'en'
                    ? 'Set a time and use “Schedule” — the call fires automatically. Or skip it and use “Call now”.'
                    : 'Choisissez une heure et « Planifier » — l’appel partira automatiquement. Ou laissez vide et « Appeler maintenant ».'}
                </p>
              </div>

              <div className="flex justify-end space-x-2 mt-6">
                <button
                  onClick={() => setShowNewCallModal(false)}
                  className="px-4 py-2 border border-white/15 rounded-lg text-sm font-medium text-slate-200 hover:bg-white/5"
                >
                  {t('cancel')}
                </button>
                <button
                  onClick={handleScheduleCall}
                  disabled={modalBusy || !scheduledTime}
                  title={
                    !scheduledTime
                      ? language === 'en'
                        ? 'Pick a date and time first'
                        : 'Choisissez d’abord une date et une heure'
                      : undefined
                  }
                  className="flex items-center px-4 py-2 border border-indigo-400/40 text-indigo-300 rounded-lg text-sm font-medium hover:bg-indigo-500/10 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Calendar className="h-4 w-4 mr-2" />
                  {language === 'en' ? 'Schedule' : 'Planifier'}
                </button>
                <button
                  onClick={handleCallNow}
                  disabled={modalBusy}
                  className="flex items-center px-4 py-2 bg-gradient-to-r from-indigo-500 to-violet-500 shadow-lg shadow-indigo-500/30 text-white rounded-lg text-sm font-medium hover:from-indigo-400 hover:to-violet-400 disabled:opacity-40"
                >
                  <PhoneOutgoing className="h-4 w-4 mr-2" />
                  {modalBusy
                    ? language === 'en'
                      ? 'Working…'
                      : 'En cours…'
                    : language === 'en'
                    ? 'Call now'
                    : 'Appeler maintenant'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default OutboundCalls;
