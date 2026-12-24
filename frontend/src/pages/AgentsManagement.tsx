import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  Play,
  Pause,
  Sparkles,
  Crown,
  AlertCircle,
  AlertTriangle,
  CheckCircle,
  X,
  Copy,
  PhoneOutgoing,
  Globe2,
  Cpu,
  Mic,
  BookOpen,
  FileText,
  Link2,
  FlaskConical,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import Select from 'react-select';
import { useLanguage } from '../contexts/LanguageContext';
import { useAdmin } from '../hooks/useAdmin';
import { useUser } from '../contexts/UserContext';
import { api } from '../lib/api';
import VoiceOrb from '../components/fx/VoiceOrb';
import OrbGL from '../components/fx/OrbGL';

interface AgentListItem {
  agent_id: string;
  name: string;
  is_default?: boolean;
  language?: string;
  llm?: string;
  voice_name?: string;
  voice_status?: 'retiring' | 'disabled' | null;
  first_message?: string;
  mode?: 'inbound' | 'outbound' | 'both';
  stats?: { calls: number; minutes: number; successful: number };
}

interface Voice {
  voice_id: string;
  name: string;
  category?: string;
  labels?: Record<string, string>;
  preview_url?: string;
  owned?: boolean; // true for this org's own cloned voices
  source?: 'account' | 'library'; // library = current Voice Library voice (no slot used)
  retiring?: boolean; // ElevenLabs Default voice, gone after retires_on
  retires_on?: string;
  replacement_id?: string; // official successor of a retiring voice
  replacement_name?: string;
  replaces_default?: boolean; // this voice IS an official successor
  disabled?: boolean; // owner disabled it — calls would fail
}

interface AgentForm {
  name: string;
  language: string;
  first_message: string;
  system_prompt: string;
  llm: string;
  temperature: number;
  voice_id: string;
  model_id: string;
  stability: number;
  similarity_boost: number;
  speed: number;
  max_duration_secs: number;
}

// Give each agent a stable, distinct orb colour derived from its id.
const hueFromId = (s = ''): number => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return h;
};

const DEFAULT_FORM: AgentForm = {
  name: '',
  language: 'fr',
  first_message: 'Bonjour {{contact_name}}, ',
  system_prompt: '',
  llm: 'gemini-3.8-flash',
  temperature: 0.5,
  voice_id: '',
  model_id: 'eleven_v4_turbo',
  stability: 0.45,
  similarity_boost: 0.8,
  speed: 0.97,
  max_duration_secs: 300,
};

// Voice quality = TTS model. Quality is the dominant lever on naturalness.
// The live list comes from the backend (GET /api/elevenlabs/llms); this is only
// the fallback used before that response lands or if the call fails.
type TtsModel = { id: string; en: string; fr: string };
const TTS_MODELS_FALLBACK: TtsModel[] = [
  { id: 'eleven_v4_turbo', en: 'Eleven v4 Turbo — most emotive, low latency (recommended)', fr: 'Eleven v4 Turbo — le plus expressif, faible latence (recommandé)' },
  { id: 'eleven_v4', en: 'Eleven v4 — most emotive, full quality (2× cost)', fr: 'Eleven v4 — le plus expressif, qualité maximale (coût ×2)' },
  { id: 'eleven_v3_conversational', en: 'Eleven v3 Conversational — natural & expressive', fr: 'Eleven v3 Conversational — naturelle et expressive' },
  { id: 'eleven_multilingual_v2', en: 'High quality — neutral delivery', fr: 'Haute qualité — ton neutre' },
  { id: 'eleven_turbo_v2_5', en: 'Balanced', fr: 'Équilibré' },
  { id: 'eleven_flash_v2_5', en: 'Fastest — lowest latency', fr: 'Le plus rapide — latence minimale' },
];

const LANGUAGES = [
  { value: 'fr', label: 'Français' },
  { value: 'en', label: 'English' },
  { value: 'es', label: 'Español' },
  { value: 'de', label: 'Deutsch' },
  { value: 'it', label: 'Italiano' },
  { value: 'pt', label: 'Português' },
];

// Read-along pacing for the karaoke highlight (words per second ≈ 120 wpm, a
// clear, comfortable speaking pace) and the minimum length we nudge toward.
const READ_WPS = 2.0;
const MIN_RECORD_SECS = 40;

// Read-aloud enrollment scripts for voice cloning — phonetically varied,
// natural receptionist-style sentences (questions, numbers, a pangram per set
// for sound coverage). ~10 lines ≈ 55-60s at the read-along pace = a clean clone.
// The SCRIPT language is chosen in the modal (independent of the app UI language).
const ENROLLMENT_SCRIPTS: Record<string, string[][]> = {
  en: [
    [
      'Hello, thanks for calling — how can I help you today?',
      'Let me check our availability for next Friday, just one moment please.',
      'Your appointment is confirmed for June fourteenth at ten thirty in the morning.',
      'We also offer delivery and curbside pickup; would you like me to explain the options?',
      'Could I please grab your full name and a phone number to confirm everything?',
      'Perfect, that’s all set — I’ll send a confirmation straight to your email.',
      'The quick brown fox jumps over the lazy dog while the jazz band plays.',
      'Our office is on twelve fifty King Street, just past the old market square.',
      'No trouble at all; I can move that booking to seven o’clock instead.',
      'Thanks so much for your patience — have a wonderful rest of your day!',
    ],
    [
      'Good afternoon! It’s truly a pleasure to hear from you again.',
      'We have a few openings this week — Tuesday morning, or Thursday at four.',
      'How many guests should I expect, and do you prefer a quiet table?',
      'I’ve noted a peanut allergy, so the kitchen will take extra care tonight.',
      'That comes to forty-six dollars and fifty cents, taxes included.',
      'Bright vixens jump; dozy fowl quack — a silly line to warm up the voice.',
      'Would you like a reminder by text message the day before your visit?',
      'Absolutely, I’ll add a note for a window seat and a high chair.',
      'Let me read that back to make sure I have every detail correct.',
      'Wonderful — we look forward to seeing you soon, take good care!',
    ],
  ],
  fr: [
    [
      'Bonjour, merci d’avoir appelé — comment puis-je vous aider aujourd’hui ?',
      'Je vérifie nos disponibilités pour vendredi prochain, un petit instant s’il vous plaît.',
      'Votre rendez-vous est confirmé pour le quatorze juin à dix heures trente du matin.',
      'Nous offrons aussi la livraison et le retrait sur place ; voulez-vous que je vous explique les options ?',
      'Pourriez-vous me donner votre nom complet et un numéro de téléphone pour confirmer ?',
      'Parfait, c’est noté — je vous envoie une confirmation directement par e-mail.',
      'Portez ce vieux whisky au juge blond qui fume tranquillement près du feu.',
      'Notre bureau est au mille deux cent cinquante, rue du Marché, près du vieux port.',
      'Aucun souci, je peux déplacer ce rendez-vous à dix-neuf heures à la place.',
      'Merci beaucoup pour votre patience — passez une très belle fin de journée !',
    ],
    [
      'Bon après-midi ! Ça me fait vraiment plaisir de vous entendre.',
      'Nous avons quelques places cette semaine — mardi matin, ou jeudi à seize heures.',
      'Pour combien de personnes, et préférez-vous une table tranquille ?',
      'J’ai noté une allergie aux arachides ; la cuisine fera très attention ce soir.',
      'Cela fait quarante-six dollars et cinquante cents, taxes incluses.',
      'Le vif zéphyr jubile sur les quais ; voilà une phrase pour réchauffer la voix.',
      'Souhaitez-vous un rappel par message texte la veille de votre visite ?',
      'Bien sûr, j’ajoute une note pour une place près de la fenêtre et une chaise haute.',
      'Laissez-moi vous relire tout ça pour être certaine d’avoir les bons détails.',
      'Magnifique — au plaisir de vous voir bientôt, prenez bien soin de vous !',
    ],
  ],
};

// Starter system prompts — a solid skeleton the user customizes.
const TEMPLATES: Record<string, Record<string, string>> = {
  fr: {
    cold: `Tu es un(e) représentant(e) téléphonique chaleureux(se) et professionnel(le) pour [ENTREPRISE].

Objectif : qualifier l'intérêt de {{contact_name}} pour [OFFRE] et fixer un rendez-vous.

Règles :
- Présente-toi dès le début et demande si le moment convient.
- Pose des questions ouvertes, écoute, et garde tes réponses courtes — une idée à la fois.
- Réponds uniquement à partir des informations fournies ici ; si tu ne sais pas, propose un suivi par un collègue humain.
- Si la personne n'est pas intéressée, remercie-la poliment et termine l'appel.
- Termine toujours en confirmant clairement la prochaine étape (date du rendez-vous ou suivi).`,
    followup: `Tu es un(e) représentant(e) pour [ENTREPRISE] qui rappelle {{contact_name}} suite à un échange précédent au sujet de [SUJET].

Objectif : faire le point, répondre aux questions restantes et conclure ([ACTION : confirmer la commande / fixer le rendez-vous]).

Règles :
- Rappelle le contexte en une phrase, puis laisse la personne parler.
- Sois concis, concret et orienté solution.
- Si une objection revient, reconnais-la et propose une réponse simple.
- Termine en résumant ce qui a été convenu.`,
    support: `Tu es l'assistant(e) de service client de [ENTREPRISE].

Objectif : aider {{contact_name}} à résoudre sa demande du premier coup.

Règles :
- Commence par comprendre précisément le problème avant de proposer une solution.
- Explique les étapes une par une, avec des phrases courtes.
- Réponds uniquement à partir des informations fournies ; sinon, propose de transférer à un agent humain.
- Reste calme et empathique, même si la personne est frustrée.
- Termine en vérifiant que tout est résolu.`,
  },
  en: {
    cold: `You are a warm, professional phone representative for [COMPANY].

Goal: qualify {{contact_name}}'s interest in [OFFER] and book a meeting.

Rules:
- Introduce yourself immediately and ask if it's a good time.
- Ask open questions, listen, and keep answers short — one idea at a time.
- Only answer from the information provided here; if unsure, offer a follow-up from a human colleague.
- If the person isn't interested, thank them politely and end the call.
- Always close by clearly confirming the next step (meeting date or follow-up).`,
    followup: `You are a representative for [COMPANY] calling {{contact_name}} back after a previous conversation about [TOPIC].

Goal: check in, answer remaining questions, and close ([ACTION: confirm the order / book the meeting]).

Rules:
- Recap the context in one sentence, then let the person talk.
- Be concise, concrete and solution-oriented.
- If an objection comes up, acknowledge it and offer a simple answer.
- End by summarizing what was agreed.`,
    support: `You are the customer-service assistant for [COMPANY].

Goal: help {{contact_name}} resolve their request on the first call.

Rules:
- Understand the problem precisely before proposing a solution.
- Explain steps one at a time, in short sentences.
- Only answer from the information provided; otherwise offer to transfer to a human agent.
- Stay calm and empathetic, even if the person is frustrated.
- Close by checking everything is resolved.`,
  },
};

const AgentsManagement = () => {
  const { language } = useLanguage();
  const en = language === 'en';
  const { user } = useUser();
  // Agent Studio is open to org admins/owners (scoped to their org) and to
  // platform staff (who see all agents).
  const isAdmin =
    useAdmin() || user?.orgRole === 'org_admin' || user?.orgRole === 'org_owner';

  const [agents, setAgents] = useState<AgentListItem[]>([]);
  const [modeFilter, setModeFilter] = useState<'all' | 'inbound' | 'outbound'>('all');
  const [voices, setVoices] = useState<Voice[]>([]);
  const [llms, setLlms] = useState<{ id: string; label: string }[]>([]);
  const [ttsModels, setTtsModels] = useState<TtsModel[]>(TTS_MODELS_FALLBACK);
  const [loading, setLoading] = useState(true);

  // AI builder (natural-language → agent config, applied live).
  const [aiAvailable, setAiAvailable] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<AgentForm>(DEFAULT_FORM);
  const [saving, setSaving] = useState(false);
  const [loadingAgent, setLoadingAgent] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Test-call modal.
  const [testAgent, setTestAgent] = useState<AgentListItem | null>(null);
  const [testNumber, setTestNumber] = useState('');
  const [placingCall, setPlacingCall] = useState(false);

  // Voice cloning modal.
  const [showClone, setShowClone] = useState(false);
  const [cloneMode, setCloneMode] = useState<'upload' | 'record'>('upload');
  const [cloneName, setCloneName] = useState('');
  const [cloneFiles, setCloneFiles] = useState<File[]>([]);
  const [cloneConsent, setCloneConsent] = useState(false);
  const [cloneBusy, setCloneBusy] = useState(false);
  // Live mic recording for cloning.
  const [recording, setRecording] = useState(false);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordSecs, setRecordSecs] = useState(0);
  const [script, setScript] = useState<string[]>([]);
  const [scriptLang, setScriptLang] = useState<'fr' | 'en'>('fr');
  const [wordIdx, setWordIdx] = useState(0); // karaoke word pointer
  const [countdown, setCountdown] = useState<number | null>(null);
  const countdownRef = useRef<any>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const recStreamRef = useRef<MediaStream | null>(null);
  const recChunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<any>(null);
  const recStartRef = useRef<number>(0);
  const activeLineRef = useRef<HTMLParagraphElement | null>(null);

  // Simulation ("rehearse a call" — no real dialing) modal.
  const [simAgent, setSimAgent] = useState<AgentListItem | null>(null);
  const [simPersona, setSimPersona] = useState('');
  const [simBusy, setSimBusy] = useState(false);
  const [simResult, setSimResult] = useState<any | null>(null);
  const [simError, setSimError] = useState('');

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [previewingVoice, setPreviewingVoice] = useState<string | null>(null);

  // Knowledge base (per agent, only in edit mode).
  const [kbDocs, setKbDocs] = useState<{ id: string; name: string; type: string }[]>([]);
  const [kbLoading, setKbLoading] = useState(false);
  const [kbKind, setKbKind] = useState<'text' | 'url' | 'file'>('text');
  const [kbName, setKbName] = useState('');
  const [kbValue, setKbValue] = useState('');
  const [kbFile, setKbFile] = useState<File | null>(null);
  const [kbUseRag, setKbUseRag] = useState(true);
  const [kbBusy, setKbBusy] = useState(false);
  const kbFileRef = useRef<HTMLInputElement | null>(null);

  // Pronunciation rules (per agent, edit mode only).
  const [pronList, setPronList] = useState<{ word: string; alias: string }[]>([]);
  const [pronWord, setPronWord] = useState('');
  const [pronAlias, setPronAlias] = useState('');
  const [pronBusy, setPronBusy] = useState(false);

  const flash = (type: 'ok' | 'error', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 6000);
  };

  const load = async () => {
    try {
      const [agentsRes, voicesRes, llmsRes, aiRes] = await Promise.all([
        api.listAgentsDetailed(),
        api.listVoices().catch(() => ({ voices: [] })),
        api.listLlms().catch(() => ({ llms: [] })),
        api.aiStatus().catch(() => ({ available: false })),
      ]);
      setAgents(agentsRes.agents || []);
      setVoices(voicesRes.voices || []);
      setLlms(llmsRes.llms || []);
      if (llmsRes.tts_models?.length) setTtsModels(llmsRes.tts_models);
      setAiAvailable(!!aiRes.available);
    } catch (err: any) {
      flash('error', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    return () => audioRef.current?.pause();
  }, []);

  // Keep the karaoke-highlighted line in view while recording.
  useEffect(() => {
    if (recording) activeLineRef.current?.scrollIntoView({ block: 'nearest' });
  }, [wordIdx, recording]);

  // Grouped picker: own clones, then voices for the agent's language (conversational
  // first), then other languages. Retiring Default
  // voices and owner-disabled voices are hidden — except the one the agent
  // currently uses, shown in a warning group so it can be swapped.
  const voiceOptions = useMemo(() => {
    const toOpt = (v: Voice) => ({ value: v.voice_id, label: v.name, voice: v });
    const score = (v: Voice) =>
      v.labels?.use_case === 'conversational' ? 1 : 0;
    const byScore = (a: Voice, b: Voice) => score(b) - score(a) || a.name.localeCompare(b.name);
    const usable = voices.filter((v) => !v.retiring && !v.disabled);
    const own = usable.filter((v) => v.owned || v.category === 'cloned');
    const rest = usable.filter((v) => !own.includes(v));
    const match = rest.filter((v) => (v.labels?.language || '').startsWith(form.language)).sort(byScore);
    const other = rest.filter((v) => !match.includes(v)).sort(byScore);
    const stale = voices.filter((v) => (v.retiring || v.disabled) && v.voice_id === form.voice_id);
    return [
      { label: en ? 'Your cloned voices' : 'Vos voix clonées', options: own.map(toOpt) },
      {
        label: en ? `Voices for this language (${form.language})` : `Voix pour cette langue (${form.language})`,
        options: match.map(toOpt),
      },
      { label: en ? 'Other languages' : 'Autres langues', options: other.map(toOpt) },
      { label: en ? '⚠ Current voice — unavailable soon' : '⚠ Voix actuelle — bientôt indisponible', options: stale.map(toOpt) },
    ].filter((g) => g.options.length);
  }, [voices, form.language, form.voice_id, en]);
  const flatVoiceOptions = useMemo(() => voiceOptions.flatMap((g) => g.options), [voiceOptions]);

  const previewVoice = (voice: Voice) => {
    if (!voice.preview_url) return;
    if (previewingVoice === voice.voice_id) {
      audioRef.current?.pause();
      setPreviewingVoice(null);
      return;
    }
    audioRef.current?.pause();
    const audio = new Audio(voice.preview_url);
    audioRef.current = audio;
    audio.onended = () => setPreviewingVoice(null);
    audio.play().catch(() => {});
    setPreviewingVoice(voice.voice_id);
  };

  const reloadVoices = async () => {
    try {
      const res = await api.listVoices();
      setVoices(res.voices || []);
      return res.voices || [];
    } catch {
      return voices;
    }
  };

  const pickScript = (lang: 'fr' | 'en' = scriptLang) => {
    const sets = ENROLLMENT_SCRIPTS[lang] || ENROLLMENT_SCRIPTS.en;
    setScript(sets[Math.floor(Math.random() * sets.length)]);
    setWordIdx(0);
  };

  const changeScriptLang = (lang: 'fr' | 'en') => {
    if (recording) stopRecording();
    setScriptLang(lang);
    pickScript(lang);
  };

  const startRecording = async () => {
    if (!script.length) pickScript();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recStreamRef.current = stream;
      recChunksRef.current = [];
      const mr = new MediaRecorder(stream);
      mr.ondataavailable = (e) => {
        if (e.data && e.data.size) recChunksRef.current.push(e.data);
      };
      mr.onstop = () => {
        setRecordedBlob(new Blob(recChunksRef.current, { type: mr.mimeType || 'audio/webm' }));
      };
      mediaRecRef.current = mr;
      setRecordedBlob(null);
      setRecordSecs(0);
      setWordIdx(0);
      recStartRef.current = Date.now();
      mr.start();
      setRecording(true);
      // One sub-second ticker drives the timer AND the karaoke word pointer
      // (a pure function of elapsed time at READ_WPS — no drift, no per-tap state).
      recTimerRef.current = setInterval(() => {
        const elapsed = (Date.now() - recStartRef.current) / 1000;
        setRecordSecs(Math.floor(elapsed));
        setWordIdx(Math.floor(elapsed * READ_WPS));
      }, 150);
    } catch {
      flash('error', en ? 'Could not access the microphone.' : 'Impossible d’accéder au micro.');
    }
  };

  const beginCountdown = () => {
    if (script.length === 0) pickScript();
    setWordIdx(0);
    setCountdown(3);
    countdownRef.current = setInterval(() => {
      setCountdown((c) => {
        if (c === null) return null;
        if (c <= 1) {
          clearInterval(countdownRef.current);
          startRecording();
          return null;
        }
        return c - 1;
      });
    }, 1000);
  };

  const stopRecording = () => {
    if (countdownRef.current) clearInterval(countdownRef.current);
    setCountdown(null);
    try {
      mediaRecRef.current?.stop();
    } catch {
      /* noop */
    }
    recStreamRef.current?.getTracks().forEach((t) => t.stop());
    if (recTimerRef.current) clearInterval(recTimerRef.current);
    setRecording(false);
  };

  const closeClone = () => {
    stopRecording();
    setShowClone(false);
    setRecordedBlob(null);
    setRecordSecs(0);
  };

  const doCloneVoice = async () => {
    const files =
      cloneMode === 'record' && recordedBlob
        ? [new File([recordedBlob], 'recording.webm', { type: recordedBlob.type || 'audio/webm' })]
        : cloneFiles;
    if (!cloneName.trim() || files.length === 0 || !cloneConsent) return;
    setCloneBusy(true);
    try {
      const res = await api.cloneVoice(cloneName.trim(), files, cloneConsent);
      await reloadVoices();
      if (res.voice_id) set('voice_id', res.voice_id); // select the new voice
      flash('ok', en ? 'Voice cloned and selected.' : 'Voix clonée et sélectionnée.');
      closeClone();
      setCloneName('');
      setCloneFiles([]);
      setCloneConsent(false);
    } catch (err: any) {
      flash('error', err.message);
    } finally {
      setCloneBusy(false);
    }
  };

  const deleteOwnedVoice = async (voice: Voice) => {
    if (!window.confirm(en ? `Delete cloned voice "${voice.name}"?` : `Supprimer la voix « ${voice.name} » ?`)) return;
    try {
      await api.deleteVoice(voice.voice_id);
      if (form.voice_id === voice.voice_id) set('voice_id', '');
      await reloadVoices();
      flash('ok', en ? 'Voice deleted.' : 'Voix supprimée.');
    } catch (err: any) {
      flash('error', err.message);
    }
  };

  const openCreate = () => {
    setEditingId(null);
    setForm({ ...DEFAULT_FORM, voice_id: '' });
    setAiPrompt('');
    setShowModal(true);
  };

  const loadKnowledge = async (agentId: string) => {
    setKbLoading(true);
    try {
      const res = await api.listAgentKnowledge(agentId);
      setKbDocs(res.documents || []);
    } catch {
      setKbDocs([]);
    } finally {
      setKbLoading(false);
    }
  };

  const loadPronunciations = async (agentId: string) => {
    try {
      const res = await api.listAgentPronunciations(agentId);
      setPronList(res.pronunciations || []);
    } catch {
      setPronList([]);
    }
  };

  const addPronunciation = async () => {
    if (!editingId || !pronWord.trim() || !pronAlias.trim()) return;
    setPronBusy(true);
    try {
      await api.addAgentPronunciation(editingId, pronWord.trim(), pronAlias.trim());
      setPronWord('');
      setPronAlias('');
      await loadPronunciations(editingId);
    } catch (err: any) {
      flash('error', err.message);
    } finally {
      setPronBusy(false);
    }
  };

  const removePronunciation = async (word: string) => {
    if (!editingId) return;
    setPronBusy(true);
    try {
      await api.removeAgentPronunciation(editingId, word);
      await loadPronunciations(editingId);
    } catch (err: any) {
      flash('error', err.message);
    } finally {
      setPronBusy(false);
    }
  };

  const openEdit = async (agent: AgentListItem) => {
    setEditingId(agent.agent_id);
    setShowModal(true);
    setLoadingAgent(true);
    setKbDocs([]);
    setKbName('');
    setKbValue('');
    setAiPrompt('');
    try {
      const res = await api.getElevenLabsAgent(agent.agent_id);
      const a = res.agent;
      setForm({
        name: a.name ?? '',
        language: a.language ?? 'fr',
        first_message: a.first_message ?? '',
        system_prompt: a.system_prompt ?? '',
        llm: a.llm ?? 'gemini-3.7-flash',
        temperature: a.temperature ?? 0.5,
        voice_id: a.voice_id ?? '',
        model_id: a.model_id ?? 'eleven_v3_conversational',
        stability: a.stability ?? 0.45,
        similarity_boost: a.similarity_boost ?? 0.8,
        speed: a.speed ?? 0.97,
        max_duration_secs: a.max_duration_secs ?? 300,
      });
      loadKnowledge(agent.agent_id);
      setPronList([]);
      setPronWord('');
      setPronAlias('');
      loadPronunciations(agent.agent_id);
    } catch (err: any) {
      flash('error', err.message);
      setShowModal(false);
    } finally {
      setLoadingAgent(false);
    }
  };

  const addKnowledge = async () => {
    if (!editingId) return;
    if (kbKind === 'file') {
      if (!kbFile) return flash('error', en ? 'Choose a file.' : 'Choisissez un fichier.');
      setKbBusy(true);
      try {
        await api.addAgentKnowledgeFile(editingId, kbFile, kbName.trim() || kbFile.name, kbUseRag);
        flash(
          'ok',
          kbUseRag
            ? en
              ? 'File uploaded — indexing for retrieval (ready in a moment).'
              : 'Fichier téléversé — indexation en cours (prêt sous peu).'
            : en
            ? 'File added to knowledge base.'
            : 'Fichier ajouté à la base.'
        );
        setKbFile(null);
        setKbName('');
        if (kbFileRef.current) kbFileRef.current.value = '';
        await loadKnowledge(editingId);
      } catch (err: any) {
        flash('error', err.message);
      } finally {
        setKbBusy(false);
      }
      return;
    }
    if (!kbName.trim()) return flash('error', en ? 'Give the document a name.' : 'Donnez un nom au document.');
    if (!kbValue.trim())
      return flash(
        'error',
        kbKind === 'text'
          ? en
            ? 'Paste some text.'
            : 'Collez du texte.'
          : en
          ? 'Enter a URL.'
          : 'Entrez une URL.'
      );
    setKbBusy(true);
    try {
      const payload =
        kbKind === 'text'
          ? { name: kbName.trim(), text: kbValue.trim() }
          : { name: kbName.trim(), url: kbValue.trim() };
      await api.addAgentKnowledge(editingId, payload);
      flash('ok', en ? 'Knowledge added.' : 'Connaissance ajoutée.');
      setKbName('');
      setKbValue('');
      await loadKnowledge(editingId);
    } catch (err: any) {
      flash('error', err.message);
    } finally {
      setKbBusy(false);
    }
  };

  const removeKnowledge = async (docId: string) => {
    if (!editingId) return;
    setKbBusy(true);
    try {
      await api.removeAgentKnowledge(editingId, docId);
      await loadKnowledge(editingId);
    } catch (err: any) {
      flash('error', err.message);
    } finally {
      setKbBusy(false);
    }
  };

  const set = <K extends keyof AgentForm>(key: K, value: AgentForm[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const missingContactName = !form.first_message.includes('{{contact_name}}');

  // Natural-language → agent config, applied to the live agent immediately.
  const aiBuild = async () => {
    if (!aiPrompt.trim())
      return flash('error', en ? 'Describe what you want first.' : 'Décrivez d’abord ce que vous voulez.');
    setAiBusy(true);
    try {
      const res = await api.aiBuildAgent({
        description: aiPrompt.trim(),
        agent_id: editingId || undefined,
      });
      const a = res.agent || {};
      // Load the applied configuration into the form so it's visible/editable.
      setForm((f) => ({
        name: a.name ?? f.name,
        language: a.language ?? f.language,
        first_message: a.first_message ?? f.first_message,
        system_prompt: a.system_prompt ?? f.system_prompt,
        llm: a.llm ?? f.llm,
        temperature: a.temperature ?? f.temperature,
        voice_id: a.voice_id ?? f.voice_id,
        model_id: a.model_id ?? f.model_id,
        stability: a.stability ?? f.stability,
        similarity_boost: a.similarity_boost ?? f.similarity_boost,
        speed: a.speed ?? f.speed,
        max_duration_secs: a.max_duration_secs ?? f.max_duration_secs,
      }));
      if (res.created && res.agent_id) {
        // Switch the modal to edit the freshly-created (and live) agent.
        setEditingId(res.agent_id);
        loadKnowledge(res.agent_id);
      }
      setAiPrompt('');
      flash(
        'ok',
        res.created
          ? en
            ? 'Agent created and live. Tweak anything below if needed.'
            : 'Agent créé et en ligne. Ajustez ci-dessous au besoin.'
          : en
          ? 'Agent updated and live.'
          : 'Agent mis à jour et en ligne.'
      );
      load(); // refresh the cards in the background
    } catch (err: any) {
      flash('error', err.message);
    } finally {
      setAiBusy(false);
    }
  };

  const changeMode = async (agent: AgentListItem, mode: 'inbound' | 'outbound' | 'both') => {
    setAgents((as) => as.map((a) => (a.agent_id === agent.agent_id ? { ...a, mode } : a)));
    try {
      await api.setAgentMode(agent.agent_id, mode);
    } catch (err: any) {
      flash('error', err.message);
      load();
    }
  };

  const save = async () => {
    if (!form.name.trim()) return flash('error', en ? 'Give the agent a name.' : 'Donnez un nom à l’agent.');
    if (!form.voice_id) return flash('error', en ? 'Pick a voice.' : 'Choisissez une voix.');
    if (!form.system_prompt.trim())
      return flash('error', en ? 'Write a system prompt.' : 'Rédigez une consigne système.');
    if (!form.first_message.trim())
      return flash('error', en ? 'Write a first message.' : 'Rédigez un premier message.');

    setSaving(true);
    try {
      if (editingId) {
        await api.updateElevenLabsAgent(editingId, form);
        flash('ok', en ? 'Agent updated.' : 'Agent mis à jour.');
      } else {
        await api.createElevenLabsAgent(form);
        flash('ok', en ? `Agent “${form.name}” created.` : `Agent « ${form.name} » créé.`);
      }
      setShowModal(false);
      setLoading(true);
      await load();
    } catch (err: any) {
      flash('error', err.message);
    } finally {
      setSaving(false);
    }
  };

  const duplicate = async (agent: AgentListItem) => {
    setBusyId(agent.agent_id);
    try {
      await api.duplicateElevenLabsAgent(agent.agent_id);
      flash('ok', en ? `“${agent.name}” duplicated.` : `« ${agent.name} » dupliqué.`);
      setLoading(true);
      await load();
    } catch (err: any) {
      flash('error', err.message);
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (agent: AgentListItem) => {
    if (
      !window.confirm(
        en
          ? `Delete agent “${agent.name}”? This can’t be undone.`
          : `Supprimer l’agent « ${agent.name} » ? Action irréversible.`
      )
    )
      return;
    setBusyId(agent.agent_id);
    try {
      await api.deleteElevenLabsAgent(agent.agent_id);
      flash('ok', en ? 'Agent deleted.' : 'Agent supprimé.');
      setAgents((a) => a.filter((x) => x.agent_id !== agent.agent_id));
    } catch (err: any) {
      flash('error', err.message);
    } finally {
      setBusyId(null);
    }
  };

  const placeTestCall = async () => {
    if (!testAgent || !testNumber.trim()) return;
    setPlacingCall(true);
    try {
      await api.makeCall(testNumber.trim(), en ? 'Test call' : 'Appel test', testAgent.agent_id);
      flash(
        'ok',
        en
          ? `Test call with “${testAgent.name}” started — your phone should ring. Recording & transcript will appear in Outbound Calls.`
          : `Appel test avec « ${testAgent.name} » lancé — votre téléphone devrait sonner. Enregistrement et transcription dans Appels Sortants.`
      );
      setTestAgent(null);
      setTestNumber('');
    } catch (err: any) {
      flash('error', err.message);
    } finally {
      setPlacingCall(false);
    }
  };

  const openSimulation = (agent: AgentListItem) => {
    setSimAgent(agent);
    setSimPersona('');
    setSimResult(null);
    setSimError('');
  };

  const runSimulation = async () => {
    if (!simAgent || !simPersona.trim()) return;
    setSimBusy(true);
    setSimError('');
    setSimResult(null);
    try {
      const res = await api.simulateAgent(simAgent.agent_id, {
        persona: simPersona.trim(),
        language: simAgent.language || 'fr',
      });
      setSimResult(res);
    } catch (err: any) {
      setSimError(err.message || (en ? 'Simulation failed' : 'Échec de la simulation'));
    } finally {
      setSimBusy(false);
    }
  };

  if (!isAdmin) {
    return (
      <div className="flex-1 flex items-center justify-center text-slate-400">
        {en ? 'Admin access required.' : 'Accès administrateur requis.'}
      </div>
    );
  }

  const selectedVoice = voices.find((v) => v.voice_id === form.voice_id);
  const langLabel = (code?: string) => LANGUAGES.find((l) => l.value === code)?.label || code;

  // Account-wide totals for the header summary strip.
  const summary = agents.reduce(
    (acc, a) => {
      const s = a.stats || { calls: 0, minutes: 0, successful: 0 };
      acc.calls += s.calls;
      acc.minutes += s.minutes;
      acc.successful += s.successful;
      return acc;
    },
    { calls: 0, minutes: 0, successful: 0 }
  );
  const avgSuccess = summary.calls ? Math.round((summary.successful / summary.calls) * 100) : null;

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="flex justify-between items-center mb-6">
        <div>
          <h1 className="text-2xl font-bold text-white">
            {en ? 'Agent Studio' : 'Studio d’Agents'}
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            {en
              ? 'Create, fine-tune and test the AI agents that run your calls.'
              : 'Créez, affinez et testez les agents IA qui mènent vos appels.'}
          </p>
        </div>
        <button onClick={openCreate} className="btn-primary px-4 py-2 text-sm">
          <Plus className="h-5 w-5 mr-2" />
          {en ? 'New agent' : 'Nouvel agent'}
        </button>
      </div>

      {!loading && agents.length > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
          {[
            { l: en ? 'Agents' : 'Agents', v: agents.length, c: 'text-white' },
            { l: en ? 'Calls this month' : 'Appels ce mois', v: summary.calls, c: 'text-white' },
            { l: en ? 'Minutes' : 'Minutes', v: summary.minutes, c: 'text-white' },
            {
              l: en ? 'Avg. success' : 'Succès moyen',
              v: avgSuccess === null ? '—' : `${avgSuccess}%`,
              c: avgSuccess !== null && avgSuccess >= 50 ? 'text-emerald-300' : 'text-amber-300',
            },
          ].map((s) => (
            <div key={s.l} className="glass-card p-4">
              <p className="text-xs text-slate-500">{s.l}</p>
              <p className={`mt-1 text-2xl font-bold ${s.c}`}>{s.v}</p>
            </div>
          ))}
        </div>
      )}

      {feedback && (
        <div
          className={`mb-4 flex items-center rounded-xl p-3 text-sm border ${
            feedback.type === 'ok'
              ? 'bg-emerald-500/10 text-emerald-300 border-emerald-400/30'
              : 'bg-rose-500/10 text-rose-300 border-rose-400/30'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle className="h-5 w-5 mr-2 flex-shrink-0" />
          ) : (
            <AlertCircle className="h-5 w-5 mr-2 flex-shrink-0" />
          )}
          {feedback.text}
        </div>
      )}

      {!loading && agents.length > 0 && (
        <div className="flex items-center gap-2 mb-4">
          {(['all', 'outbound', 'inbound'] as const).map((f) => (
            <button
              key={f}
              onClick={() => setModeFilter(f)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border capitalize transition-colors ${
                modeFilter === f
                  ? 'bg-gradient-to-r from-indigo-500 to-violet-500 text-white border-transparent'
                  : 'bg-white/5 text-slate-400 border-white/10 hover:text-white'
              }`}
            >
              {f === 'all' ? (en ? 'All' : 'Tous') : f === 'inbound' ? (en ? 'Inbound' : 'Entrant') : (en ? 'Outbound' : 'Sortant')}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-16">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-400" />
        </div>
      ) : agents.length === 0 ? (
        <div className="glass-card p-12 text-center text-slate-500">
          <VoiceOrb size={48} live={false} className="mx-auto mb-3 opacity-70" />
          <p className="text-sm">
            {en ? 'No agents yet. Create your first one.' : 'Aucun agent. Créez le premier.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5">
          {agents
            .filter((a) => {
              const m = a.mode || 'outbound';
              if (modeFilter === 'all') return true;
              if (modeFilter === 'inbound') return m === 'inbound' || m === 'both';
              return m === 'outbound' || m === 'both';
            })
            .map((agent) => {
            const stats = agent.stats || { calls: 0, minutes: 0, successful: 0 };
            const successRate = stats.calls ? Math.round((stats.successful / stats.calls) * 100) : null;
            const accentHue = (265 + hueFromId(agent.agent_id)) % 360;
            return (
              <div
                key={agent.agent_id}
                className="group relative glass-card glass-card-hover p-5 flex flex-col overflow-hidden"
              >
                {/* Per-agent themed glow */}
                <div
                  className="absolute -top-14 -right-14 h-44 w-44 rounded-full blur-3xl opacity-20 group-hover:opacity-40 transition-opacity duration-500 pointer-events-none"
                  style={{ background: `hsl(${accentHue}, 85%, 60%)` }}
                  aria-hidden="true"
                />

                <div className="relative flex items-start justify-between">
                  <OrbGL size={58} ring hue={hueFromId(agent.agent_id)} />
                  {agent.is_default && (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-500/15 text-amber-300 border border-amber-400/25">
                      <Crown className="h-3 w-3 mr-1" />
                      {en ? 'Default' : 'Par défaut'}
                    </span>
                  )}
                </div>

                <h3 className="relative mt-4 text-lg font-semibold text-white truncate">{agent.name}</h3>

                {/* Config chips */}
                <div className="relative mt-2 flex flex-wrap gap-1.5">
                  {/* Mode tag (inbound / outbound / both) — sets the Studio filter. */}
                  <select
                    value={agent.mode || 'outbound'}
                    onChange={(e) => changeMode(agent, e.target.value as any)}
                    title={en ? 'How this agent is used' : 'Usage de cet agent'}
                    className={`text-xs px-2 py-0.5 rounded-full border bg-transparent outline-none cursor-pointer ${
                      (agent.mode || 'outbound') === 'inbound'
                        ? 'border-emerald-400/30 text-emerald-300'
                        : (agent.mode === 'both')
                        ? 'border-violet-400/30 text-violet-300'
                        : 'border-white/15 text-slate-400'
                    }`}
                  >
                    <option value="outbound" className="bg-[#10162e] text-white">{en ? 'Outbound' : 'Sortant'}</option>
                    <option value="inbound" className="bg-[#10162e] text-white">{en ? 'Inbound' : 'Entrant'}</option>
                    <option value="both" className="bg-[#10162e] text-white">{en ? 'Both' : 'Les deux'}</option>
                  </select>
                  {agent.language && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs bg-sky-500/15 text-sky-300 border border-sky-400/20">
                      <Globe2 className="h-3 w-3 mr-1" />
                      {langLabel(agent.language)}
                    </span>
                  )}
                  {agent.voice_name && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs bg-fuchsia-500/15 text-fuchsia-300 border border-fuchsia-400/20">
                      <Mic className="h-3 w-3 mr-1" />
                      {agent.voice_name.split(' - ')[0]}
                    </span>
                  )}
                  {agent.voice_status && (
                    <span
                      title={
                        agent.voice_status === 'disabled'
                          ? en ? 'Voice disabled by its owner — calls fail. Edit the agent to pick a new voice.' : 'Voix désactivée — les appels échouent. Modifiez l’agent pour choisir une voix.'
                          : en ? 'ElevenLabs retires this voice on 2026-12-31. Edit the agent to switch.' : 'ElevenLabs retire cette voix le 2026-12-31. Modifiez l’agent pour changer.'
                      }
                      className="inline-flex items-center px-2 py-0.5 rounded-full text-xs bg-rose-500/15 text-rose-300 border border-rose-400/30"
                    >
                      ⚠ {agent.voice_status === 'disabled' ? (en ? 'Voice disabled' : 'Voix désactivée') : (en ? 'Voice retiring Dec 31' : 'Voix retirée le 31 déc.')}
                    </span>
                  )}
                  {agent.llm && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs bg-indigo-500/15 text-indigo-300 border border-indigo-400/20">
                      <Cpu className="h-3 w-3 mr-1" />
                      {agent.llm}
                    </span>
                  )}
                </div>

                {agent.first_message && (
                  <p className="relative mt-3 text-xs text-slate-500 italic line-clamp-2">
                    “{agent.first_message}”
                  </p>
                )}

                {/* This month's performance — stat tiles */}
                <div className="relative mt-4 grid grid-cols-3 gap-2">
                  <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] px-2 py-2 text-center">
                    <p className="text-base font-bold text-white leading-none">{stats.calls}</p>
                    <p className="mt-1 text-[10px] text-slate-500">{en ? 'calls' : 'appels'}</p>
                  </div>
                  <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] px-2 py-2 text-center">
                    <p className="text-base font-bold text-white leading-none">{stats.minutes}</p>
                    <p className="mt-1 text-[10px] text-slate-500">min</p>
                  </div>
                  <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] px-2 py-2 text-center">
                    <p
                      className={`text-base font-bold leading-none ${
                        successRate === null
                          ? 'text-slate-500'
                          : successRate >= 50
                          ? 'text-emerald-300'
                          : 'text-amber-300'
                      }`}
                    >
                      {successRate === null ? '—' : `${successRate}%`}
                    </p>
                    <p className="mt-1 text-[10px] text-slate-500">{en ? 'success' : 'succès'}</p>
                  </div>
                </div>

                <div className="relative mt-4 flex gap-2">
                  <button
                    onClick={() => openEdit(agent)}
                    className="flex-1 inline-flex items-center justify-center px-3 py-2 text-sm font-medium rounded-lg border border-white/15 text-slate-200 hover:bg-white/10 transition-colors"
                  >
                    <Pencil className="h-4 w-4 mr-2" />
                    {en ? 'Fine-tune' : 'Affiner'}
                  </button>
                  <button
                    onClick={() => openSimulation(agent)}
                    title={en ? 'Simulate a call (no dialing)' : 'Simuler un appel (sans appeler)'}
                    className="px-3 py-2 rounded-lg border border-indigo-400/30 text-indigo-300 hover:bg-indigo-500/10 transition-colors"
                  >
                    <FlaskConical className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => {
                      setTestAgent(agent);
                      setTestNumber('');
                    }}
                    title={en ? 'Test call' : 'Appel test'}
                    className="px-3 py-2 rounded-lg border border-emerald-400/30 text-emerald-300 hover:bg-emerald-500/10 transition-colors"
                  >
                    <PhoneOutgoing className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => duplicate(agent)}
                    disabled={busyId === agent.agent_id}
                    title={en ? 'Duplicate' : 'Dupliquer'}
                    className="px-3 py-2 rounded-lg border border-white/15 text-slate-300 hover:bg-white/10 disabled:opacity-40 transition-colors"
                  >
                    <Copy className="h-4 w-4" />
                  </button>
                  {!agent.is_default && (
                    <button
                      onClick={() => remove(agent)}
                      disabled={busyId === agent.agent_id}
                      title={en ? 'Delete' : 'Supprimer'}
                      className="px-3 py-2 rounded-lg border border-rose-400/30 text-rose-300 hover:bg-rose-500/10 disabled:opacity-40 transition-colors"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Test-call modal */}
      {testAgent && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center">
          <div className="glass-modal w-full max-w-md m-4 p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-white flex items-center">
                <PhoneOutgoing className="h-5 w-5 mr-2 text-emerald-300" />
                {en ? 'Test call with' : 'Appel test avec'} “{testAgent.name}”
              </h2>
              <button onClick={() => setTestAgent(null)} className="text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-sm text-slate-400 mb-4">
              {en
                ? 'Enter your own number — the agent calls you so you can hear exactly how it sounds. The call counts toward your minutes.'
                : 'Entrez votre propre numéro — l’agent vous appelle pour que vous entendiez exactement son rendu. L’appel compte dans vos minutes.'}
            </p>
            <input
              type="tel"
              value={testNumber}
              onChange={(e) => setTestNumber(e.target.value)}
              placeholder="+1 202 555 0123"
              className="input-glass mb-4"
              autoFocus
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setTestAgent(null)}
                className="px-4 py-2 rounded-xl border border-white/15 text-sm font-medium text-slate-200 hover:bg-white/10"
              >
                {en ? 'Cancel' : 'Annuler'}
              </button>
              <button
                onClick={placeTestCall}
                disabled={placingCall || !testNumber.trim()}
                className="btn-primary px-5 py-2 text-sm"
              >
                {placingCall ? (en ? 'Calling…' : 'Appel…') : en ? 'Call me' : 'Appelez-moi'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Simulation ("rehearse a call") modal */}
      {simAgent && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-start justify-center overflow-y-auto py-8">
          <div className="glass-modal w-full max-w-2xl m-4 p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-white flex items-center">
                <FlaskConical className="h-5 w-5 mr-2 text-indigo-300" />
                {en ? 'Simulate a call with' : 'Simuler un appel avec'} “{simAgent.name}”
              </h2>
              <button onClick={() => setSimAgent(null)} className="text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-sm text-slate-400 mb-4">
              {en
                ? 'Describe the person the agent will talk to. The agent runs its real prompt, knowledge & tools against an AI playing that role — no phone call, no minutes used.'
                : 'Décrivez la personne à qui l’agent va parler. L’agent utilise son vrai prompt, ses connaissances et ses outils face à une IA qui joue ce rôle — aucun appel, aucune minute utilisée.'}
            </p>
            <textarea
              value={simPersona}
              onChange={(e) => setSimPersona(e.target.value)}
              rows={3}
              placeholder={
                en
                  ? 'e.g. A busy, skeptical customer who is happy with their current provider but could be tempted by a better price; eventually asks to be called back tomorrow.'
                  : 'ex. Un client occupé et sceptique, satisfait de son fournisseur actuel mais tenté par un meilleur prix ; finit par demander un rappel demain.'
              }
              className="input-glass mb-4"
              autoFocus
            />
            <div className="flex justify-end gap-2 mb-4">
              <button
                onClick={() => setSimAgent(null)}
                className="px-4 py-2 rounded-xl border border-white/15 text-sm font-medium text-slate-200 hover:bg-white/10"
              >
                {en ? 'Close' : 'Fermer'}
              </button>
              <button
                onClick={runSimulation}
                disabled={simBusy || !simPersona.trim()}
                className="btn-primary px-5 py-2 text-sm inline-flex items-center"
              >
                {simBusy ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    {en ? 'Simulating…' : 'Simulation…'}
                  </>
                ) : (
                  en ? 'Run simulation' : 'Lancer la simulation'
                )}
              </button>
            </div>

            {simError && (
              <div className="mb-4 flex items-center text-sm text-rose-300 bg-rose-500/10 border border-rose-400/30 rounded-lg px-3 py-2">
                <AlertCircle className="h-4 w-4 mr-2 flex-shrink-0" />
                {simError}
              </div>
            )}

            {simBusy && (
              <p className="text-xs text-slate-500 mb-2">
                {en
                  ? 'Running a full conversation — this can take up to a minute.'
                  : 'Conversation complète en cours — cela peut prendre jusqu’à une minute.'}
              </p>
            )}

            {simResult && (
              <div className="space-y-4">
                {/* Outcome summary */}
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`text-xs px-2.5 py-1 rounded-full border ${
                      simResult.call_successful === 'success'
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/25'
                        : simResult.call_successful === 'failure'
                        ? 'bg-rose-500/15 text-rose-300 border-rose-400/25'
                        : 'bg-white/5 text-slate-300 border-white/10'
                    }`}
                  >
                    {en ? 'Outcome: ' : 'Résultat : '}
                    {simResult.call_successful || '—'}
                  </span>
                  {Object.entries(simResult.evaluation || {}).map(([id, v]: any) => (
                    <span
                      key={id}
                      title={v.rationale}
                      className={`text-xs px-2.5 py-1 rounded-full border ${
                        v.result === 'success'
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/25'
                          : 'bg-amber-500/15 text-amber-300 border-amber-400/25'
                      }`}
                    >
                      {id}: {v.result}
                    </span>
                  ))}
                </div>

                {simResult.summary && (
                  <p className="text-sm text-slate-300 bg-white/[0.03] border border-white/[0.06] rounded-lg p-3">
                    {simResult.summary}
                  </p>
                )}

                {/* Captured data (what the lead workflow would store) */}
                {simResult.data_collection && Object.keys(simResult.data_collection).length > 0 && (
                  <div>
                    <p className="text-[11px] uppercase tracking-wide text-slate-500 mb-1.5">
                      {en ? 'Captured data' : 'Données captées'}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {Object.entries(simResult.data_collection).map(([k, val]: any) => (
                        <span
                          key={k}
                          className="text-[11px] px-2 py-0.5 rounded-md bg-indigo-500/10 text-indigo-200 border border-indigo-400/20"
                        >
                          {k}: {String(val)}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Transcript */}
                <div>
                  <p className="text-[11px] uppercase tracking-wide text-slate-500 mb-1.5">
                    {en ? 'Transcript' : 'Transcription'}
                  </p>
                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                    {(simResult.transcript || []).map((t: any, i: number) => (
                      <div
                        key={i}
                        className={`text-sm rounded-lg px-3 py-2 ${
                          t.role === 'agent'
                            ? 'bg-indigo-500/10 border border-indigo-400/15 text-slate-200'
                            : 'bg-white/[0.04] border border-white/[0.06] text-slate-300'
                        }`}
                      >
                        <span className="text-[10px] uppercase tracking-wide text-slate-500 mr-2">
                          {t.role === 'agent' ? (en ? 'Agent' : 'Agent') : (en ? 'Caller' : 'Client')}
                        </span>
                        {t.message}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Voice cloning modal (above the Studio modal) */}
      {showClone && (
        <div className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-sm flex items-start justify-center overflow-y-auto py-8">
          <div className="glass-modal w-full max-w-md m-4 p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-white flex items-center">
                <Mic className="h-5 w-5 mr-2 text-indigo-300" />
                {en ? 'Clone a voice' : 'Cloner une voix'}
              </h2>
              <button onClick={closeClone} className="text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-sm text-slate-400 mb-4">
              {en
                ? 'Record or upload ~1–3 minutes of clean audio of a single speaker. The cloned voice is private to your workspace and appears in the picker instantly.'
                : 'Enregistrez ou téléversez ~1 à 3 minutes d’audio clair d’une seule personne. La voix clonée est privée à votre espace et apparaît aussitôt dans la liste.'}
            </p>
            <div className="space-y-3">
              <input
                value={cloneName}
                onChange={(e) => setCloneName(e.target.value)}
                placeholder={en ? 'Voice name (e.g. Sophie — reception)' : 'Nom de la voix (ex. Sophie — accueil)'}
                className="input-glass text-sm"
              />

              {/* Source toggle: record live or upload a file */}
              <div className="flex gap-1.5">
                {(['record', 'upload'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => { if (recording) stopRecording(); setCloneMode(m); if (m === 'record' && script.length === 0) pickScript(); }}
                    className={`px-3 py-1 text-xs rounded-lg border transition-colors ${
                      cloneMode === m
                        ? 'border-indigo-400/50 bg-indigo-500/15 text-indigo-200'
                        : 'border-white/10 text-slate-400 hover:bg-white/5'
                    }`}
                  >
                    {m === 'record' ? (en ? 'Record' : 'Enregistrer') : en ? 'Upload file' : 'Téléverser'}
                  </button>
                ))}
              </div>

              {cloneMode === 'record' ? (() => {
                // Word offsets so the karaoke highlight can be a pure function of
                // the elapsed-time word pointer (wordIdx).
                const wordStarts: number[] = [];
                let totalWords = 0;
                for (const s of script) {
                  wordStarts.push(totalWords);
                  totalWords += s.trim().split(/\s+/).filter(Boolean).length;
                }
                let activeSentence = 0;
                for (let i = script.length - 1; i >= 0; i--) {
                  if (wordIdx >= wordStarts[i]) { activeSentence = i; break; }
                }
                const readProgress = totalWords ? Math.min(100, (wordIdx / totalWords) * 100) : 0;
                const enough = recordSecs >= MIN_RECORD_SECS || (totalWords > 0 && wordIdx >= totalWords);
                return (
                <div className="space-y-3">
                  {/* Read-along script — a karaoke word highlight sets the pace */}
                  {script.length > 0 && (
                    <div className="rounded-xl border border-indigo-400/20 bg-indigo-500/[0.06] p-4">
                      <div className="flex items-center justify-between mb-2">
                        <p className="text-[11px] uppercase tracking-wide text-indigo-300/80">
                          {recording
                            ? (en ? 'Follow the highlighted word' : 'Suivez le mot surligné')
                            : (en ? 'You’ll read this aloud' : 'Vous lirez ceci à voix haute')}
                        </p>
                        {!recording && countdown === null && (
                          <div className="flex items-center gap-2">
                            {/* Script language (independent of the app UI language) */}
                            <div className="flex rounded-lg border border-white/10 overflow-hidden">
                              {(['fr', 'en'] as const).map((l) => (
                                <button
                                  key={l}
                                  type="button"
                                  onClick={() => changeScriptLang(l)}
                                  className={`px-2 py-0.5 text-[11px] ${
                                    scriptLang === l ? 'bg-indigo-500/25 text-indigo-200' : 'text-slate-400 hover:bg-white/5'
                                  }`}
                                >
                                  {l.toUpperCase()}
                                </button>
                              ))}
                            </div>
                            <button
                              type="button"
                              onClick={() => pickScript()}
                              title={en ? 'Different sentences' : 'Autres phrases'}
                              className="text-slate-400 hover:text-indigo-300"
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                      <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                        {script.map((s, i) => {
                          const words = s.trim().split(/\s+/).filter(Boolean);
                          return (
                            <p
                              key={i}
                              ref={i === activeSentence ? activeLineRef : null}
                              className={`text-sm leading-relaxed ${
                                !recording && i === 0 ? 'text-slate-300' : ''
                              }`}
                            >
                              {words.map((w, j) => {
                                const g = wordStarts[i] + j;
                                const cls = !recording
                                  ? 'text-slate-400'
                                  : g === wordIdx
                                  ? 'text-white bg-indigo-500/50 rounded px-1 py-0.5'
                                  : g < wordIdx
                                  ? 'text-slate-300'
                                  : 'text-slate-600';
                                return (
                                  <span key={j} className={cls}>
                                    {w}{' '}
                                  </span>
                                );
                              })}
                            </p>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
                    {countdown !== null ? (
                      <div className="text-center py-3">
                        <p className="text-4xl font-bold text-white tabular-nums">{countdown}</p>
                        <p className="text-xs text-slate-500 mt-1">{en ? 'Get ready…' : 'Préparez-vous…'}</p>
                      </div>
                    ) : !recording ? (
                      <div className="text-center">
                        <button
                          type="button"
                          onClick={beginCountdown}
                          className="inline-flex items-center px-4 py-2 rounded-xl bg-rose-500/15 border border-rose-400/30 text-rose-300 hover:bg-rose-500/25 text-sm font-medium"
                        >
                          <Mic className="h-4 w-4 mr-2" />
                          {recordedBlob ? (en ? 'Record again' : 'Réenregistrer') : en ? 'Start recording' : 'Démarrer'}
                        </button>
                        {recordedBlob && (
                          <div className="mt-3">
                            <audio controls src={URL.createObjectURL(recordedBlob)} className="w-full h-9" />
                            <p className="text-[11px] text-emerald-300/80 mt-1">
                              ✓ {en ? `Recorded ${recordSecs}s — ready to clone` : `Enregistré ${recordSecs}s — prêt à cloner`}
                            </p>
                          </div>
                        )}
                        {!recordedBlob && (
                          <p className="text-[11px] text-slate-500 mt-2">
                            {en
                              ? 'Tap start, then read along — keep pace with the highlighted word.'
                              : 'Démarrez, puis lisez en suivant le mot surligné pour le rythme.'}
                          </p>
                        )}
                      </div>
                    ) : (
                      <div>
                        <div className="h-2 rounded-full bg-white/10 overflow-hidden mb-2">
                          <div
                            className={`h-full transition-all duration-200 ${
                              enough ? 'bg-gradient-to-r from-emerald-500 to-teal-500' : 'bg-gradient-to-r from-indigo-500 to-violet-500'
                            }`}
                            style={{ width: `${readProgress}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-sm text-white flex items-center tabular-nums">
                            <span className="h-2.5 w-2.5 rounded-full bg-rose-400 mr-2 animate-pulse" />
                            {Math.floor(recordSecs / 60)}:{String(recordSecs % 60).padStart(2, '0')}
                          </span>
                          <button
                            type="button"
                            onClick={stopRecording}
                            className={`px-3 py-1.5 rounded-lg text-sm font-medium border ${
                              enough
                                ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                                : 'border-white/15 text-slate-200 hover:bg-white/10'
                            }`}
                          >
                            {enough ? (en ? '✓ Stop — got enough' : '✓ Arrêter — c’est bon') : en ? 'Stop' : 'Arrêter'}
                          </button>
                        </div>
                        {enough && (
                          <p className="text-[11px] text-emerald-300/80 mt-2">
                            {en
                              ? 'Enough for a great clone — finish the lines or stop anytime.'
                              : 'Assez pour un bon clone — terminez les phrases ou arrêtez quand vous voulez.'}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
                );
              })() : (
                <>
                  <input
                    type="file"
                    accept=".mp3,.wav,.m4a,.ogg,.flac,.webm,audio/*"
                    multiple
                    onChange={(e) => setCloneFiles(Array.from(e.target.files || []))}
                    className="block w-full text-sm text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-indigo-500/20 file:text-indigo-200 file:text-xs hover:file:bg-indigo-500/30 cursor-pointer"
                  />
                  {cloneFiles.length > 0 && (
                    <p className="text-[11px] text-slate-500">
                      {cloneFiles.length} {en ? 'file(s) selected' : 'fichier(s) sélectionné(s)'}
                    </p>
                  )}
                </>
              )}

              <label className="flex items-start gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cloneConsent}
                  onChange={(e) => setCloneConsent(e.target.checked)}
                  className="mt-0.5 accent-indigo-500"
                />
                <span>
                  {en
                    ? 'I confirm I have the right and permission to clone this voice.'
                    : 'Je confirme avoir le droit et la permission de cloner cette voix.'}
                </span>
              </label>
              <div className="flex justify-end gap-2 pt-1">
                <button onClick={closeClone} className="px-4 py-2 rounded-xl border border-white/15 text-sm text-slate-200 hover:bg-white/10">
                  {en ? 'Cancel' : 'Annuler'}
                </button>
                <button
                  onClick={doCloneVoice}
                  disabled={
                    cloneBusy || !cloneName.trim() || !cloneConsent || recording ||
                    (cloneMode === 'record' ? !recordedBlob : cloneFiles.length === 0)
                  }
                  className="btn-primary px-5 py-2 text-sm"
                >
                  {cloneBusy ? (en ? 'Cloning…' : 'Clonage…') : en ? 'Clone voice' : 'Cloner la voix'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Studio modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-start justify-center overflow-y-auto py-8">
          <div className="glass-modal w-full max-w-2xl m-4 p-6">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-xl font-semibold text-white flex items-center">
                <Sparkles className="h-5 w-5 mr-2 text-indigo-300" />
                {editingId
                  ? en
                    ? 'Fine-tune agent'
                    : 'Affiner l’agent'
                  : en
                  ? 'Create a new agent'
                  : 'Créer un nouvel agent'}
              </h2>
              <button onClick={() => setShowModal(false)} className="text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>

            {loadingAgent ? (
              <div className="flex justify-center py-16">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-400" />
              </div>
            ) : (
              <div className="space-y-5">
                {/* AI builder — natural language → live agent config */}
                {aiAvailable && (
                  <div className="rounded-xl border border-indigo-400/30 bg-gradient-to-br from-indigo-500/10 to-fuchsia-500/10 p-4">
                    <div className="flex items-center mb-1.5">
                      <Sparkles className="h-4 w-4 mr-2 text-indigo-300" />
                      <p className="text-sm font-medium text-indigo-100">
                        {editingId
                          ? en
                            ? 'Fine-tune with AI'
                            : 'Affiner avec l’IA'
                          : en
                          ? 'Build with AI'
                          : 'Créer avec l’IA'}
                      </p>
                    </div>
                    <p className="text-xs text-slate-400 mb-2">
                      {editingId
                        ? en
                          ? 'Describe a change in plain language — it’s written and applied to the live agent instantly.'
                          : 'Décrivez un changement en langage clair — rédigé et appliqué à l’agent en direct instantanément.'
                        : en
                        ? 'Describe the agent you want — the whole configuration is written and the agent goes live instantly.'
                        : 'Décrivez l’agent voulu — toute la configuration est rédigée et l’agent est mis en ligne instantanément.'}
                    </p>
                    <textarea
                      value={aiPrompt}
                      onChange={(e) => setAiPrompt(e.target.value)}
                      rows={3}
                      placeholder={
                        editingId
                          ? en
                            ? 'e.g. Make it more casual and add a step to handle the price objection.'
                            : 'ex. Rends-le plus décontracté et ajoute une étape pour gérer l’objection du prix.'
                          : en
                          ? 'e.g. Warm, friendly agent that sells home internet, focuses on saving money, and books an appointment.'
                          : 'ex. Agent chaleureux et souriant qui vend l’Internet résidentiel, met l’accent sur les économies et fixe un rendez-vous.'
                      }
                      className="input-glass text-sm"
                    />
                    <div className="mt-2 flex justify-end">
                      <button
                        type="button"
                        onClick={aiBuild}
                        disabled={aiBusy || !aiPrompt.trim()}
                        className="btn-primary px-4 py-1.5 text-sm"
                      >
                        <Sparkles className="h-4 w-4 mr-2" />
                        {aiBusy
                          ? en
                            ? 'Working…'
                            : 'En cours…'
                          : editingId
                          ? en
                            ? 'Apply with AI'
                            : 'Appliquer avec l’IA'
                          : en
                          ? 'Generate & create'
                          : 'Générer et créer'}
                      </button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-slate-300 mb-1.5">
                      {en ? 'Agent name' : 'Nom de l’agent'}
                    </label>
                    <input
                      value={form.name}
                      onChange={(e) => set('name', e.target.value)}
                      placeholder={en ? 'e.g. Sales — Europe' : 'ex. Ventes — Europe'}
                      className="input-glass"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-300 mb-1.5">
                      {en ? 'Language' : 'Langue'}
                    </label>
                    <select
                      value={form.language}
                      onChange={(e) => set('language', e.target.value)}
                      className="input-glass [&>option]:bg-[#0d1228]"
                    >
                      {LANGUAGES.map((l) => (
                        <option key={l.value} value={l.value}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Voice picker + preview */}
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-1.5">
                    {en ? 'Voice' : 'Voix'}
                    <span className="ml-2 text-xs font-normal text-slate-500">
                      {en
                        ? 'voices matching the language are listed first'
                        : 'les voix correspondant à la langue sont en premier'}
                    </span>
                  </label>
                  <div className="flex gap-2">
                    <div className="flex-1">
                      <Select
                        classNamePrefix="rs"
                        options={voiceOptions}
                        value={flatVoiceOptions.find((o) => o.value === form.voice_id) || null}
                        onChange={(o: any) => o && set('voice_id', o.value)}
                        placeholder={en ? 'Choose a voice…' : 'Choisir une voix…'}
                        menuPortalTarget={document.body}
                        styles={{ menuPortal: (base) => ({ ...base, zIndex: 80 }) }}
                        formatOptionLabel={(o: any) => {
                          const lb = o.voice.labels || {};
                          return (
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate">
                                {o.voice.name}
                                {o.voice.source === 'library' && (
                                  <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300">
                                    {en ? 'New' : 'Nouveau'}
                                  </span>
                                )}
                                {(o.voice.retiring || o.voice.disabled) && (
                                  <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300">
                                    {o.voice.disabled ? (en ? 'Disabled' : 'Désactivée') : en ? 'Retiring' : 'Retirée'}
                                  </span>
                                )}
                              </span>
                              <span className="text-xs text-slate-500 shrink-0">
                                {[lb.language, lb.accent, lb.gender, lb.use_case === 'conversational' ? (en ? 'phone' : 'téléphone') : null]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </span>
                            </div>
                          );
                        }}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => selectedVoice && previewVoice(selectedVoice)}
                      disabled={!selectedVoice?.preview_url}
                      title={en ? 'Preview voice' : 'Écouter la voix'}
                      className="px-3 rounded-xl border border-white/15 text-indigo-300 hover:bg-white/10 disabled:opacity-30"
                    >
                      {previewingVoice === form.voice_id ? (
                        <Pause className="h-5 w-5" />
                      ) : (
                        <Play className="h-5 w-5" />
                      )}
                    </button>
                    {selectedVoice?.owned && (
                      <button
                        type="button"
                        onClick={() => selectedVoice && deleteOwnedVoice(selectedVoice)}
                        title={en ? 'Delete this cloned voice' : 'Supprimer cette voix clonée'}
                        className="px-3 rounded-xl border border-rose-400/30 text-rose-300 hover:bg-rose-500/10"
                      >
                        <Trash2 className="h-5 w-5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        // Default the read-aloud script to the AGENT's language
                        // (what the voice will speak), not the app UI language.
                        const lang = form.language === 'en' ? 'en' : 'fr';
                        setScriptLang(lang);
                        pickScript(lang);
                        setShowClone(true);
                      }}
                      title={en ? 'Clone a voice from audio' : 'Cloner une voix à partir d’un audio'}
                      className="px-3 rounded-xl border border-indigo-400/40 text-indigo-300 hover:bg-indigo-500/10 inline-flex items-center text-sm font-medium"
                    >
                      <Mic className="h-4 w-4 mr-1.5" />
                      {en ? 'Clone' : 'Cloner'}
                    </button>
                  </div>
                  {selectedVoice?.owned && (
                    <p className="mt-1.5 text-[11px] text-emerald-300/80">
                      {en ? '● Your cloned voice' : '● Votre voix clonée'}
                    </p>
                  )}
                  {(selectedVoice?.retiring || selectedVoice?.disabled) && (
                    <div className="mt-2 rounded-xl border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200 flex flex-wrap items-center gap-2">
                      <span>
                        {selectedVoice.disabled
                          ? en
                            ? 'This voice was disabled by its owner — calls with it will fail. Pick another voice.'
                            : 'Cette voix a été désactivée par son propriétaire — les appels échoueront. Choisissez une autre voix.'
                          : en
                            ? `ElevenLabs retires this Default voice on ${selectedVoice.retires_on}.`
                            : `ElevenLabs retire cette voix par défaut le ${selectedVoice.retires_on}.`}
                      </span>
                      {selectedVoice.replacement_id && (
                        <button
                          type="button"
                          onClick={() => set('voice_id', selectedVoice.replacement_id!)}
                          className="px-2 py-1 rounded-lg border border-rose-300/40 hover:bg-rose-500/20 font-medium"
                        >
                          {en ? 'Switch to' : 'Passer à'} {selectedVoice.replacement_name}
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Voice quality (TTS model) */}
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-1.5">
                    {en ? 'Voice quality' : 'Qualité de la voix'}
                  </label>
                  <select
                    value={form.model_id}
                    onChange={(e) => set('model_id', e.target.value)}
                    className="input-glass [&>option]:bg-[#0d1228]"
                  >
                    {ttsModels.map((m) => (
                      <option key={m.id} value={m.id}>
                        {en ? m.en : m.fr}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-xs text-slate-500">
                    {en
                      ? 'Best quality is both the most human-sounding and fast (~0.3s before replying), and it can convey emotion. Fastest shaves a little more latency but sounds flatter.'
                      : 'La qualité maximale est à la fois la plus humaine et rapide (environ 0,3 s avant de répondre), et elle peut exprimer des émotions. Le plus rapide gagne un peu de latence mais sonne plus plat.'}
                  </p>
                </div>

                {/* LLM + temperature */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-slate-300 mb-1.5">
                      {en ? 'Brain (LLM)' : 'Cerveau (LLM)'}
                    </label>
                    <select
                      value={form.llm}
                      onChange={(e) => set('llm', e.target.value)}
                      className="input-glass [&>option]:bg-[#0d1228]"
                    >
                      {llms.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-300 mb-1.5">
                      {en ? 'Creativity' : 'Créativité'}: {form.temperature.toFixed(2)}
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={form.temperature}
                      onChange={(e) => set('temperature', Number(e.target.value))}
                      className="w-full accent-indigo-500 mt-2"
                    />
                    <div className="flex justify-between text-xs text-slate-500">
                      <span>{en ? 'Focused' : 'Précis'}</span>
                      <span>{en ? 'Creative' : 'Créatif'}</span>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-1.5">
                    {en ? 'First message' : 'Premier message'}
                  </label>
                  <textarea
                    value={form.first_message}
                    onChange={(e) => set('first_message', e.target.value)}
                    rows={2}
                    className={`input-glass ${
                      missingContactName ? 'border-amber-400/50' : ''
                    }`}
                  />
                  {missingContactName ? (
                    <div className="mt-1.5 flex items-center justify-between rounded-lg bg-amber-500/10 border border-amber-400/30 px-3 py-2">
                      <span className="flex items-center text-xs text-amber-300">
                        <AlertTriangle className="h-3.5 w-3.5 mr-1.5 flex-shrink-0" />
                        {en
                          ? 'Without {{contact_name}} the agent can’t greet people by name.'
                          : 'Sans {{contact_name}}, l’agent ne peut pas saluer par le prénom.'}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          set('first_message', `${form.first_message.trimEnd()} {{contact_name}}`)
                        }
                        className="ml-3 text-xs font-medium text-amber-200 underline hover:text-white flex-shrink-0"
                      >
                        {en ? 'Insert it' : 'L’insérer'}
                      </button>
                    </div>
                  ) : (
                    <p className="mt-1 text-xs text-slate-500">
                      {en
                        ? '{{contact_name}} is replaced by the person’s name on each call.'
                        : '{{contact_name}} est remplacé par le prénom de la personne à chaque appel.'}
                    </p>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-sm font-medium text-slate-300">
                      {en
                        ? 'System prompt (personality & mission)'
                        : 'Consigne système (personnalité et mission)'}
                    </label>
                    <div className="flex gap-1.5">
                      {[
                        { key: 'cold', label: en ? 'Cold call' : 'Prospection' },
                        { key: 'followup', label: en ? 'Follow-up' : 'Relance' },
                        { key: 'support', label: 'Support' },
                      ].map((t) => (
                        <button
                          key={t.key}
                          type="button"
                          onClick={() => {
                            const lang = TEMPLATES[form.language] ? form.language : 'en';
                            set('system_prompt', TEMPLATES[lang][t.key]);
                          }}
                          className="px-2 py-1 text-xs rounded-lg border border-indigo-400/30 text-indigo-300 hover:bg-indigo-500/10"
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <textarea
                    value={form.system_prompt}
                    onChange={(e) => set('system_prompt', e.target.value)}
                    rows={7}
                    placeholder={
                      en
                        ? 'You are a friendly sales rep for… Your goal is to… (or load a template above)'
                        : 'Tu es un représentant commercial sympathique pour… Ton objectif est de… (ou chargez un modèle ci-dessus)'
                    }
                    className="input-glass"
                  />
                </div>

                {/* Voice fine-tuning */}
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
                  <p className="text-sm font-medium text-slate-300 mb-3">
                    {en ? 'Voice tuning' : 'Réglage de la voix'}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    {[
                      { key: 'stability' as const, label: en ? 'Stability' : 'Stabilité', min: 0, max: 1, step: 0.05 },
                      { key: 'similarity_boost' as const, label: en ? 'Clarity' : 'Clarté', min: 0, max: 1, step: 0.05 },
                      { key: 'speed' as const, label: en ? 'Speed' : 'Vitesse', min: 0.7, max: 1.2, step: 0.05 },
                    ].map((s) => (
                      <div key={s.key}>
                        <label className="block text-xs text-slate-400 mb-1">
                          {s.label}: {form[s.key].toFixed(2)}
                        </label>
                        <input
                          type="range"
                          min={s.min}
                          max={s.max}
                          step={s.step}
                          value={form[s.key]}
                          onChange={(e) => set(s.key, Number(e.target.value))}
                          className="w-full accent-fuchsia-500"
                        />
                      </div>
                    ))}
                  </div>
                  <div className="mt-4">
                    <label className="block text-xs text-slate-400 mb-1">
                      {en ? 'Max call duration' : 'Durée max d’appel'}:{' '}
                      {Math.round(form.max_duration_secs / 60)} min
                    </label>
                    <input
                      type="range"
                      min={60}
                      max={1800}
                      step={60}
                      value={form.max_duration_secs}
                      onChange={(e) => set('max_duration_secs', Number(e.target.value))}
                      className="w-full accent-indigo-500"
                    />
                  </div>
                </div>

                {/* Knowledge base — only available once the agent exists. */}
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
                  <div className="flex items-center mb-1">
                    <BookOpen className="h-4 w-4 mr-2 text-indigo-300" />
                    <p className="text-sm font-medium text-slate-300">
                      {en ? 'Knowledge base' : 'Base de connaissances'}
                    </p>
                  </div>
                  <p className="text-xs text-slate-500 mb-3">
                    {en
                      ? 'Give the agent facts to rely on — offers, prices, FAQ. It answers from this and won’t invent details.'
                      : 'Donnez à l’agent des informations fiables — offres, prix, FAQ. Il répond à partir de ça et n’invente rien.'}
                  </p>

                  {!editingId ? (
                    <p className="text-xs text-slate-500 italic">
                      {en
                        ? 'Create the agent first, then reopen it to add knowledge.'
                        : 'Créez d’abord l’agent, puis rouvrez-le pour ajouter des connaissances.'}
                    </p>
                  ) : (
                    <>
                      {kbLoading ? (
                        <p className="text-xs text-slate-500">{en ? 'Loading…' : 'Chargement…'}</p>
                      ) : kbDocs.length === 0 ? (
                        <p className="text-xs text-slate-500 mb-3">
                          {en ? 'No documents yet.' : 'Aucun document pour le moment.'}
                        </p>
                      ) : (
                        <div className="space-y-2 mb-3">
                          {kbDocs.map((doc) => (
                            <div
                              key={doc.id}
                              className="flex items-center justify-between rounded-lg bg-white/[0.04] border border-white/[0.06] px-3 py-2"
                            >
                              <span className="flex items-center text-sm text-slate-200 min-w-0">
                                {doc.type === 'url' ? (
                                  <Link2 className="h-3.5 w-3.5 mr-2 text-sky-300 flex-shrink-0" />
                                ) : (
                                  <FileText className="h-3.5 w-3.5 mr-2 text-fuchsia-300 flex-shrink-0" />
                                )}
                                <span className="truncate">{doc.name}</span>
                              </span>
                              <button
                                type="button"
                                onClick={() => removeKnowledge(doc.id)}
                                disabled={kbBusy}
                                className="ml-2 text-rose-400 hover:text-rose-300 disabled:opacity-40 flex-shrink-0"
                                title={en ? 'Remove' : 'Retirer'}
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Add document */}
                      <div className="flex gap-1.5 mb-2">
                        {(['text', 'url', 'file'] as const).map((k) => (
                          <button
                            key={k}
                            type="button"
                            onClick={() => {
                              setKbKind(k);
                              setKbValue('');
                              setKbFile(null);
                            }}
                            className={`px-3 py-1 text-xs rounded-lg border transition-colors ${
                              kbKind === k
                                ? 'border-indigo-400/50 bg-indigo-500/15 text-indigo-200'
                                : 'border-white/10 text-slate-400 hover:bg-white/5'
                            }`}
                          >
                            {k === 'text'
                              ? en
                                ? 'Paste text'
                                : 'Coller du texte'
                              : k === 'url'
                              ? en
                                ? 'From URL'
                                : 'Depuis une URL'
                              : en
                              ? 'Upload file'
                              : 'Téléverser un fichier'}
                          </button>
                        ))}
                      </div>
                      <input
                        value={kbName}
                        onChange={(e) => setKbName(e.target.value)}
                        placeholder={
                          kbKind === 'file'
                            ? en
                              ? 'Document name (optional — defaults to filename)'
                              : 'Nom du document (optionnel — par défaut le nom du fichier)'
                            : en
                            ? 'Document name (e.g. Internet offers)'
                            : 'Nom du document (ex. Offres Internet)'
                        }
                        className="input-glass mb-2 text-sm"
                      />
                      {kbKind === 'text' ? (
                        <textarea
                          value={kbValue}
                          onChange={(e) => setKbValue(e.target.value)}
                          rows={3}
                          placeholder={
                            en
                              ? 'Paste the facts the agent should know…'
                              : 'Collez les informations que l’agent doit connaître…'
                          }
                          className="input-glass text-sm"
                        />
                      ) : kbKind === 'url' ? (
                        <input
                          value={kbValue}
                          onChange={(e) => setKbValue(e.target.value)}
                          placeholder="https://…"
                          className="input-glass text-sm"
                        />
                      ) : (
                        <div className="space-y-2">
                          <input
                            ref={kbFileRef}
                            type="file"
                            accept=".pdf,.txt,.docx,.html,.htm,.epub,.md,.csv"
                            onChange={(e) => setKbFile(e.target.files?.[0] || null)}
                            className="block w-full text-sm text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-indigo-500/20 file:text-indigo-200 file:text-xs hover:file:bg-indigo-500/30 cursor-pointer"
                          />
                          <p className="text-[11px] text-slate-500">
                            {en
                              ? 'PDF, Word, text, HTML, Markdown, CSV — up to 20 MB.'
                              : 'PDF, Word, texte, HTML, Markdown, CSV — jusqu’à 20 Mo.'}
                          </p>
                          <label className="flex items-start gap-2 text-xs text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={kbUseRag}
                              onChange={(e) => setKbUseRag(e.target.checked)}
                              className="mt-0.5 accent-indigo-500"
                            />
                            <span>
                              {en ? 'Use smart retrieval (RAG)' : 'Recherche intelligente (RAG)'}
                              <span className="block text-[11px] text-slate-500">
                                {en
                                  ? 'Recommended for large docs — the agent pulls only relevant parts instead of reading the whole file each call.'
                                  : 'Recommandé pour les gros documents — l’agent n’utilise que les passages pertinents au lieu de lire tout le fichier à chaque appel.'}
                              </span>
                            </span>
                          </label>
                        </div>
                      )}
                      <div className="mt-2 flex justify-end">
                        <button
                          type="button"
                          onClick={addKnowledge}
                          disabled={kbBusy}
                          className="inline-flex items-center px-3 py-1.5 text-xs font-medium rounded-lg border border-indigo-400/40 text-indigo-300 hover:bg-indigo-500/10 disabled:opacity-40"
                        >
                          <Plus className="h-3.5 w-3.5 mr-1.5" />
                          {kbBusy ? (en ? 'Adding…' : 'Ajout…') : en ? 'Add to knowledge base' : 'Ajouter à la base'}
                        </button>
                      </div>
                    </>
                  )}
                </div>

                {/* Pronunciation — only once the agent exists. */}
                {editingId && (
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
                    <div className="flex items-center mb-1">
                      <Mic className="h-4 w-4 mr-2 text-indigo-300" />
                      <p className="text-sm font-medium text-slate-300">
                        {en ? 'Pronunciation' : 'Prononciation'}
                      </p>
                    </div>
                    <p className="text-xs text-slate-500 mb-3">
                      {en
                        ? 'Teach the agent to say tricky names correctly — type the word and how it should sound.'
                        : 'Apprenez à l’agent à bien prononcer certains mots — entrez le mot et sa prononciation.'}
                    </p>

                    {pronList.length > 0 && (
                      <div className="space-y-1.5 mb-3">
                        {pronList.map((p) => (
                          <div
                            key={p.word}
                            className="flex items-center justify-between text-sm bg-white/[0.03] border border-white/[0.06] rounded-lg px-3 py-1.5"
                          >
                            <span className="text-slate-200 truncate">
                              <span className="font-medium">{p.word}</span>
                              <span className="text-slate-500 mx-2">→</span>
                              <span className="text-indigo-200">{p.alias}</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => removePronunciation(p.word)}
                              disabled={pronBusy}
                              className="ml-2 text-rose-400 hover:text-rose-300 disabled:opacity-40 flex-shrink-0"
                              title={en ? 'Remove' : 'Retirer'}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex gap-2">
                      <input
                        value={pronWord}
                        onChange={(e) => setPronWord(e.target.value)}
                        placeholder={en ? 'Word (e.g. Call-IA)' : 'Mot (ex. Call-IA)'}
                        className="input-glass text-sm flex-1"
                      />
                      <input
                        value={pronAlias}
                        onChange={(e) => setPronAlias(e.target.value)}
                        placeholder={en ? 'Say it like… (e.g. Call Aye-A)' : 'Prononcer… (ex. Call Aïe-A)'}
                        className="input-glass text-sm flex-1"
                      />
                      <button
                        type="button"
                        onClick={addPronunciation}
                        disabled={pronBusy || !pronWord.trim() || !pronAlias.trim()}
                        className="inline-flex items-center px-3 py-1.5 text-xs font-medium rounded-lg border border-indigo-400/40 text-indigo-300 hover:bg-indigo-500/10 disabled:opacity-40 flex-shrink-0"
                      >
                        <Plus className="h-3.5 w-3.5 mr-1" />
                        {pronBusy ? (en ? '…' : '…') : en ? 'Add' : 'Ajouter'}
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    onClick={() => setShowModal(false)}
                    className="px-4 py-2 rounded-xl border border-white/15 text-sm font-medium text-slate-200 hover:bg-white/10"
                  >
                    {en ? 'Cancel' : 'Annuler'}
                  </button>
                  <button onClick={save} disabled={saving} className="btn-primary px-5 py-2 text-sm">
                    {saving
                      ? en
                        ? 'Saving…'
                        : 'Enregistrement…'
                      : editingId
                      ? en
                        ? 'Save changes'
                        : 'Enregistrer'
                      : en
                      ? 'Create agent'
                      : 'Créer l’agent'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default AgentsManagement;
