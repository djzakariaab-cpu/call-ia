import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Phone,
  Languages,
  Mic,
  Globe2,
  ShieldCheck,
  ArrowLeft,
  Sparkles,
  User,
  MessageSquare,
  Send,
  PhoneOff,
  Loader2,
} from 'lucide-react';
import { ConversationProvider, useConversation } from '@elevenlabs/react';
import { useLanguage } from '../contexts/LanguageContext';
import ParticleField from '../components/fx/ParticleField';
import CursorGlow from '../components/fx/CursorGlow';
import OrbGL from '../components/fx/OrbGL';

// Demo-only agents, one per page language. Conversations are recorded and kept, as
// the notice below the card and /privacy both say: keep all three in step.
const AGENT_ID = {
  fr: import.meta.env.VITE_DEMO_AGENT_FR ?? '',
  en: import.meta.env.VITE_DEMO_AGENT_EN ?? '',
};
// The agent's first message references {{contact_name}} (phone calls always
// send it). We must provide it too, or the greeting breaks.
const FALLBACK_NAME = { fr: 'cher visiteur', en: 'there' };

// The agent marks its tone with tags like "[warm]": for the voice, not the reader.
const stripAudioTags = (text: string) =>
  text.replace(/\[[^\]\n]{1,30}\]/g, '').replace(/ {2,}/g, ' ').trim();

type Mode = 'voice' | 'text';
type ChatMsg = { role: 'user' | 'ai'; text: string };

const DemoInner = () => {
  const navigate = useNavigate();
  const { language, setLanguage } = useLanguage();
  const en = language === 'en';

  const [visitorName, setVisitorName] = useState('');
  const [mode, setMode] = useState<Mode>('voice');
  const [status, setStatus] = useState<'disconnected' | 'connecting' | 'connected' | 'disconnecting'>(
    'disconnected'
  );
  const [agentMode, setAgentMode] = useState<'speaking' | 'listening'>('listening');
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Refs so the conversation callbacks (which fire async) always read fresh values.
  const modeRef = useRef<Mode>('voice');
  const pendingTextRef = useRef<string | null>(null);
  const orbScaleRef = useRef<HTMLDivElement>(null);
  const glowRef = useRef<HTMLDivElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const statusRef = useRef(status);
  statusRef.current = status;

  const pushMessage = (role: 'user' | 'ai', text: string) => {
    if (!text) return;
    setMessages((prev) => {
      const last = prev[prev.length - 1];
      // Dedupe in case the server echoes a typed message back as a user turn.
      if (last && last.role === role && last.text === text) return prev;
      return [...prev, { role, text }];
    });
  };

  const conversation = useConversation({
    onConnect: () => {
      setStatus('connected');
      try {
        convRef.current?.setMuted(modeRef.current === 'text');
      } catch {
        /* noop */
      }
      const pending = pendingTextRef.current;
      if (pending) {
        pendingTextRef.current = null;
        try {
          convRef.current?.sendUserMessage(pending);
        } catch {
          /* noop */
        }
      }
    },
    onDisconnect: () => setStatus('disconnected'),
    onError: (msg) => {
      setError(typeof msg === 'string' ? msg : en ? 'Connection error' : 'Erreur de connexion');
      setStatus('disconnected');
    },
    onStatusChange: ({ status }) => setStatus(status),
    onModeChange: ({ mode }) => setAgentMode(mode),
    onMessage: ({ message, source }) =>
      source === 'ai' ? pushMessage('ai', stripAudioTags(message)) : pushMessage('user', message),
  });
  const convRef = useRef<typeof conversation | null>(null);
  convRef.current = conversation;

  const busy = status === 'connecting' || status === 'disconnecting';
  const connected = status === 'connected';

  // Drive the orb's scale/glow from real conversation audio levels.
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const live = statusRef.current === 'connected';
      let level = 0;
      if (live) {
        try {
          const out = convRef.current?.getOutputVolume?.() ?? 0;
          const inp = convRef.current?.getInputVolume?.() ?? 0;
          level = Math.max(out, inp);
        } catch {
          /* getters throw before connect */
        }
      }
      // Live: drive scale/glow from audio. Idle: clear inline styles so the
      // CSS pulse animation can breathe on its own.
      if (orbScaleRef.current) {
        orbScaleRef.current.style.transform = live ? `scale(${(1 + level * 0.28).toFixed(3)})` : '';
      }
      if (glowRef.current) {
        if (live) {
          glowRef.current.style.opacity = (0.45 + level * 0.5).toFixed(3);
          glowRef.current.style.transform = `scale(${(1 + level * 0.5).toFixed(3)})`;
        } else {
          glowRef.current.style.opacity = '';
          glowRef.current.style.transform = '';
        }
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Auto-scroll the chat as messages arrive.
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages]);

  // Hang up when leaving the page.
  useEffect(() => {
    return () => {
      try {
        convRef.current?.endSession();
      } catch {
        /* noop */
      }
    };
  }, []);

  const start = () => {
    if (status === 'connected' || status === 'connecting') return;
    setError(null);
    setStatus('connecting');
    try {
      convRef.current?.startSession({
        agentId: AGENT_ID[language],
        connectionType: 'webrtc',
        dynamicVariables: { contact_name: visitorName.trim() || FALLBACK_NAME[language] },
      });
    } catch (e) {
      setError(en ? 'Could not start the call' : 'Impossible de démarrer l’appel');
      setStatus('disconnected');
    }
  };

  const stop = () => {
    try {
      convRef.current?.endSession();
    } catch {
      /* noop */
    }
  };

  const switchMode = (m: Mode) => {
    setMode(m);
    modeRef.current = m;
    if (status === 'connected') {
      try {
        convRef.current?.setMuted(m === 'text');
      } catch {
        /* noop */
      }
    }
  };

  const onOrbClick = () => {
    if (connected) stop();
    else if (!busy) start();
  };

  const send = () => {
    const text = input.trim();
    if (!text) return;
    setInput('');
    pushMessage('user', text);
    if (connected) {
      try {
        convRef.current?.sendUserMessage(text);
      } catch {
        /* noop */
      }
    } else if (!busy) {
      pendingTextRef.current = text;
      start();
    } else {
      pendingTextRef.current = text; // connecting — flush on connect
    }
  };

  const lastAi = [...messages].reverse().find((m) => m.role === 'ai')?.text;

  const statusLabel = () => {
    if (status === 'connecting') return en ? 'Connecting…' : 'Connexion…';
    if (status === 'disconnecting') return en ? 'Ending…' : 'Fin…';
    if (connected) {
      if (mode === 'text') return en ? 'Connected — type below' : 'Connecté — écrivez ci-dessous';
      return agentMode === 'speaking'
        ? en
          ? 'Speaking…'
          : 'Je parle…'
        : en
        ? 'Listening…'
        : 'J’écoute…';
    }
    return mode === 'voice'
      ? en
        ? 'Tap the orb to talk'
        : 'Touchez l’orbe pour parler'
      : en
      ? 'Send a message to start'
      : 'Envoyez un message pour commencer';
  };

  const chips = [
    { icon: Mic, label: en ? 'Talk or type — no signup' : 'Parlez ou écrivez — sans inscription' },
    { icon: Globe2, label: en ? 'Multilingual' : 'Multilingue' },
  ];

  return (
    <div className="min-h-screen aurora-bg text-slate-200 overflow-hidden flex flex-col">
      <div className="aurora-grid" aria-hidden="true" />
      <CursorGlow />
      <ParticleField className="z-0" />

      {/* Nav */}
      <nav className="relative z-20 bg-transparent">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between h-16 items-center">
            <Link to="/" className="flex items-center hover:opacity-90 transition-opacity">
              <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 flex items-center justify-center shadow-lg shadow-indigo-500/40">
                <Phone className="h-5 w-5 text-white" />
              </div>
              <span className="ml-2.5 text-xl font-bold text-white">
                Call<span className="text-gradient">-IA</span>
              </span>
            </Link>
            <div className="flex items-center space-x-3">
              <button
                onClick={() => setLanguage(en ? 'fr' : 'en')}
                className="inline-flex items-center px-3 py-2 text-sm font-medium rounded-xl text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
              >
                <Languages className="h-5 w-5 mr-2" />
                {en ? 'Français' : 'English'}
              </button>
              <button
                onClick={() => navigate('/')}
                className="inline-flex items-center px-4 py-2 text-sm font-medium rounded-xl border border-white/15 text-slate-200 hover:bg-white/10 transition-colors"
              >
                <ArrowLeft className="h-4 w-4 mr-2" />
                {en ? 'Back' : 'Retour'}
              </button>
            </div>
          </div>
        </div>
      </nav>

      {/* Stage */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-4 py-10">
        <div className="text-center animate-fade-up">
          <div className="inline-flex items-center rounded-full border border-indigo-400/30 bg-indigo-500/10 px-3 py-1 text-sm text-indigo-300 mb-5">
            <Sparkles className="h-4 w-4 mr-2" />
            {en ? 'Live demo' : 'Démo en direct'}
          </div>
          <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-white">
            {en ? 'Talk or text our AI, ' : 'Parlez ou écrivez à notre IA, '}
            <span className="text-gradient">{en ? 'right now' : 'maintenant'}</span>
          </h1>
          <p className="mt-4 text-base sm:text-lg text-slate-400 max-w-xl mx-auto">
            {en
              ? 'The same agent that answers our phone calls — by voice or by chat, right in your browser.'
              : 'Le même agent qui répond à nos appels — par la voix ou par chat, directement dans votre navigateur.'}
          </p>
        </div>

        {/* Conversation card */}
        <div
          className="glass-card mt-8 w-full max-w-md p-5 sm:p-6 animate-fade-up"
          style={{ animationDelay: '120ms' }}
        >
          {/* Name + mode toggle */}
          <div className="flex flex-col sm:flex-row gap-3 mb-5">
            <div className="relative flex-1">
              <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-indigo-300 pointer-events-none" />
              <input
                type="text"
                value={visitorName}
                onChange={(e) => setVisitorName(e.target.value)}
                maxLength={40}
                placeholder={en ? 'Your first name (optional)' : 'Votre prénom (optionnel)'}
                className="input-glass pl-9"
              />
            </div>
            <div className="flex p-1 rounded-xl border border-white/10 bg-white/[0.04]">
              {(['voice', 'text'] as Mode[]).map((m) => (
                <button
                  key={m}
                  onClick={() => switchMode(m)}
                  className={`inline-flex items-center px-3 py-2 text-sm font-medium rounded-lg transition-all ${
                    mode === m
                      ? 'bg-gradient-to-r from-indigo-500 to-violet-500 text-white shadow-lg shadow-indigo-500/30'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {m === 'voice' ? <Mic className="h-4 w-4 mr-1.5" /> : <MessageSquare className="h-4 w-4 mr-1.5" />}
                  {m === 'voice' ? (en ? 'Talk' : 'Parler') : (en ? 'Text' : 'Texte')}
                </button>
              ))}
            </div>
          </div>

          {/* ---- VOICE MODE ---- */}
          {mode === 'voice' && (
            <div className="flex flex-col items-center">
              <button
                onClick={onOrbClick}
                disabled={busy}
                aria-label={connected ? (en ? 'End call' : 'Terminer') : en ? 'Start talking' : 'Commencer'}
                className="relative h-60 w-60 flex items-center justify-center group disabled:cursor-wait"
              >
                {/* Glow core — gently pulses when idle, reacts to audio when live */}
                <div
                  ref={glowRef}
                  className={`absolute h-40 w-40 rounded-full bg-gradient-to-br from-indigo-500/50 via-violet-500/40 to-fuchsia-500/50 blur-2xl transition-opacity ${
                    connected ? '' : 'animate-pulse'
                  }`}
                  style={{ opacity: 0.45 }}
                />
                {/* Concentric rings */}
                <div className="absolute h-44 w-44 rounded-full border border-indigo-400/30" />
                <div className="absolute h-52 w-52 rounded-full border border-violet-400/20" />
                <div className="absolute h-60 w-60 rounded-full border border-fuchsia-400/10" />
                {/* Radiating pulse rings — always on; the signature effect */}
                <div className="pointer-events-none absolute h-44 w-44 rounded-full border-2 border-indigo-400/40 animate-ping [animation-duration:2.8s]" />
                <div className="pointer-events-none absolute h-44 w-44 rounded-full border border-fuchsia-400/30 animate-ping [animation-duration:2.8s] [animation-delay:1.4s]" />
                {/* The orb — scales with the live audio level */}
                <div ref={orbScaleRef} className="relative transition-transform duration-75">
                  <OrbGL size={150} ring />
                </div>
                {/* Hover hint to start */}
                {!connected && !busy && (
                  <span className="absolute bottom-1 text-xs text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity">
                    {en ? 'Click to start' : 'Cliquez pour démarrer'}
                  </span>
                )}
              </button>

              {/* Status pill */}
              <div className="mt-4 inline-flex items-center rounded-full border border-white/10 bg-white/[0.05] px-4 py-2 text-sm text-slate-200">
                {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin text-indigo-300" />}
                {connected && (
                  <span
                    className={`live-dot mr-2 !h-2 !w-2 ${
                      agentMode === 'speaking' ? '!bg-fuchsia-400' : '!bg-emerald-400'
                    }`}
                  />
                )}
                {statusLabel()}
              </div>

              {/* Live caption */}
              <p className="mt-4 min-h-[2.5rem] text-center text-sm text-slate-300 leading-relaxed max-w-sm">
                {lastAi ? `“${lastAi}”` : ''}
              </p>

              {connected && (
                <button
                  onClick={stop}
                  className="mt-2 inline-flex items-center px-5 py-2.5 rounded-xl text-sm font-semibold text-white bg-gradient-to-r from-rose-500 to-red-500 shadow-lg shadow-rose-500/30 hover:shadow-rose-500/50 transition-all"
                >
                  <PhoneOff className="h-4 w-4 mr-2" />
                  {en ? 'End call' : 'Terminer'}
                </button>
              )}
            </div>
          )}

          {/* ---- TEXT MODE ---- */}
          {mode === 'text' && (
            <div className="flex flex-col">
              <div className="h-72 overflow-y-auto rounded-xl border border-white/10 bg-[#0b1024]/60 p-3 space-y-3">
                {messages.length === 0 && (
                  <div className="h-full flex flex-col items-center justify-center text-center text-slate-500 px-6">
                    <MessageSquare className="h-7 w-7 mb-2 text-indigo-300/70" />
                    <p className="text-sm">
                      {en
                        ? 'Say hi — ask about pricing, languages or booking a call.'
                        : 'Dites bonjour — posez vos questions sur les tarifs, les langues ou la prise de rendez-vous.'}
                    </p>
                  </div>
                )}
                {messages.map((m, i) => (
                  <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                    <div
                      className={`max-w-[80%] rounded-2xl px-3.5 py-2 text-sm leading-relaxed ${
                        m.role === 'user'
                          ? 'bg-gradient-to-br from-indigo-500 to-violet-500 text-white rounded-br-sm'
                          : 'bg-white/[0.06] border border-white/10 text-slate-200 rounded-bl-sm'
                      }`}
                    >
                      {m.text}
                    </div>
                  </div>
                ))}
                {connected && agentMode === 'speaking' && (
                  <div className="flex justify-start">
                    <div className="rounded-2xl rounded-bl-sm bg-white/[0.06] border border-white/10 px-3.5 py-2.5">
                      <span className="flex gap-1">
                        {[0, 1, 2].map((d) => (
                          <span
                            key={d}
                            className="h-1.5 w-1.5 rounded-full bg-indigo-300 animate-bounce"
                            style={{ animationDelay: `${d * 0.15}s` }}
                          />
                        ))}
                      </span>
                    </div>
                  </div>
                )}
                <div ref={chatEndRef} />
              </div>

              <div className="mt-3 flex items-center gap-2">
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') send();
                  }}
                  placeholder={en ? 'Type a message…' : 'Écrivez un message…'}
                  className="input-glass flex-1"
                />
                <button
                  onClick={send}
                  disabled={!input.trim()}
                  className="inline-flex items-center justify-center h-11 w-11 rounded-xl text-white bg-gradient-to-r from-indigo-500 to-violet-500 shadow-lg shadow-indigo-500/30 hover:shadow-indigo-500/50 transition-all disabled:opacity-40 disabled:pointer-events-none"
                  aria-label={en ? 'Send' : 'Envoyer'}
                >
                  {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
                </button>
              </div>
              <p className="mt-2 text-center text-xs text-slate-500">{statusLabel()}</p>
            </div>
          )}

          {error && (
            <p className="mt-3 text-center text-xs text-rose-300">
              {error}
              {(error.toLowerCase().includes('permission') || error.toLowerCase().includes('microphone')) &&
                (en ? ' — allow microphone access to talk.' : ' — autorisez le micro pour parler.')}
            </p>
          )}
        </div>

        {/* Recording notice. New tab: leaving this page hangs up the call. */}
        <p className="mt-5 flex max-w-md items-start text-sm text-slate-300 leading-relaxed">
          <ShieldCheck className="h-4 w-4 mr-2 mt-0.5 flex-shrink-0 text-indigo-300" />
          <span>
            {en
              ? 'This conversation is recorded and kept for training and quality improvement. Details: '
              : 'Cette conversation est enregistrée et conservée à des fins de formation et d’amélioration de la qualité. Détails : '}
            <a
              href="/privacy"
              target="_blank"
              rel="noopener"
              className="text-indigo-300 underline underline-offset-2 hover:text-indigo-200"
            >
              call-ia.com/privacy
            </a>
          </span>
        </p>

        {/* Hints */}
        <div className="mt-8 flex flex-wrap justify-center gap-3 animate-fade-up" style={{ animationDelay: '260ms' }}>
          {chips.map((chip) => (
            <span
              key={chip.label}
              className="inline-flex items-center rounded-full border border-white/10 bg-white/[0.05] backdrop-blur px-4 py-2 text-sm text-slate-300"
            >
              <chip.icon className="h-4 w-4 mr-2 text-indigo-300" />
              {chip.label}
            </span>
          ))}
        </div>
      </main>
    </div>
  );
};

const Demo = () => (
  <ConversationProvider>
    <DemoInner />
  </ConversationProvider>
);

export default Demo;
