import React, { useEffect, useState } from 'react';
import { RefreshCcw, Phone, FileText, AudioLines } from 'lucide-react';
import { api } from '../lib/api';
import RecordingPlayer from './RecordingPlayer';

interface CallSession {
  session_id: string;
  contact_name: string;
  phone_number: string;
  status: string;
  created_at: number;
  duration_secs: number | null;
  summary: string | null;
  recording_path: string | null;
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
    case 'initiated':
      return 'bg-amber-500/15 text-amber-300';
    default:
      return 'bg-sky-500/15 text-sky-300';
  }
};

const formatDuration = (secs: number | null) => {
  if (!secs && secs !== 0) return null;
  const m = Math.floor(secs / 60);
  const s = Math.round(secs % 60);
  return `${m}m ${s.toString().padStart(2, '0')}s`;
};

const RecentCalls = () => {
  const [calls, setCalls] = useState<CallSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [openPlayer, setOpenPlayer] = useState<Record<string, boolean>>({});
  const [transcripts, setTranscripts] = useState<Record<string, TranscriptTurn[]>>({});

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.listSessions();
      setCalls(res.sessions || []);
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
      const res = await api.getTranscript(id);
      setTranscripts((prev) => ({ ...prev, [id]: res.transcript || [] }));
    } catch (e: any) {
      setError(e.message);
    }
  };

  return (
    <div className="mt-10">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-semibold text-white">Recent Calls</h2>
        <button
          onClick={load}
          disabled={loading}
          className="flex items-center px-3 py-1.5 text-sm rounded-lg border border-white/15 text-slate-200 hover:bg-white/5"
        >
          <RefreshCcw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && <div className="mb-4 text-sm text-rose-400">{error}</div>}

      {calls.length === 0 && !loading ? (
        <div className="glass-card p-8 text-center text-sm text-slate-400">
          No calls recorded yet.
        </div>
      ) : (
        <div className="space-y-4">
          {calls.map((call) => {
            const hasRecording = call.status === 'done' || !!call.recording_path;
            return (
              <div key={call.session_id} className="glass-card p-5">
                <div className="flex items-start justify-between">
                  <div className="flex items-center">
                    <div className="h-9 w-9 rounded-full bg-indigo-500/20 flex items-center justify-center">
                      <Phone className="h-4 w-4 text-indigo-300" />
                    </div>
                    <div className="ml-3">
                      <p className="text-sm font-medium text-white">
                        {call.contact_name || 'Unknown'}
                      </p>
                      <p className="text-xs text-slate-400">{call.phone_number}</p>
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
                      {new Date(call.created_at * 1000).toLocaleString()}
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
                        setOpenPlayer((p) => ({ ...p, [call.session_id]: !p[call.session_id] }))
                      }
                      className="flex items-center text-sm text-indigo-300 hover:text-indigo-300"
                    >
                      <AudioLines className="h-4 w-4 mr-1" />
                      {openPlayer[call.session_id] ? 'Hide recording' : 'Recording'}
                    </button>
                    <button
                      onClick={() => toggleTranscript(call.session_id)}
                      className="flex items-center text-sm text-indigo-300 hover:text-indigo-300"
                    >
                      <FileText className="h-4 w-4 mr-1" />
                      {transcripts[call.session_id] ? 'Hide transcript' : 'Transcript'}
                    </button>
                  </div>
                )}

                {openPlayer[call.session_id] && (
                  <div className="mt-3">
                    <RecordingPlayer url={api.audioUrl(call.session_id)} />
                  </div>
                )}

                {transcripts[call.session_id] && (
                  <div className="mt-3 max-h-64 overflow-y-auto rounded-md p-3 space-y-2">
                    {transcripts[call.session_id].length === 0 ? (
                      <p className="text-xs text-slate-400">No transcript turns.</p>
                    ) : (
                      transcripts[call.session_id].map((turn, i) => (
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

export default RecentCalls;
