import { useEffect, useState } from 'react';
import { PhoneIncoming, RefreshCcw, FileText, AudioLines, Bot } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { api } from '../lib/api';
import RecordingPlayer from '../components/RecordingPlayer';

interface Conversation {
  conversation_id: string;
  agent_name: string;
  direction: string;
  status: string;
  call_successful: string | null;
  summary: string | null;
  duration_secs: number | null;
  start_time: number | null;
  external_number?: string | null;
}

interface TranscriptTurn {
  role: string;
  message: string;
}

const statusStyle = (status: string) => {
  switch (status) {
    case 'done':
      return 'bg-emerald-500/15 text-emerald-300';
    case 'failed':
      return 'bg-rose-500/15 text-rose-300';
    default:
      return 'bg-sky-500/15 text-sky-300';
  }
};

const formatDuration = (secs: number | null) => {
  if (secs === null || secs === undefined) return null;
  const m = Math.floor(secs / 60);
  const s = Math.round(secs % 60);
  return `${m}m ${s.toString().padStart(2, '0')}s`;
};

const InboundCalls = () => {
  const { t } = useLanguage();
  const [calls, setCalls] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [openPlayer, setOpenPlayer] = useState<Record<string, boolean>>({});
  const [transcripts, setTranscripts] = useState<Record<string, TranscriptTurn[]>>({});

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.listConversations('inbound', true);
      setCalls(res.conversations || []);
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

  const toggleTranscript = async (id: string) => {
    if (transcripts[id]) {
      setTranscripts((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      return;
    }
    try {
      const res = await api.getConversationTranscript(id);
      setTranscripts((prev) => ({ ...prev, [id]: res.transcript || [] }));
    } catch (e: any) {
      setError(e.message);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="flex justify-between items-center mb-6">
        <div>
          <h1 className="text-2xl font-bold text-white">{t('inboundCallsTitle')}</h1>
          <p className="mt-1 text-sm text-slate-400">
            Calls answered by your AI agents. Recordings and transcripts update after each call.
          </p>
        </div>
        <button
          onClick={load}
          disabled={loading}
          className="flex items-center px-3 py-1.5 text-sm rounded-lg border border-white/15 text-slate-200 hover:bg-white/5"
        >
          <RefreshCcw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
          {t('refresh')}
        </button>
      </div>

      {error && <div className="mb-4 text-sm text-rose-400">{error}</div>}

      {calls.length === 0 && !loading ? (
        <div className="glass-card p-12 text-center text-slate-400">
          <PhoneIncoming className="h-10 w-10 mx-auto text-slate-600 mb-3" />
          <p className="text-sm">
            No inbound calls yet. Call one of your ElevenLabs numbers to test.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {calls.map((call) => {
            const hasRecording = call.status === 'done';
            return (
              <div key={call.conversation_id} className="glass-card p-5">
                <div className="flex items-start justify-between">
                  <div className="flex items-center">
                    <div className="h-9 w-9 rounded-full bg-emerald-500/15 flex items-center justify-center">
                      <PhoneIncoming className="h-4 w-4 text-emerald-400" />
                    </div>
                    <div className="ml-3">
                      <p className="text-sm font-medium text-white">
                        {call.external_number || 'Unknown caller'}
                      </p>
                      <p className="text-xs text-slate-400 flex items-center">
                        <Bot className="h-3 w-3 mr-1" />
                        {call.agent_name || 'Agent'}
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${statusStyle(
                        call.status
                      )}`}
                    >
                      {call.status}
                    </span>
                    <p className="text-xs text-slate-500 mt-1">
                      {call.start_time
                        ? new Date(call.start_time * 1000).toLocaleString()
                        : ''}
                      {formatDuration(call.duration_secs)
                        ? ` · ${formatDuration(call.duration_secs)}`
                        : ''}
                    </p>
                  </div>
                </div>

                {call.summary && (
                  <p className="mt-3 text-sm text-slate-400 bg-white/[0.04] rounded-md p-3">
                    {call.summary}
                  </p>
                )}

                {hasRecording && (
                  <div className="mt-3 flex items-center space-x-4">
                    <button
                      onClick={() =>
                        setOpenPlayer((p) => ({
                          ...p,
                          [call.conversation_id]: !p[call.conversation_id],
                        }))
                      }
                      className="flex items-center text-sm text-indigo-300 hover:text-indigo-300"
                    >
                      <AudioLines className="h-4 w-4 mr-1" />
                      {openPlayer[call.conversation_id] ? 'Hide recording' : 'Recording'}
                    </button>
                    <button
                      onClick={() => toggleTranscript(call.conversation_id)}
                      className="flex items-center text-sm text-indigo-300 hover:text-indigo-300"
                    >
                      <FileText className="h-4 w-4 mr-1" />
                      {transcripts[call.conversation_id] ? 'Hide transcript' : 'Transcript'}
                    </button>
                  </div>
                )}

                {openPlayer[call.conversation_id] && (
                  <div className="mt-3">
                    <RecordingPlayer url={api.conversationAudioUrl(call.conversation_id)} />
                  </div>
                )}

                {transcripts[call.conversation_id] && (
                  <div className="mt-3 max-h-64 overflow-y-auto rounded-md p-3 space-y-2">
                    {transcripts[call.conversation_id].length === 0 ? (
                      <p className="text-xs text-slate-400">No transcript turns.</p>
                    ) : (
                      transcripts[call.conversation_id].map((turn, i) => (
                        <div key={i} className="text-sm">
                          <span
                            className={`font-medium ${
                              turn.role === 'agent' ? 'text-indigo-300' : 'text-white'
                            }`}
                          >
                            {turn.role}:
                          </span>{' '}
                          <span className="text-slate-200">{turn.message}</span>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default InboundCalls;
