import React, { useEffect, useRef, useState } from 'react';
import {
  Phone,
  Bot,
  Shield,
  BarChart2,
  ArrowRight,
  Globe2,
  Languages,
  Sparkles,
  PhoneCall,
  CheckCircle2,
  Upload,
  FileText,
  ChevronDown,
  Check,
  UsersRound,
  Mail,
  UserPlus,
  PhoneIncoming,
  CalendarCheck,
  UtensilsCrossed,
  Mic,
  AudioLines,
  Clock,
  ShieldCheck,
} from 'lucide-react';
import { useNavigate, Link } from 'react-router-dom';
import { useLanguage } from '../contexts/LanguageContext';
import ParticleField from '../components/fx/ParticleField';
import CursorGlow from '../components/fx/CursorGlow';
import TiltCard from '../components/fx/TiltCard';
import MagneticButton from '../components/fx/MagneticButton';
import OrbGL from '../components/fx/OrbGL';
import Feature3D, { Feature3DKind } from '../components/fx/Feature3D';
import Reveal3D from '../components/fx/Reveal3D';

const Landing = () => {
  const navigate = useNavigate();
  const { language, setLanguage, t } = useLanguage();
  const en = language === 'en';
  const sceneRef = useRef<HTMLDivElement>(null);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  // Cursor-driven parallax for the hero 3D scene: the whole composition
  // rotates toward the mouse, and each layer sits at a different depth.
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const onMove = (e: MouseEvent) => {
      const el = sceneRef.current;
      if (!el) return;
      const nx = e.clientX / window.innerWidth - 0.5; // -0.5..0.5
      const ny = e.clientY / window.innerHeight - 0.5;
      el.style.transform = `rotateY(${(nx * 14).toFixed(2)}deg) rotateX(${(-ny * 12).toFixed(2)}deg)`;
    };
    window.addEventListener('mousemove', onMove);
    return () => window.removeEventListener('mousemove', onMove);
  }, []);

  const features = [
    {
      icon: Bot,
      orb: true,
      title: t('feature1Title'),
      description: t('feature1Desc'),
      gradient: 'from-indigo-500 to-violet-500',
      glow: 'shadow-indigo-500/40',
    },
    {
      icon: Globe2,
      three: 'globe' as Feature3DKind,
      title: t('feature2Title'),
      description: t('feature2Desc'),
      gradient: 'from-sky-500 to-cyan-400',
      glow: 'shadow-sky-500/40',
    },
    {
      icon: Shield,
      three: 'shield' as Feature3DKind,
      title: t('feature3Title'),
      description: t('feature3Desc'),
      gradient: 'from-emerald-500 to-teal-400',
      glow: 'shadow-emerald-500/40',
    },
    {
      icon: BarChart2,
      three: 'chart' as Feature3DKind,
      title: t('feature4Title'),
      description: t('feature4Desc'),
      gradient: 'from-fuchsia-500 to-pink-500',
      glow: 'shadow-fuchsia-500/40',
    },
  ];

  const steps = [
    {
      icon: Upload,
      title: en ? 'Import your contacts' : 'Importez vos contacts',
      description: en
        ? 'Drop in a CSV or add contacts by hand. Pick the people you want to reach and the agent that fits the mission.'
        : 'Importez un CSV ou ajoutez vos contacts à la main. Choisissez qui appeler et l’agent adapté à la mission.',
      gradient: 'from-sky-500 to-cyan-400',
      glow: 'shadow-sky-500/40',
    },
    {
      icon: PhoneCall,
      title: en ? 'The AI makes the calls' : 'L’IA passe les appels',
      description: en
        ? 'Launch a campaign and the agent dials your whole list — natural voice, multilingual, automatic retries when nobody answers.'
        : 'Lancez une campagne et l’agent appelle toute votre liste — voix naturelle, multilingue, rappels automatiques en cas de non-réponse.',
      gradient: 'from-indigo-500 to-violet-500',
      glow: 'shadow-indigo-500/40',
    },
    {
      icon: FileText,
      title: en ? 'You get the results' : 'Vous recevez les résultats',
      description: en
        ? 'Every call comes back with a recording, a transcript and an outcome — interested contacts are flagged for you automatically.'
        : 'Chaque appel revient avec enregistrement, transcription et résultat — les contacts intéressés sont signalés automatiquement.',
      gradient: 'from-fuchsia-500 to-pink-500',
      glow: 'shadow-fuchsia-500/40',
    },
  ];

  const faqs = [
    {
      q: en ? 'Does it sound robotic?' : 'Est-ce que ça sonne robotique ?',
      a: en
        ? 'No — calls run on ElevenLabs conversational voices, among the most natural in the industry. Callers regularly hold full, natural conversations. Your agent can also say it’s an AI at the start of the call, which more and more countries require.'
        : 'Non — les appels utilisent les voix conversationnelles d’ElevenLabs, parmi les plus naturelles du marché. Les interlocuteurs tiennent souvent des conversations complètes et naturelles. Votre agent peut aussi préciser qu’il est une IA dès le début de l’appel, ce que de plus en plus de pays exigent.',
    },
    {
      q: en ? 'Which languages are supported?' : 'Quelles langues sont prises en charge ?',
      a: en
        ? 'Call-IA is multilingual — agents can speak English, French, Spanish, German, Italian and Portuguese, with more languages available on request. Each agent greets, converses and closes in the language you configure, so you can run one agent per market.'
        : 'Call-IA est multilingue — les agents parlent français, anglais, espagnol, allemand, italien et portugais, et d’autres langues sur demande. Chaque agent accueille, converse et conclut dans la langue configurée : vous pouvez donc avoir un agent par marché.',
    },
    {
      q: en ? 'Which countries can I call?' : 'Quels pays puis-je appeler ?',
      a: en
        ? 'Canada, the United States and France are open by default. Other countries are opened on request: we keep them closed at first to protect your account from phone fraud. Contact us and tell us where your customers are.'
        : 'Le Canada, les États-Unis et la France sont ouverts par défaut. Les autres pays s’ouvrent sur demande : nous les gardons fermés au départ pour protéger votre compte contre la fraude téléphonique. Contactez-nous en précisant où se trouvent vos clients.',
    },
    {
      q: en ? 'Can it actually book appointments?' : 'Peut-elle vraiment prendre des rendez-vous ?',
      a: en
        ? 'Yes. You give the agent a goal — book a meeting, qualify a lead, confirm an order — and every call is evaluated against it. Successful calls mark the contact as interested automatically.'
        : 'Oui. Vous donnez un objectif à l’agent — fixer un rendez-vous, qualifier un prospect, confirmer une commande — et chaque appel est évalué en conséquence. Les appels réussis marquent automatiquement le contact comme intéressé.',
    },
    {
      q: en
        ? 'What if the customer asks something it doesn’t know?'
        : 'Et si le client pose une question qu’elle ne connaît pas ?',
      a: en
        ? 'The agent answers from the knowledge base you provide and is instructed to stay within it. When something is out of scope, it gracefully offers a follow-up from your team instead of improvising.'
        : 'L’agent répond à partir de la base de connaissances que vous fournissez et reste dans ce cadre. Hors sujet, il propose poliment un suivi par votre équipe au lieu d’improviser.',
    },
    {
      q: en ? 'Do I get recordings and transcripts?' : 'Ai-je accès aux enregistrements et transcriptions ?',
      a: en
        ? 'Every call is recorded and transcribed automatically. You can replay the audio with a waveform player and read the full conversation right in the dashboard.'
        : 'Chaque appel est enregistré et transcrit automatiquement. Vous pouvez réécouter l’audio avec un lecteur à forme d’onde et lire la conversation complète directement dans le tableau de bord.',
    },
    {
      q: en
        ? 'Is it compliant — what about recordings and keeping customer data?'
        : 'Est-ce conforme — qu’en est-il des enregistrements et de la conservation des données ?',
      a: en
        ? 'Rules differ by country, and they usually follow the person you call. Call-IA gives you the tools to respect them: agents can disclose recording and say they are an AI, contacts can be deleted, recordings and transcripts are deleted on request, and each company’s data is isolated. You stay responsible for consent and do-not-call lists. Our Legal & Privacy page sums up the main rules for the EU, UK, US and Canada (it’s a summary, not legal advice).'
        : 'Les règles varient selon les pays et dépendent généralement de la personne appelée. Call-IA vous donne les outils pour les respecter : les agents peuvent annoncer l’enregistrement et dire qu’ils sont une IA, les contacts peuvent être supprimés, les enregistrements et transcriptions sont supprimés sur demande, et les données de chaque entreprise sont isolées. Vous restez responsable du consentement et des listes d’opposition. Notre page Mentions légales et confidentialité résume les principales règles de l’UE, du Royaume-Uni, des États-Unis et du Canada (un résumé, pas un avis juridique).',
    },
  ];

  const pricingTeaser = [
    {
      name: t('starter'),
      price: '$0.33',
      tagline: en
        ? '1,500 min of AI calls included / month — for teams getting started'
        : '1 500 min d’appels IA inclus / mois — pour les équipes qui démarrent',
      popular: false,
    },
    {
      name: t('professional'),
      price: '$0.29',
      tagline: en
        ? '3,500 min of AI calls included / month — campaigns, analytics & priority support'
        : '3 500 min d’appels IA inclus / mois — campagnes, analytiques et support prioritaire',
      popular: true,
    },
    {
      name: t('enterprise'),
      price: en ? 'from $0.25' : 'dès 0,25 $',
      tagline: en
        ? 'Custom call volume, SLA & integrations'
        : 'Volume d’appels sur mesure, SLA et intégrations',
      popular: false,
    },
  ];

  const stats = [
    { value: '24/7', label: en ? 'Always on' : 'Toujours actif' },
    { value: '< 1s', label: en ? 'Response time' : 'Temps de réponse' },
    { icon: Globe2, label: en ? 'Multilingual' : 'Multilingue' },
    { value: '98%', label: en ? 'Satisfaction' : 'Satisfaction' },
  ];

  return (
    <div className="min-h-screen aurora-bg text-slate-200 overflow-x-hidden">
      <div className="aurora-grid" aria-hidden="true" />
      <CursorGlow />
      {/* Fixed so the constellation follows the cursor on every section. */}
      <div className="fixed inset-0 z-0 pointer-events-none" aria-hidden="true">
        <ParticleField />
      </div>

      {/* Navigation */}
      <nav className="sticky top-0 z-40 bg-[#070b1a]/70 backdrop-blur-2xl border-b border-white/[0.07]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between h-16">
            <div className="flex items-center">
              <Link to="/" className="flex items-center hover:opacity-90 transition-opacity">
                <div className="relative h-9 w-9 rounded-xl bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 flex items-center justify-center shadow-lg shadow-indigo-500/40">
                  <Phone className="h-5 w-5 text-white" />
                </div>
                <span className="ml-2.5 text-xl font-bold text-white">
                  Call<span className="text-gradient">-IA</span>
                </span>
              </Link>
            </div>
            <div className="flex items-center space-x-3">
              <button
                onClick={() => setLanguage(en ? 'fr' : 'en')}
                className="inline-flex items-center px-3 py-2 text-sm font-medium rounded-xl text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
              >
                <Languages className="h-5 w-5 mr-2" />
                {en ? 'Français' : 'English'}
              </button>
              <button
                onClick={() => navigate('/login')}
                className="inline-flex items-center px-4 py-2 text-sm font-medium rounded-xl border border-white/15 text-slate-200 hover:bg-white/10 transition-colors"
              >
                {t('signIn')}
              </button>
              <MagneticButton
                onClick={() => navigate('/pricing')}
                className="inline-flex items-center px-4 py-2 text-sm font-semibold rounded-xl text-white bg-gradient-to-r from-indigo-500 to-violet-500 shadow-lg shadow-indigo-500/30 hover:shadow-indigo-500/50"
              >
                {t('startFreeTrial')}
              </MagneticButton>
            </div>
          </div>
        </div>
      </nav>

      {/* Hero */}
      <div className="relative">
        <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-20 pb-28 lg:pt-28">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-16 items-center">
            {/* Copy */}
            <div className="animate-fade-up">
              <div className="inline-flex items-center rounded-full border border-indigo-400/30 bg-indigo-500/10 px-3 py-1 text-sm text-indigo-300 mb-6">
                <Sparkles className="h-4 w-4 mr-2" />
                {en
                  ? 'Conversational AI for inbound & outbound calls'
                  : 'IA conversationnelle pour appels entrants et sortants'}
              </div>
              <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-white leading-[1.08]">
                {t('heroTitle')}{' '}
                <span className="text-gradient">{t('heroTitleHighlight')}</span>
              </h1>
              <p className="mt-6 text-xl text-slate-400 max-w-xl">{t('heroDesc')}</p>
              <div className="mt-10 flex flex-wrap gap-4">
                <MagneticButton
                  onClick={() => navigate('/pricing')}
                  strength={10}
                  className="inline-flex items-center px-7 py-3.5 text-base font-semibold rounded-2xl text-white bg-gradient-to-r from-indigo-500 via-violet-500 to-fuchsia-500 shadow-xl shadow-indigo-500/40 hover:shadow-indigo-500/60 hover:scale-[1.03] transition-all"
                >
                  {t('getStartedButton')}
                  <ArrowRight className="ml-2 h-5 w-5" />
                </MagneticButton>
                <MagneticButton
                  onClick={() => navigate('/demo')}
                  className="inline-flex items-center px-7 py-3.5 text-base font-medium rounded-2xl border border-white/15 text-slate-200 hover:bg-white/10 transition-colors"
                >
                  {t('liveDemo')}
                </MagneticButton>
              </div>

              <div className="mt-14 grid grid-cols-4 gap-4 max-w-md">
                {stats.map((s) => (
                  <div key={s.label}>
                    {s.icon ? (
                      <s.icon className="h-7 w-7 text-white" strokeWidth={2.2} />
                    ) : (
                      <p className="text-2xl font-bold text-white">{s.value}</p>
                    )}
                    <p className="text-xs text-slate-500 mt-1">{s.label}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* 3D scene: a live AI call, floating in space */}
            <div className="scene-3d hidden lg:block" aria-hidden="true">
              <div ref={sceneRef} className="scene-3d-inner relative h-[480px]">
                {/* Hero voice orb glowing behind the call card */}
                <div
                  className="absolute left-1/2 top-1/2"
                  style={{ transform: 'translate(-50%, -50%) translateZ(-40px)' }}
                >
                  <OrbGL size={360} ring />
                </div>

                {/* Main call card */}
                <div
                  className="glass-card absolute left-1/2 top-1/2 w-80 -translate-x-1/2 -translate-y-1/2 p-6 animate-float"
                  style={{ transform: 'translateZ(50px)' }}
                >
                  <div className="flex items-center justify-between mb-5">
                    <div className="flex items-center">
                      <div className="h-11 w-11 rounded-full bg-gradient-to-br from-indigo-500 to-fuchsia-500 flex items-center justify-center text-white font-bold shadow-lg shadow-indigo-500/40">
                        SR
                      </div>
                      <div className="ml-3">
                        <p className="text-sm font-semibold text-white">Sofia Rossi</p>
                        <p className="text-xs text-slate-500">+1 202 555 0182</p>
                      </div>
                    </div>
                    <span className="flex items-center text-xs text-emerald-300 bg-emerald-500/15 border border-emerald-400/20 rounded-full px-2.5 py-1">
                      <span className="live-dot mr-1.5 !h-1.5 !w-1.5" />
                      {en ? 'Live' : 'En direct'}
                    </span>
                  </div>

                  {/* Voice waveform */}
                  <div className="flex items-end justify-center gap-1 h-14 mb-4">
                    {[0.9, 0.5, 1.1, 0.7, 1.3, 0.6, 1.0, 0.8, 1.2, 0.5, 0.9, 1.1, 0.6, 1.0].map(
                      (d, i) => (
                        <div
                          key={i}
                          className="wave-bar h-full"
                          style={{ animationDelay: `${i * 0.08}s`, animationDuration: `${d}s` }}
                        />
                      )
                    )}
                  </div>

                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span className="flex items-center">
                      <Bot className="h-3.5 w-3.5 mr-1.5 text-indigo-300" />
                      {en ? 'AI agent speaking…' : "L'agent IA parle…"}
                    </span>
                    <span className="font-mono">02:47</span>
                  </div>
                </div>

                {/* Floating chip: appointment booked */}
                <div
                  className="glass-card absolute right-2 top-14 px-4 py-3 animate-float-slow"
                  style={{ transform: 'translateZ(90px)', animationDelay: '0.6s' }}
                >
                  <div className="flex items-center text-sm">
                    <CheckCircle2 className="h-5 w-5 mr-2 text-emerald-400" />
                    <div>
                      <p className="font-medium text-white">
                        {en ? 'Appointment booked' : 'Rendez-vous confirmé'}
                      </p>
                      <p className="text-xs text-slate-500">{en ? 'Tomorrow, 2:30 PM' : 'Demain, 14 h 30'}</p>
                    </div>
                  </div>
                </div>

                {/* Floating chip: transcript bubble */}
                <div
                  className="glass-card absolute left-0 bottom-20 max-w-[230px] px-4 py-3 animate-float"
                  style={{ transform: 'translateZ(70px)', animationDelay: '1.2s' }}
                >
                  <p className="text-xs text-slate-400 leading-relaxed">
                    <span className="text-indigo-300 font-medium">{en ? 'AI' : 'IA'} · </span>
                    {en
                      ? '“Perfect! I’ve scheduled your appointment. Anything else I can help with?”'
                      : '« Parfait ! Votre rendez-vous est confirmé. Puis-je vous aider avec autre chose ? »'}
                  </p>
                </div>

                {/* Floating chip: calls today */}
                <div
                  className="glass-card absolute right-10 bottom-6 px-4 py-3 animate-float-slow"
                  style={{ transform: 'translateZ(40px)', animationDelay: '1.8s' }}
                >
                  <div className="flex items-center">
                    <PhoneCall className="h-4 w-4 mr-2 text-fuchsia-300" />
                    <p className="text-sm font-semibold text-white">
                      127 <span className="text-xs font-normal text-slate-500">{en ? 'calls today' : 'appels aujourd’hui'}</span>
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* How it works */}
      <div className="relative z-10 py-24">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center">
            <h2 className="text-3xl sm:text-4xl font-extrabold text-white">
              {en ? 'How it works' : 'Comment ça marche'}
            </h2>
            <p className="mt-4 text-xl text-slate-400">
              {en ? 'From contact list to closed deals — in three steps.' : 'De la liste de contacts aux ventes conclues — en trois étapes.'}
            </p>
          </div>

          <Reveal3D className="mt-16">
          <div className="relative grid grid-cols-1 gap-6 lg:grid-cols-3">
            {/* Connecting line on desktop */}
            <div
              className="hidden lg:block absolute top-12 left-[16%] right-[16%] h-px bg-gradient-to-r from-sky-500/40 via-indigo-500/40 to-fuchsia-500/40"
              aria-hidden="true"
            />
            {steps.map((step, i) => (
              <TiltCard key={i} maxTilt={8} className="glass-card p-7 text-center">
                <div className="relative inline-flex" style={{ transform: 'translateZ(30px)' }}>
                  <div
                    className={`h-16 w-16 rounded-2xl bg-gradient-to-br ${step.gradient} flex items-center justify-center shadow-lg ${step.glow}`}
                  >
                    <step.icon className="h-7 w-7 text-white" />
                  </div>
                  <span className="absolute -top-2 -right-2 h-6 w-6 rounded-full bg-[#0b1024] border border-white/20 text-xs font-bold text-white flex items-center justify-center">
                    {i + 1}
                  </span>
                </div>
                <h3 className="mt-5 text-lg font-semibold text-white">{step.title}</h3>
                <p className="mt-3 text-sm text-slate-400 leading-relaxed">{step.description}</p>
              </TiltCard>
            ))}
          </div>
          </Reveal3D>
        </div>
      </div>

      {/* Features */}
      <div className="relative z-10 py-24">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center">
            <h2 className="text-3xl sm:text-4xl font-extrabold text-white">{t('enterpriseFeatures')}</h2>
            <p className="mt-4 text-xl text-slate-400">{t('featuresSubtitle')}</p>
          </div>

          <Reveal3D className="mt-16">
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {features.map((feature, index) => (
              <TiltCard key={index} className="group glass-card p-6" maxTilt={10}>
                <div className="relative inline-flex" style={{ transform: 'translateZ(35px)' }}>
                  {feature.orb ? (
                    /* Living WebGL plasma sphere — same as the calling-agent avatar */
                    <div className="transition-transform duration-500 group-hover:scale-105">
                      <OrbGL size={64} ring />
                    </div>
                  ) : feature.three ? (
                    /* CSS-3D, cursor-reactive icon describing the capability */
                    <div className="transition-transform duration-500 group-hover:scale-105">
                      <Feature3D kind={feature.three} size={72} />
                    </div>
                  ) : (
                    <>
                      {/* Soft aura that blooms on hover */}
                      <div
                        className={`absolute -inset-1 rounded-2xl bg-gradient-to-br ${feature.gradient} opacity-40 blur-xl transition-all duration-500 group-hover:-inset-2.5 group-hover:opacity-80`}
                        aria-hidden="true"
                      />
                      {/* Glossy gradient tile */}
                      <div
                        className={`relative h-16 w-16 overflow-hidden rounded-2xl bg-gradient-to-br ${feature.gradient} flex items-center justify-center shadow-xl ${feature.glow} ring-1 ring-inset ring-white/25 transition-transform duration-500 group-hover:scale-105 group-hover:rotate-3`}
                      >
                        <div
                          className="absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/35 to-transparent"
                          aria-hidden="true"
                        />
                        <feature.icon className="relative h-7 w-7 text-white drop-shadow-md" />
                      </div>
                    </>
                  )}
                </div>
                <h3 className="mt-6 text-lg font-semibold text-white" style={{ transform: 'translateZ(20px)' }}>
                  {feature.title}
                </h3>
                <p className="mt-2 text-sm text-slate-400 leading-relaxed">{feature.description}</p>
              </TiltCard>
            ))}
          </div>
          </Reveal3D>
        </div>
      </div>

      {/* AI builder highlight */}
      <div className="relative z-10 py-24">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <Reveal3D>
          <TiltCard maxTilt={4} className="glass-card overflow-hidden">
            <div className="grid grid-cols-1 lg:grid-cols-2 items-center gap-10 p-8 lg:p-12">
              {/* Copy */}
              <div>
                <div className="inline-flex items-center rounded-full border border-indigo-400/30 bg-indigo-500/10 px-3 py-1 text-sm text-indigo-300 mb-5">
                  <Sparkles className="h-4 w-4 mr-2" />
                  {en ? 'New' : 'Nouveau'}
                </div>
                <h2 className="text-3xl sm:text-4xl font-extrabold text-white">
                  {en ? 'Build an agent by describing it' : 'Créez un agent en le décrivant'}
                </h2>
                <p className="mt-4 text-lg text-slate-400">
                  {en
                    ? 'Just write what you want in plain language. Call-IA writes the personality, the opening line, the script and the voice settings — then puts the agent live. Need a change? Describe it and it applies instantly.'
                    : 'Écrivez simplement ce que vous voulez en langage clair. Call-IA rédige la personnalité, la phrase d’accroche, le script et les réglages de voix — puis met l’agent en ligne. Un ajustement ? Décrivez-le et il s’applique aussitôt.'}
                </p>
                <ul className="mt-6 space-y-3">
                  {[
                    en
                      ? 'No prompt engineering — brief it like you would a colleague'
                      : 'Aucune ingénierie de prompt — décrivez comme à un collègue',
                    en
                      ? 'Fine-tune anytime: “make it more casual, add an objection step”'
                      : 'Ajustez à tout moment : « plus décontracté, ajoute une objection »',
                    en
                      ? 'Multilingual — ready to call in seconds'
                      : 'Multilingue — prêt à appeler en quelques secondes',
                  ].map((line) => (
                    <li key={line} className="flex items-start text-sm text-slate-300">
                      <CheckCircle2 className="h-5 w-5 mr-2.5 text-emerald-400 flex-shrink-0" />
                      {line}
                    </li>
                  ))}
                </ul>
              </div>

              {/* Mock builder card */}
              <div
                className="rounded-2xl border border-indigo-400/30 bg-gradient-to-br from-indigo-500/10 to-fuchsia-500/10 p-5"
                aria-hidden="true"
              >
                <div className="flex items-center mb-3">
                  <Sparkles className="h-4 w-4 mr-2 text-indigo-300" />
                  <p className="text-sm font-medium text-indigo-100">
                    {en ? 'Build with AI' : 'Créer avec l’IA'}
                  </p>
                </div>
                <div className="rounded-xl border border-white/10 bg-[#0b1024]/70 p-4 text-sm text-slate-300 leading-relaxed min-h-[92px]">
                  {en
                    ? '“Warm, friendly agent that sells home internet, focuses on saving money, and books an appointment.”'
                    : '« Agent chaleureux et souriant qui vend l’Internet résidentiel, met l’accent sur les économies et fixe un rendez-vous. »'}
                </div>
                <div className="mt-3 flex justify-end">
                  <span className="inline-flex items-center px-4 py-2 text-sm font-semibold rounded-xl text-white bg-gradient-to-r from-indigo-500 to-violet-500 shadow-lg shadow-indigo-500/30">
                    <Sparkles className="h-4 w-4 mr-2" />
                    {en ? 'Generate & create' : 'Générer et créer'}
                  </span>
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  {[
                    en ? 'Personality' : 'Personnalité',
                    en ? 'Opening line' : 'Phrase d’accroche',
                    en ? 'Voice' : 'Voix',
                    en ? 'Live' : 'En ligne',
                  ].map((chip) => (
                    <span
                      key={chip}
                      className="inline-flex items-center rounded-full border border-emerald-400/20 bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-300"
                    >
                      <Check className="h-3 w-3 mr-1" />
                      {chip}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </TiltCard>
          </Reveal3D>
        </div>
      </div>

      {/* Inbound — 24/7 reception */}
      <div className="relative z-10 py-24">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <Reveal3D>
            <TiltCard maxTilt={4} className="glass-card overflow-hidden">
              <div className="grid grid-cols-1 lg:grid-cols-2 items-center gap-10 p-8 lg:p-12">
                {/* Mock inbound panel */}
                <div
                  className="rounded-2xl border border-white/10 bg-[#0b1024]/70 p-5"
                  aria-hidden="true"
                  style={{ transform: 'translateZ(30px)' }}
                >
                  {/* Incoming call being answered */}
                  <div className="flex items-center justify-between rounded-xl border border-emerald-400/20 bg-emerald-500/10 px-4 py-3">
                    <span className="flex items-center min-w-0">
                      <span className="h-10 w-10 rounded-full bg-gradient-to-br from-emerald-500 to-teal-500 flex items-center justify-center shadow-lg shadow-emerald-500/40 flex-shrink-0">
                        <PhoneIncoming className="h-5 w-5 text-white" />
                      </span>
                      <span className="ml-3 min-w-0">
                        <span className="block text-sm font-semibold text-white truncate">
                          {en ? 'Incoming call' : 'Appel entrant'}
                        </span>
                        <span className="block text-[11px] text-slate-500 truncate">+1 202 555 0148</span>
                      </span>
                    </span>
                    <span className="flex items-center text-xs text-emerald-300">
                      <span className="live-dot mr-1.5 !h-1.5 !w-1.5" />
                      {en ? 'AI answering' : 'IA répond'}
                    </span>
                  </div>

                  {/* Capability rows */}
                  <div className="mt-3 space-y-2">
                    {[
                      {
                        icon: CalendarCheck,
                        t: en ? 'Appointment booked' : 'Rendez-vous confirmé',
                        s: en ? 'Tomorrow · 2:30 PM' : 'Demain · 14 h 30',
                        c: 'text-indigo-300',
                      },
                      {
                        icon: UtensilsCrossed,
                        t: en ? 'Table reserved · 4 guests' : 'Table réservée · 4 personnes',
                        s: en ? 'Friday · 7:45 PM' : 'Vendredi · 19 h 45',
                        c: 'text-fuchsia-300',
                      },
                      {
                        icon: UtensilsCrossed,
                        t: en ? 'Order taken · $42.50' : 'Commande prise · 42,50 $',
                        s: en ? 'Pickup · 20 min' : 'À emporter · 20 min',
                        c: 'text-amber-300',
                      },
                    ].map((r) => (
                      <div
                        key={r.t}
                        className="flex items-center justify-between rounded-xl bg-white/[0.03] border border-white/[0.06] px-3 py-2.5"
                      >
                        <span className="flex items-center min-w-0">
                          <r.icon className={`h-4 w-4 mr-2.5 flex-shrink-0 ${r.c}`} />
                          <span className="text-sm text-white truncate">{r.t}</span>
                        </span>
                        <span className="text-[11px] text-slate-500 flex-shrink-0">{r.s}</span>
                      </div>
                    ))}
                  </div>

                  <div className="mt-3 flex items-center justify-center text-[11px] text-slate-500">
                    <Clock className="h-3.5 w-3.5 mr-1.5 text-emerald-400" />
                    {en ? 'Synced to Google Calendar · never misses a call' : 'Synchronisé à Google Agenda · ne rate aucun appel'}
                  </div>
                </div>

                {/* Copy */}
                <div>
                  <div className="inline-flex items-center rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3 py-1 text-sm text-emerald-300 mb-5">
                    <PhoneIncoming className="h-4 w-4 mr-2" />
                    {en ? 'New · Inbound' : 'Nouveau · Entrant'}
                  </div>
                  <h2 className="text-3xl sm:text-4xl font-extrabold text-white">
                    {en ? 'Now it answers your calls, too' : 'Désormais, elle répond aussi à vos appels'}
                  </h2>
                  <p className="mt-4 text-lg text-slate-400">
                    {en
                      ? 'Call-IA is no longer just outbound. A 24/7 AI receptionist picks up every incoming call, answers questions, and gets things done — even after hours, even when every line is busy.'
                      : 'Call-IA n’est plus seulement sortant. Une réceptionniste IA disponible 24/7 répond à chaque appel entrant, renseigne vos clients et accomplit les tâches — même après les heures, même quand toutes les lignes sont occupées.'}
                  </p>
                  <ul className="mt-6 space-y-3">
                    {[
                      en
                        ? 'Reception — books, reschedules & cancels appointments, synced to Google Calendar'
                        : 'Réception — prend, reporte et annule les rendez-vous, synchronisés à Google Agenda',
                      en
                        ? 'Restaurant — takes reservations and phone orders hands-free'
                        : 'Restaurant — prend les réservations et commandes par téléphone, sans intervention',
                      en
                        ? 'A dedicated inbound dashboard, agents and metering — separate from your outbound campaigns'
                        : 'Tableau de bord, agents et compteur entrants dédiés — séparés de vos campagnes sortantes',
                    ].map((line) => (
                      <li key={line} className="flex items-start text-sm text-slate-300">
                        <CheckCircle2 className="h-5 w-5 mr-2.5 text-emerald-400 flex-shrink-0" />
                        {line}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </TiltCard>
          </Reveal3D>
        </div>
      </div>

      {/* Voice cloning */}
      <div className="relative z-10 py-24">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <Reveal3D>
            <TiltCard maxTilt={4} className="glass-card overflow-hidden">
              <div className="grid grid-cols-1 lg:grid-cols-2 items-center gap-10 p-8 lg:p-12">
                {/* Copy */}
                <div className="order-2 lg:order-1">
                  <div className="inline-flex items-center rounded-full border border-fuchsia-400/30 bg-fuchsia-500/10 px-3 py-1 text-sm text-fuchsia-300 mb-5">
                    <Mic className="h-4 w-4 mr-2" />
                    {en ? 'New · Voice cloning' : 'Nouveau · Clonage de voix'}
                  </div>
                  <h2 className="text-3xl sm:text-4xl font-extrabold text-white">
                    {en ? 'Give it your own voice' : 'Donnez-lui votre propre voix'}
                  </h2>
                  <p className="mt-4 text-lg text-slate-400">
                    {en
                      ? 'Clone a branded voice right inside Agent Studio. A guided, read-along recorder walks you through a short script — words light up at the pace to speak — then your voice is ready to power any agent.'
                      : 'Clonez une voix de marque directement dans le Studio d’Agents. Un enregistreur guidé en lecture suivie vous fait lire un court texte — les mots s’illuminent au rythme à suivre — puis votre voix est prête à animer n’importe quel agent.'}
                  </p>
                  <ul className="mt-6 space-y-3">
                    {[
                      en
                        ? 'Guided karaoke recorder — record live or upload a clean sample'
                        : 'Enregistreur guidé en karaoké — enregistrez en direct ou téléversez un échantillon',
                      en
                        ? 'Private to your workspace — consent required before cloning'
                        : 'Privé à votre espace — consentement requis avant le clonage',
                      en
                        ? 'Pick a script language independent of the app — clone in French or English'
                        : 'Choisissez la langue du texte indépendamment de l’app — clonez en français ou anglais',
                    ].map((line) => (
                      <li key={line} className="flex items-start text-sm text-slate-300">
                        <CheckCircle2 className="h-5 w-5 mr-2.5 text-emerald-400 flex-shrink-0" />
                        {line}
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Mock clone recorder */}
                <div
                  className="order-1 lg:order-2 rounded-2xl border border-fuchsia-400/20 bg-gradient-to-br from-fuchsia-500/10 to-indigo-500/10 p-6"
                  aria-hidden="true"
                  style={{ transform: 'translateZ(30px)' }}
                >
                  <div className="flex flex-col items-center">
                    <OrbGL size={88} ring hue={300} />
                    {/* Karaoke line — current word highlighted */}
                    <p className="mt-5 text-center text-sm leading-relaxed">
                      {(en
                        ? ['The', 'quiet', 'harbour', 'glows', 'at', 'dawn']
                        : ['Le', 'port', 'tranquille', 'brille', 'à', 'l’aube']
                      ).map((w, i) => (
                        <span
                          key={i}
                          className={
                            i === 3
                              ? 'mx-0.5 rounded-md bg-fuchsia-500/30 px-1.5 py-0.5 font-semibold text-white'
                              : i < 3
                              ? 'mx-0.5 text-slate-300'
                              : 'mx-0.5 text-slate-600'
                          }
                        >
                          {w}
                        </span>
                      ))}
                    </p>
                    {/* Live waveform */}
                    <div className="mt-5 flex items-end justify-center gap-1 h-12 w-full">
                      {[0.7, 1.1, 0.6, 1.3, 0.8, 1.0, 0.5, 1.2, 0.9, 0.6, 1.1, 0.7, 1.0, 0.8].map((d, i) => (
                        <div
                          key={i}
                          className="wave-bar h-full"
                          style={{ animationDelay: `${i * 0.07}s`, animationDuration: `${d}s` }}
                        />
                      ))}
                    </div>
                    <div className="mt-5 flex items-center gap-2 text-xs">
                      <span className="inline-flex items-center rounded-full border border-rose-400/30 bg-rose-500/10 px-3 py-1.5 text-rose-300">
                        <AudioLines className="h-3.5 w-3.5 mr-1.5" />
                        {en ? 'Recording · 0:42' : 'Enregistrement · 0:42'}
                      </span>
                      <span className="inline-flex items-center rounded-full border border-emerald-400/20 bg-emerald-500/10 px-3 py-1.5 text-emerald-300">
                        <Check className="h-3.5 w-3.5 mr-1.5" />
                        {en ? 'Consent' : 'Consentement'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </TiltCard>
          </Reveal3D>
        </div>
      </div>

      {/* Product showcase */}
      <div className="relative z-10 py-24">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center">
            <h2 className="text-3xl sm:text-4xl font-extrabold text-white">
              {en ? 'Your command center' : 'Votre centre de commande'}
            </h2>
            <p className="mt-4 text-xl text-slate-400">
              {en
                ? 'Every call, campaign and insight — one beautiful dashboard.'
                : 'Chaque appel, campagne et statistique — un seul tableau de bord.'}
            </p>
          </div>

          <div className="mt-14">
            {/* Dashboard mockup (CSS, not a screenshot) */}
            <TiltCard maxTilt={5} className="glass-card overflow-hidden max-w-5xl mx-auto">
              <div className="flex items-center gap-2 px-4 py-3 border-b border-white/[0.07] bg-white/[0.03]" aria-hidden="true">
                <span className="h-3 w-3 rounded-full bg-rose-400/70" />
                <span className="h-3 w-3 rounded-full bg-amber-400/70" />
                <span className="h-3 w-3 rounded-full bg-emerald-400/70" />
                <span className="ml-3 text-xs text-slate-500">{en ? 'Dashboard' : 'Tableau de bord'}</span>
              </div>
              <div className="p-5 sm:p-6" aria-hidden="true">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[
                    { l: en ? 'Calls' : 'Appels', v: '1,284', d: '+12%' },
                    { l: en ? 'Minutes' : 'Minutes', v: '2,940', d: '+8%' },
                    { l: en ? 'Success' : 'Succès', v: '62%', d: '+5%' },
                    { l: en ? 'Leads' : 'Prospects', v: '173', d: '+21%' },
                  ].map((s) => (
                    <div key={s.l} className="rounded-xl border border-white/[0.07] bg-white/[0.03] p-3">
                      <p className="text-[11px] text-slate-500">{s.l}</p>
                      <p className="mt-1 text-xl font-bold text-white">{s.v}</p>
                      <span className="text-[10px] text-emerald-300">{s.d}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-4 grid grid-cols-1 lg:grid-cols-3 gap-4">
                  <div className="lg:col-span-2 rounded-xl border border-white/[0.07] bg-white/[0.03] p-4">
                    <p className="text-xs text-slate-400 mb-2">{en ? 'Calls this week' : 'Appels cette semaine'}</p>
                    <svg viewBox="0 0 320 90" className="w-full h-24" preserveAspectRatio="none">
                      <defs>
                        <linearGradient id="dashArea" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#818cf8" stopOpacity="0.5" />
                          <stop offset="100%" stopColor="#818cf8" stopOpacity="0" />
                        </linearGradient>
                      </defs>
                      <polygon fill="url(#dashArea)" points="0,72 40,58 80,62 120,40 160,46 200,28 240,34 280,18 320,26 320,90 0,90" />
                      <polyline fill="none" stroke="#a5b4fc" strokeWidth="2.5" points="0,72 40,58 80,62 120,40 160,46 200,28 240,34 280,18 320,26" />
                    </svg>
                  </div>
                  <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] p-4 flex items-center gap-3">
                    <svg viewBox="0 0 36 36" className="h-16 w-16 flex-shrink-0">
                      <circle cx="18" cy="18" r="15.9" fill="none" stroke="#1f2747" strokeWidth="3.6" />
                      <circle cx="18" cy="18" r="15.9" fill="none" stroke="#34d399" strokeWidth="3.6" strokeDasharray="62 100" strokeLinecap="round" transform="rotate(-90 18 18)" />
                    </svg>
                    <div>
                      <p className="text-xl font-bold text-white">62%</p>
                      <p className="text-[11px] text-slate-500">{en ? 'Interested' : 'Intéressés'}</p>
                    </div>
                  </div>
                </div>
                <div className="mt-4 rounded-xl border border-white/[0.07] bg-white/[0.03] p-2">
                  {[
                    { n: 'Sofia Rossi', s: en ? 'Interested' : 'Intéressé', c: 'text-emerald-300', t: '02:47' },
                    { n: 'Daniel Nguyen', s: en ? 'Callback' : 'Rappel', c: 'text-amber-300', t: '01:12' },
                    { n: 'Emily Carter', s: en ? 'Not interested' : 'Pas intéressé', c: 'text-slate-400', t: '00:48' },
                  ].map((r) => (
                    <div key={r.n} className="flex items-center justify-between px-3 py-2 text-sm">
                      <span className="text-slate-200">{r.n}</span>
                      <span className="flex items-center gap-3">
                        <span className={`text-xs ${r.c}`}>{r.s}</span>
                        <span className="text-xs font-mono text-slate-500">{r.t}</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </TiltCard>

            {/* Campaigns + Analytics mockups */}
            <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-8 max-w-5xl mx-auto">
              <TiltCard maxTilt={7} className="glass-card overflow-hidden">
                <div className="flex items-center gap-2 px-4 py-3 border-b border-white/[0.07] bg-white/[0.03]" aria-hidden="true">
                  <span className="h-3 w-3 rounded-full bg-rose-400/70" />
                  <span className="h-3 w-3 rounded-full bg-amber-400/70" />
                  <span className="h-3 w-3 rounded-full bg-emerald-400/70" />
                  <span className="ml-3 text-xs text-slate-500">{en ? 'Campaigns' : 'Campagnes'}</span>
                </div>
                <div className="p-4 space-y-3" aria-hidden="true">
                  {[
                    { n: en ? 'Q3 Acquisition' : 'Acquisition T3', p: 78 },
                    { n: en ? 'Win-back — May' : 'Reconquête — Mai', p: 45 },
                    { n: en ? 'Renewals' : 'Renouvellements', p: 92 },
                  ].map((c) => (
                    <div key={c.n} className="rounded-lg border border-white/[0.06] bg-white/[0.03] p-3">
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-sm text-white">{c.n}</span>
                        <span className="text-[11px] text-slate-500">{c.p}%</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                        <div className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-fuchsia-500" style={{ width: `${c.p}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
                <p className="px-5 py-4 text-sm text-slate-400">
                  {en ? 'Bulk campaigns with live progress' : 'Campagnes en masse avec progression en direct'}
                </p>
              </TiltCard>

              <TiltCard maxTilt={7} className="glass-card overflow-hidden">
                <div className="flex items-center gap-2 px-4 py-3 border-b border-white/[0.07] bg-white/[0.03]" aria-hidden="true">
                  <span className="h-3 w-3 rounded-full bg-rose-400/70" />
                  <span className="h-3 w-3 rounded-full bg-amber-400/70" />
                  <span className="h-3 w-3 rounded-full bg-emerald-400/70" />
                  <span className="ml-3 text-xs text-slate-500">{en ? 'Analytics' : 'Analytiques'}</span>
                </div>
                <div className="p-4" aria-hidden="true">
                  <svg viewBox="0 0 240 96" className="w-full h-28">
                    {[28, 52, 40, 70, 58, 84, 66].map((h, i) => (
                      <rect
                        key={i}
                        x={12 + i * 32}
                        y={96 - h}
                        width="18"
                        height={h}
                        rx="3"
                        fill={i % 2 ? '#22d3ee' : '#818cf8'}
                        opacity={0.85}
                      />
                    ))}
                  </svg>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    {[
                      { l: en ? 'Avg call' : 'Appel moy.', v: '1m 58s' },
                      { l: en ? 'Connect' : 'Connexion', v: '71%' },
                      { l: en ? 'Booked' : 'RDV', v: '128' },
                    ].map((s) => (
                      <div key={s.l} className="rounded-lg border border-white/[0.06] bg-white/[0.03] p-2 text-center">
                        <p className="text-sm font-bold text-white">{s.v}</p>
                        <p className="text-[10px] text-slate-500">{s.l}</p>
                      </div>
                    ))}
                  </div>
                </div>
                <p className="px-5 py-4 text-sm text-slate-400">
                  {en ? 'Real-time call analytics' : 'Analytiques d’appels en temps réel'}
                </p>
              </TiltCard>
            </div>

            {/* New app screen: Agent Studio with the AI builder (CSS mockup) */}
            <div className="mt-8 max-w-5xl mx-auto">
              <TiltCard maxTilt={5} className="glass-card overflow-hidden">
                {/* Window chrome */}
                <div className="flex items-center gap-2 px-4 py-3 border-b border-white/[0.07] bg-white/[0.03]">
                  <span className="h-3 w-3 rounded-full bg-rose-400/70" />
                  <span className="h-3 w-3 rounded-full bg-amber-400/70" />
                  <span className="h-3 w-3 rounded-full bg-emerald-400/70" />
                  <span className="ml-3 text-xs text-slate-500">
                    {en ? 'Agent Studio' : 'Studio d’Agents'}
                  </span>
                </div>

                {/* Body */}
                <div className="p-6" aria-hidden="true">
                  <div className="flex items-center justify-between mb-5">
                    <div>
                      <p className="text-lg font-bold text-white">
                        {en ? 'Agent Studio' : 'Studio d’Agents'}
                      </p>
                      <p className="text-xs text-slate-500">
                        {en
                          ? 'Create, fine-tune and test your AI agents'
                          : 'Créez, affinez et testez vos agents IA'}
                      </p>
                    </div>
                    <span className="inline-flex items-center px-3 py-1.5 text-xs font-semibold rounded-lg text-white bg-gradient-to-r from-indigo-500 to-violet-500">
                      + {en ? 'New agent' : 'Nouvel agent'}
                    </span>
                  </div>

                  {/* AI builder box */}
                  <div className="rounded-xl border border-indigo-400/30 bg-gradient-to-br from-indigo-500/10 to-fuchsia-500/10 p-4 mb-5">
                    <div className="flex items-center mb-2">
                      <Sparkles className="h-4 w-4 mr-2 text-indigo-300" />
                      <p className="text-sm font-medium text-indigo-100">
                        {en ? 'Build with AI' : 'Créer avec l’IA'}
                      </p>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-[#0b1024]/70 px-3 py-2.5 text-xs text-slate-300 leading-relaxed">
                      {en
                        ? '“Bilingual support agent for a telecom — calm, reassuring, resolves billing questions and books a callback.”'
                        : '« Agent de support bilingue pour un opérateur télécom — calme, rassurant, règle les questions de facturation et planifie un rappel. »'}
                    </div>
                    <div className="mt-2 flex justify-end">
                      <span className="inline-flex items-center px-3 py-1.5 text-xs font-semibold rounded-lg text-white bg-gradient-to-r from-indigo-500 to-violet-500">
                        <Sparkles className="h-3.5 w-3.5 mr-1.5" />
                        {en ? 'Generate & create' : 'Générer et créer'}
                      </span>
                    </div>
                  </div>

                  {/* Agent cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {[
                      { name: en ? 'Sales — Internet' : 'Ventes — Internet', voice: 'Emma', llm: 'Gemini 3.8 Flash', hue: 0 },
                      { name: en ? 'Loyalty — Win-back' : 'Fidélité — Reconquête', voice: 'Alexander', llm: 'Claude Sonnet', hue: 150 },
                      { name: en ? 'Support — Billing' : 'Support — Facturation', voice: 'Maya', llm: 'Gemini 3.8 Flash', hue: 260 },
                    ].map((a) => (
                      <div key={a.name} className="rounded-xl border border-white/[0.07] bg-white/[0.03] p-4">
                        <OrbGL size={44} ring hue={a.hue} className="mb-3" />
                        <p className="text-sm font-semibold text-white truncate">{a.name}</p>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          <span className="inline-flex items-center rounded-full bg-sky-500/15 text-sky-300 border border-sky-400/20 px-2 py-0.5 text-[10px]">
                            EN
                          </span>
                          <span className="inline-flex items-center rounded-full bg-fuchsia-500/15 text-fuchsia-300 border border-fuchsia-400/20 px-2 py-0.5 text-[10px]">
                            {a.voice}
                          </span>
                          <span className="inline-flex items-center rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-400/20 px-2 py-0.5 text-[10px]">
                            {a.llm}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </TiltCard>
              <p className="mt-4 text-center text-sm text-slate-400">
                {en
                  ? 'Agent Studio — design agents in plain language'
                  : 'Studio d’Agents — concevez vos agents en langage clair'}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Team workspaces */}
      <div className="relative z-10 py-24">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <Reveal3D>
          <TiltCard maxTilt={4} className="glass-card overflow-hidden">
            <div className="grid grid-cols-1 lg:grid-cols-2 items-center gap-10 p-8 lg:p-12">
              {/* Mock team panel */}
              <div className="order-2 lg:order-1 rounded-2xl border border-white/10 bg-[#0b1024]/70 p-5" aria-hidden="true">
                <div className="flex items-center justify-between mb-4">
                  <p className="text-sm font-semibold text-white flex items-center">
                    <UsersRound className="h-4 w-4 mr-2 text-indigo-300" />
                    Acme Telecom
                  </p>
                  <span className="text-[10px] text-slate-400 border border-white/10 rounded-full px-2 py-0.5">
                    {en ? 'Workspace' : 'Espace'}
                  </span>
                </div>
                <div className="space-y-2">
                  {[
                    { n: 'Sophie Laurent', e: 'sophie@acme.com', r: en ? 'Owner' : 'Propriétaire', c: 'text-amber-300' },
                    { n: 'Marco Silva', e: 'marco@acme.com', r: 'Admin', c: 'text-indigo-300' },
                    { n: 'Leah Kim', e: 'leah@acme.com', r: en ? 'Member' : 'Membre', c: 'text-slate-300' },
                  ].map((m) => (
                    <div
                      key={m.e}
                      className="flex items-center justify-between rounded-xl bg-white/[0.03] border border-white/[0.06] px-3 py-2.5"
                    >
                      <span className="flex items-center min-w-0">
                        <span className="h-8 w-8 rounded-full bg-gradient-to-br from-indigo-500/40 to-fuchsia-500/40 flex items-center justify-center text-xs font-semibold text-white flex-shrink-0">
                          {m.n.charAt(0)}
                        </span>
                        <span className="ml-2.5 min-w-0">
                          <span className="block text-sm text-white truncate">{m.n}</span>
                          <span className="block text-[11px] text-slate-500 truncate">{m.e}</span>
                        </span>
                      </span>
                      <span className={`text-xs font-medium ${m.c}`}>{m.r}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-4 flex gap-2">
                  <div className="flex-1 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-slate-400">
                    teammate@acme.com
                  </div>
                  <span className="inline-flex items-center px-3 py-2 text-xs font-semibold rounded-lg text-white bg-gradient-to-r from-indigo-500 to-violet-500">
                    <Mail className="h-3.5 w-3.5 mr-1.5" />
                    {en ? 'Invite' : 'Inviter'}
                  </span>
                </div>
              </div>

              {/* Copy */}
              <div className="order-1 lg:order-2">
                <div className="inline-flex items-center rounded-full border border-indigo-400/30 bg-indigo-500/10 px-3 py-1 text-sm text-indigo-300 mb-5">
                  <UserPlus className="h-4 w-4 mr-2" />
                  {en ? 'New' : 'Nouveau'}
                </div>
                <h2 className="text-3xl sm:text-4xl font-extrabold text-white">
                  {en ? 'Run it with your whole team' : 'Travaillez en équipe'}
                </h2>
                <p className="mt-4 text-lg text-slate-400">
                  {en
                    ? 'Invite teammates into one shared workspace — your contacts, campaigns, agents, calls and leads, all in one place. Each person gets the right access, and minutes are pooled across the team on a single plan.'
                    : 'Invitez vos coéquipiers dans un espace de travail partagé — vos contacts, campagnes, agents, appels et prospects, au même endroit. Chacun obtient le bon niveau d’accès, et les minutes sont mises en commun sur un seul forfait.'}
                </p>
                <ul className="mt-6 space-y-3">
                  {[
                    en
                      ? 'Invite by email — owner, admin and member roles'
                      : 'Invitation par e-mail — rôles propriétaire, admin et membre',
                    en
                      ? 'Everyone shares the same agents, data and analytics'
                      : 'Tous partagent les mêmes agents, données et analytiques',
                    en
                      ? 'One plan, pooled minutes — fully isolated from other companies'
                      : 'Un forfait, minutes mutualisées — isolé des autres entreprises',
                  ].map((line) => (
                    <li key={line} className="flex items-start text-sm text-slate-300">
                      <CheckCircle2 className="h-5 w-5 mr-2.5 text-emerald-400 flex-shrink-0" />
                      {line}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </TiltCard>
          </Reveal3D>
        </div>
      </div>

      {/* Live demo teaser */}
      <div className="relative z-10 py-24">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <TiltCard maxTilt={4} className="glass-card overflow-hidden">
            <div className="grid grid-cols-1 lg:grid-cols-2 items-center">
              {/* Live voice orb (the exact WebGL shader) */}
              <div className="relative h-72 flex items-center justify-center" aria-hidden="true">
                <OrbGL size={220} ring />
              </div>

              <div className="p-8 lg:p-12">
                <h2 className="text-3xl font-extrabold text-white">
                  {en ? "Don't take our word for it." : 'Ne nous croyez pas sur parole.'}
                </h2>
                <p className="mt-3 text-lg text-slate-400">
                  {en
                    ? 'Talk to the agent yourself — a real voice conversation, right in your browser. No signup, no credit card.'
                    : 'Parlez vous-même à l’agent — une vraie conversation vocale, directement dans votre navigateur. Sans inscription, sans carte de crédit.'}
                </p>
                <MagneticButton
                  onClick={() => navigate('/demo')}
                  strength={10}
                  className="mt-8 inline-flex items-center px-7 py-3.5 text-base font-semibold rounded-2xl text-white bg-gradient-to-r from-indigo-500 via-violet-500 to-fuchsia-500 shadow-xl shadow-indigo-500/40 hover:shadow-indigo-500/60 hover:scale-[1.03] transition-all"
                >
                  {t('liveDemo')}
                  <ArrowRight className="ml-2 h-5 w-5" />
                </MagneticButton>
              </div>
            </div>
          </TiltCard>
        </div>
      </div>

      {/* Pricing teaser */}
      <div className="relative z-10 py-24">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center">
            <h2 className="text-3xl sm:text-4xl font-extrabold text-white">
              {en ? 'Simple, transparent pricing' : 'Tarification simple et transparente'}
            </h2>
          </div>
          <Reveal3D className="mt-12">
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-3">
            {pricingTeaser.map((plan) => (
              <TiltCard
                key={plan.name}
                maxTilt={7}
                onClick={() => navigate('/pricing')}
                className={`cursor-pointer p-6 text-center rounded-2xl ${
                  plan.popular ? 'glow-border' : ''
                }`}
              >
                <div
                  className={
                    plan.popular
                      ? 'rounded-2xl bg-[#0b1024]/95 p-6 -m-6'
                      : 'rounded-2xl border border-white/10 bg-white/[0.04] backdrop-blur-xl p-6 -m-6'
                  }
                >
                  <p className="text-sm font-medium text-indigo-300">{plan.name}</p>
                  <p className="mt-2 text-4xl font-bold text-white">
                    {plan.price}
                    {plan.price.includes('$') && (
                      <span className="text-base font-normal text-slate-500">/min</span>
                    )}
                  </p>
                  <p className="mt-3 text-sm text-slate-400">{plan.tagline}</p>
                  {plan.popular && (
                    <span className="mt-4 inline-flex items-center text-xs font-semibold text-fuchsia-300">
                      <Check className="h-3.5 w-3.5 mr-1" />
                      {t('mostPopular')}
                    </span>
                  )}
                </div>
              </TiltCard>
            ))}
          </div>
          </Reveal3D>
          <div className="mt-10 text-center">
            <button
              onClick={() => navigate('/pricing')}
              className="inline-flex items-center text-indigo-300 hover:text-indigo-200 font-medium transition-colors"
            >
              {en ? 'See full pricing & free trial' : 'Voir tous les tarifs et l’essai gratuit'}
              <ArrowRight className="ml-1.5 h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* FAQ */}
      <div className="relative z-10 py-24">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center">
            <h2 className="text-3xl sm:text-4xl font-extrabold text-white">
              {en ? 'Questions, answered' : 'Vos questions, nos réponses'}
            </h2>
          </div>
          <div className="mt-12 space-y-4">
            {faqs.map((faq, i) => (
              <div key={i} className="glass-card overflow-hidden">
                <button
                  onClick={() => setOpenFaq(openFaq === i ? null : i)}
                  className="w-full flex items-center justify-between px-6 py-5 text-left hover:bg-white/[0.03] transition-colors"
                  aria-expanded={openFaq === i}
                >
                  <span className="text-base font-semibold text-white pr-4">{faq.q}</span>
                  <ChevronDown
                    className={`h-5 w-5 flex-shrink-0 text-indigo-300 transition-transform duration-300 ${
                      openFaq === i ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                <div
                  className={`grid transition-all duration-300 ease-out ${
                    openFaq === i ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                  }`}
                >
                  <div className="overflow-hidden">
                    <p className="px-6 pb-5 text-sm text-slate-400 leading-relaxed">{faq.a}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* CTA */}
      <div className="relative z-10 pb-24">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <TiltCard maxTilt={4} className="glow-border rounded-3xl">
            <div className="rounded-3xl bg-[#0b1024]/95 px-8 py-16 text-center">
              <h2 className="text-3xl sm:text-4xl font-extrabold text-white">{t('readyToTransform')}</h2>
              <p className="mt-4 text-lg text-slate-400">{t('startTrial')}</p>
              <MagneticButton
                onClick={() => navigate('/pricing')}
                strength={10}
                className="mt-8 inline-flex items-center justify-center px-8 py-3.5 text-base font-semibold rounded-2xl text-white bg-gradient-to-r from-indigo-500 via-violet-500 to-fuchsia-500 shadow-xl shadow-indigo-500/40 hover:shadow-indigo-500/60 hover:scale-[1.03] transition-all"
              >
                {t('getStartedButton')}
                <ArrowRight className="ml-2 h-5 w-5" />
              </MagneticButton>
            </div>
          </TiltCard>
        </div>
      </div>

      {/* Footer */}
      <footer className="relative z-10 border-t border-white/[0.07] pt-12 pb-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-8">
            {/* Brand */}
            <div className="col-span-2 sm:col-span-1">
              <div className="flex items-center">
                <div className="h-8 w-8 rounded-lg bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 flex items-center justify-center shadow-lg shadow-indigo-500/40">
                  <Phone className="h-4 w-4 text-white" />
                </div>
                <span className="ml-2 text-lg font-bold text-white">
                  Call<span className="text-gradient">-IA</span>
                </span>
              </div>
              <p className="mt-3 text-sm text-slate-500 max-w-[15rem]">
                {en ? 'AI calls, human warmth.' : 'Appels IA, chaleur humaine.'}
              </p>
            </div>

            {/* Product */}
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                {en ? 'Product' : 'Produit'}
              </p>
              <ul className="mt-4 space-y-2.5 text-sm">
                <li>
                  <Link to="/pricing" className="text-slate-500 hover:text-slate-300 transition-colors">
                    {en ? 'Pricing' : 'Tarifs'}
                  </Link>
                </li>
                <li>
                  <Link to="/demo" className="text-slate-500 hover:text-slate-300 transition-colors">
                    {en ? 'Live demo' : 'Démo en direct'}
                  </Link>
                </li>
                <li>
                  <Link to="/login" className="text-slate-500 hover:text-slate-300 transition-colors">
                    {en ? 'Sign in' : 'Connexion'}
                  </Link>
                </li>
              </ul>
            </div>

            {/* Use Cases */}
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                {en ? 'Use Cases' : 'Cas d’usage'}
              </p>
              <ul className="mt-4 space-y-2.5 text-sm">
                {[
                  { en: 'Sales', fr: 'Ventes' },
                  { en: 'Marketing', fr: 'Marketing' },
                  { en: 'Talent Acquisition', fr: 'Acquisition de talents' },
                  { en: 'Customer Support', fr: 'Service client' },
                  { en: 'Higher Education', fr: 'Enseignement supérieur' },
                  { en: 'Telehealth', fr: 'Télésanté' },
                  { en: 'Professional Services', fr: 'Services professionnels' },
                  { en: 'Hiring Marketplace', fr: 'Place de marché de recrutement' },
                  { en: 'Human Resources', fr: 'Ressources humaines' },
                  { en: 'Tutoring', fr: 'Tutorat' },
                  { en: 'C-suite', fr: 'Direction' },
                  { en: 'Law', fr: 'Droit' },
                ].map((u) => (
                  <li key={u.en}>
                    <Link to="/contact-sales" className="text-slate-500 hover:text-slate-300 transition-colors">
                      {en ? u.en : u.fr}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>

            {/* Legal */}
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                {en ? 'Legal' : 'Légal'}
              </p>
              <ul className="mt-4 space-y-2.5 text-sm">
                <li>
                  <Link to="/legal" className="text-slate-500 hover:text-slate-300 transition-colors">
                    {en ? 'Legal & Privacy' : 'Mentions légales et confidentialité'}
                  </Link>
                </li>
                <li>
                  <Link to="/legal" className="text-slate-500 hover:text-slate-300 transition-colors">
                    {en ? 'Data & retention' : 'Données et conservation'}
                  </Link>
                </li>
                <li>
                  <Link to="/legal" className="text-slate-500 hover:text-slate-300 transition-colors">
                    {en ? 'Consent & recording' : 'Consentement et enregistrement'}
                  </Link>
                </li>
              </ul>
            </div>

            {/* Contact */}
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                {en ? 'Contact' : 'Contact'}
              </p>
              <ul className="mt-4 space-y-2.5 text-sm">
                <li>
                  <a href="mailto:contact@call-ia.com" className="flex items-center text-slate-500 hover:text-slate-300 transition-colors">
                    <Mail className="h-4 w-4 mr-2" />
                    contact@call-ia.com
                  </a>
                </li>
                <li>
                  <Link to="/contact-sales" className="flex items-center text-slate-500 hover:text-slate-300 transition-colors">
                    <UsersRound className="h-4 w-4 mr-2" />
                    {en ? 'Contact sales' : 'Contacter les ventes'}
                  </Link>
                </li>
                <li className="flex items-center text-slate-500">
                  <Globe2 className="h-4 w-4 mr-2" />
                  English · Français
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-10 pt-6 border-t border-white/[0.07] flex flex-col sm:flex-row items-center justify-between gap-3 text-sm text-slate-500">
            <span>© {new Date().getFullYear()} Call-IA</span>
            <span className="flex items-center">
              <ShieldCheck className="h-4 w-4 mr-2 text-emerald-400" />
              {en ? 'Consent, AI disclosure & privacy — by country' : 'Consentement, transparence IA et vie privée — par pays'}
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default Landing;
