import React from 'react';
import { Link } from 'react-router-dom';
import { Phone, Languages, ShieldCheck, FileText, Database, Clock, Mail, Mic, PhoneCall, Bot, Globe2 } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';

/**
 * Legal & Privacy page (/legal and /privacy). Plain-language summary of how Call-IA
 * handles call data and the kinds of rules that apply around the world (consent,
 * do-not-call lists, AI disclosure, recording, retention), with a short overview
 * by region. This is an informational template, NOT legal advice; the business
 * using Call-IA is the data controller and should have counsel review its own
 * policy. Bilingual via useLanguage.
 */
const Legal = () => {
  const { language, setLanguage } = useLanguage();
  const en = language === 'en';

  const updated = en ? 'Last updated: December 2026' : 'Dernière mise à jour : décembre 2026';

  const sections = [
    {
      icon: Mic,
      title: en ? 'Conversations with our website demo' : 'Conversations avec la démo de notre site',
      body: en
        ? 'When you talk or write to the AI agent on our demo page, the conversation is recorded and kept for training and quality improvement of our AI agents. This includes your voice (if you talk), the transcript, and your first name if you enter it. It is processed and stored by our voice provider, ElevenLabs, which may be outside your country, and is kept for up to 24 months. Please don’t share sensitive information in the demo. You can ask us to delete your conversation at any time using the contact below; tell us the date and approximate time so we can find it.'
        : 'Lorsque vous parlez ou écrivez à l’agent IA sur notre page de démo, la conversation est enregistrée et conservée à des fins de formation et d’amélioration de la qualité de nos agents IA. Cela comprend votre voix (si vous parlez), la transcription et votre prénom si vous l’inscrivez. Elle est traitée et stockée par notre fournisseur vocal, ElevenLabs, possiblement à l’extérieur de votre pays, et conservée jusqu’à 24 mois. Évitez de communiquer des renseignements sensibles dans la démo. Vous pouvez demander la suppression de votre conversation à tout moment à l’adresse ci-dessous; indiquez la date et l’heure approximative pour que nous puissions la retrouver.',
    },
    {
      icon: FileText,
      title: en ? 'What we collect' : 'Ce que nous recueillons',
      body: en
        ? 'To place and receive calls on your behalf, Call-IA processes the contacts you import (names and phone numbers), call recordings and transcripts, call outcomes and metadata (time, duration, result), and your account details. We act as a service provider (processor) on your behalf — you remain the controller of the personal information of the people you call.'
        : 'Pour passer et recevoir des appels en votre nom, Call-IA traite les contacts que vous importez (noms et numéros), les enregistrements et transcriptions d’appels, les résultats et métadonnées d’appels (heure, durée, résultat) et les détails de votre compte. Nous agissons comme fournisseur de services (sous-traitant) pour votre compte — vous demeurez le responsable des renseignements personnels des personnes appelées.',
    },
    {
      icon: ShieldCheck,
      title: en ? 'Consent & call recording' : 'Consentement et enregistrement des appels',
      body: en
        ? 'Calling rules depend mostly on where the person you call is, not only on where your business is. Many countries require prior consent before a marketing call made with an AI or recorded voice, keep a do-not-call list you must respect, and expect the caller to be able to prove consent. If you record a call, you generally have to tell the other person and explain why; in some places everyone on the call must agree. Your agents can be configured to disclose recording at the start of a call.'
        : 'Les règles d’appel dépendent surtout de l’endroit où se trouve la personne appelée, et pas seulement de celui de votre entreprise. De nombreux pays exigent un consentement préalable avant un appel commercial passé avec une voix IA ou enregistrée, tiennent une liste d’opposition à respecter et attendent de l’appelant qu’il puisse prouver le consentement. Si vous enregistrez un appel, vous devez généralement en informer votre interlocuteur et lui expliquer pourquoi ; à certains endroits, tous les participants doivent être d’accord. Vos agents peuvent être configurés pour annoncer l’enregistrement au début de l’appel.',
    },
    {
      icon: Bot,
      title: en ? 'Telling people they’re talking to an AI' : 'Dire que l’on parle à une IA',
      body: en
        ? 'A growing number of laws require people to be told when they are talking to an AI. We recommend that your agent says so at the start of the call, and answers honestly whenever someone asks. You write your agent’s opening line and instructions, so you can add this in the language of the person you call.'
        : 'De plus en plus de lois exigent d’informer les personnes lorsqu’elles parlent à une IA. Nous recommandons que votre agent le dise dès le début de l’appel et réponde honnêtement si on lui pose la question. Vous rédigez la phrase d’accueil et les consignes de votre agent : vous pouvez donc l’ajouter dans la langue de la personne appelée.',
    },
    {
      icon: Clock,
      title: en ? 'How long we keep data' : 'Durée de conservation',
      body: en
        ? 'Most privacy laws follow the same principle: keep personal information only as long as you need it for the purpose you collected it for, then delete or anonymize it. They rarely set a fixed number of months, so you should decide on a period that fits your purpose (for example quality or dispute resolution). Contacts can be deleted from your workspace, and you can ask us to delete recordings and transcripts using the contact below.'
        : 'La plupart des lois sur la vie privée suivent le même principe : ne conserver les données personnelles que le temps nécessaire à la finalité pour laquelle elles ont été recueillies, puis les supprimer ou les anonymiser. Elles fixent rarement un nombre de mois précis : à vous de définir une durée adaptée à votre finalité (qualité, règlement de litiges, etc.). Les contacts peuvent être supprimés depuis votre espace, et vous pouvez nous demander de supprimer des enregistrements et des transcriptions à l’adresse ci-dessous.',
    },
    {
      icon: Globe2,
      title: en ? 'Where data is processed' : 'Où les données sont traitées',
      body: en
        ? 'Call-IA relies on specialised providers: ElevenLabs for voices and conversations, Twilio for phone lines, and Anthropic for the AI agent builder. They may process data outside your country. If your local law sets conditions for sending personal data abroad, make sure they are met before you go live, and contact us if you need information.'
        : 'Call-IA s’appuie sur des fournisseurs spécialisés : ElevenLabs pour les voix et les conversations, Twilio pour les lignes téléphoniques et Anthropic pour le générateur d’agents IA. Ils peuvent traiter des données en dehors de votre pays. Si votre loi locale encadre l’envoi de données personnelles à l’étranger, assurez-vous que ses conditions sont remplies avant la mise en service, et contactez-nous si vous avez besoin d’informations.',
    },
    {
      icon: Database,
      title: en ? 'Your rights & deletion' : 'Vos droits et la suppression',
      body: en
        ? 'Individuals can ask to access, correct, or delete their personal information, and to know how it’s used. We help you honour those requests: you can view and correct contacts and delete them from your workspace, and we delete recordings and transcripts on request. Each company’s data is isolated from every other company’s.'
        : 'Les personnes peuvent demander à consulter, corriger ou supprimer leurs renseignements personnels, et à savoir comment ils sont utilisés. Nous vous aidons à honorer ces demandes : vous pouvez consulter, corriger et supprimer les contacts depuis votre espace, et nous supprimons les enregistrements et transcriptions sur demande. Les données de chaque entreprise sont isolées de celles des autres.',
    },
    {
      icon: ShieldCheck,
      title: en ? 'Security' : 'Sécurité',
      body: en
        ? 'Access is protected by authentication with brute-force protection, per-company data isolation, and encrypted transport. Voice cloning requires explicit consent before a voice can be created, and cloned voices are private to the workspace that created them.'
        : 'L’accès est protégé par une authentification avec protection contre les attaques par force brute, l’isolation des données par entreprise et un transport chiffré. Le clonage de voix exige un consentement explicite avant la création d’une voix, et les voix clonées restent privées à l’espace qui les a créées.',
    },
  ];

  // Short overview only; keep each line to rules confirmed on the official site it links to.
  const regions = [
    {
      name: en ? 'European Union' : 'Union européenne',
      text: en
        ? 'The GDPR covers personal data, and each country has its own rules for marketing calls. Under the AI Act, people must be told they are interacting with an AI unless it is obvious. In France, marketing calls to consumers have required prior consent since August 11, 2026, except about an existing contract.'
        : 'Le RGPD couvre les données personnelles, et chaque pays a ses propres règles pour les appels commerciaux. Selon le règlement sur l’IA, les personnes doivent savoir qu’elles interagissent avec une IA, sauf si c’est évident. En France, le démarchage téléphonique des consommateurs exige un consentement préalable depuis le 11 août 2026, sauf pour un contrat en cours.',
      href: 'https://commission.europa.eu/law/law-topic/data-protection_en',
      link: en ? 'European Commission' : 'Commission européenne',
    },
    {
      name: en ? 'United Kingdom' : 'Royaume-Uni',
      text: en
        ? 'The UK GDPR and PECR apply. Automated marketing calls need the person’s specific consent, and live marketing calls must respect the Telephone Preference Service.'
        : 'Le UK GDPR et le PECR s’appliquent. Les appels commerciaux automatisés exigent un consentement spécifique, et les appels commerciaux en direct doivent respecter le Telephone Preference Service.',
      href: 'https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guide-to-pecr/electronic-and-telephone-marketing/telephone-marketing/',
      link: 'ICO',
    },
    {
      name: en ? 'United States' : 'États-Unis',
      text: en
        ? 'Under the TCPA, AI-generated voices count as artificial voices: calls generally need prior express consent, in writing for marketing. The National Do Not Call Registry applies to telemarketing, and states add their own rules, including on recording.'
        : 'Selon le TCPA, les voix générées par IA sont considérées comme artificielles : les appels exigent généralement un consentement exprès préalable, par écrit pour le marketing. Le National Do Not Call Registry s’applique au télémarketing, et les États ajoutent leurs propres règles, notamment sur l’enregistrement.',
      href: 'https://docs.fcc.gov/public/attachments/FCC-24-17A1.pdf',
      link: 'FCC',
    },
    {
      name: 'Canada',
      text: en
        ? 'Federal and provincial privacy laws apply. Automated calls that sell something need express consent, and telemarketing to consumers must respect the National Do Not Call List.'
        : 'Les lois fédérales et provinciales sur la vie privée s’appliquent. Les appels automatisés de vente exigent un consentement exprès, et le télémarketing auprès des consommateurs doit respecter la Liste nationale de numéros de télécommunication exclus.',
      href: 'https://crtc.gc.ca/eng/phone/telemarketing/tobligations/rules-regles.htm',
      link: 'CRTC',
    },
    {
      name: en ? 'Everywhere else' : 'Ailleurs dans le monde',
      text: en
        ? 'Many other countries have their own privacy law, calling hours and do-not-call list. Check the rules of every country you plan to call before launching a campaign.'
        : 'Beaucoup d’autres pays ont leur propre loi sur la vie privée, leurs horaires d’appel et leur liste d’opposition. Vérifiez les règles de chaque pays que vous comptez appeler avant de lancer une campagne.',
    },
  ];

  return (
    <div className="min-h-screen aurora-bg text-slate-200 overflow-x-hidden">
      <div className="aurora-grid" aria-hidden="true" />

      {/* Header */}
      <div className="relative z-10 max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 pt-10">
        <div className="flex items-center justify-between mb-12">
          <Link to="/" className="flex items-center hover:opacity-90 transition-opacity">
            <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 flex items-center justify-center shadow-lg shadow-indigo-500/40">
              <Phone className="h-5 w-5 text-white" />
            </div>
            <span className="ml-2.5 text-xl font-bold text-white">
              Call<span className="text-gradient">-IA</span>
            </span>
          </Link>
          <button
            onClick={() => setLanguage(en ? 'fr' : 'en')}
            className="inline-flex items-center px-4 py-2 rounded-xl border border-white/15 text-sm font-medium text-slate-200 hover:bg-white/10 transition-colors"
          >
            <Languages className="h-5 w-5 mr-2 text-slate-400" />
            {en ? 'Français' : 'English'}
          </button>
        </div>

        <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-white">
          <span className="text-gradient">{en ? 'Legal & Privacy' : 'Mentions légales et confidentialité'}</span>
        </h1>
        <p className="mt-4 text-lg text-slate-400">
          {en
            ? 'How Call-IA handles call data, and the rules to know wherever you call.'
            : 'Comment Call-IA traite les données d’appels, et les règles à connaître où que vous appeliez.'}
        </p>
        <p className="mt-2 text-sm text-slate-500">{updated}</p>
      </div>

      {/* Disclaimer */}
      <div className="relative z-10 max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 mt-10">
        <div className="rounded-2xl border border-amber-400/30 bg-amber-500/10 p-5 text-sm text-amber-200/90">
          {en
            ? 'This page is an informational summary, not legal advice. The business using Call-IA is responsible for its own compliance and should have its privacy policy and consent scripts reviewed by qualified counsel before going live.'
            : 'Cette page est un résumé informatif et ne constitue pas un avis juridique. L’entreprise qui utilise Call-IA est responsable de sa propre conformité et devrait faire réviser sa politique de confidentialité et ses scripts de consentement par un conseiller juridique qualifié avant la mise en service.'}
        </div>
      </div>

      {/* Sections */}
      <div className="relative z-10 max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 mt-10 space-y-5 pb-10">
        {sections.map((s) => (
          <div key={s.title} className="glass-card p-6 sm:p-7">
            <div className="flex items-center mb-3">
              <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-500 flex items-center justify-center shadow-lg shadow-indigo-500/30 flex-shrink-0">
                <s.icon className="h-5 w-5 text-white" />
              </div>
              <h2 className="ml-3 text-lg font-semibold text-white">{s.title}</h2>
            </div>
            <p className="text-sm text-slate-400 leading-relaxed">{s.body}</p>
          </div>
        ))}

        {/* Rules by region */}
        <div className="glass-card p-6 sm:p-7">
          <div className="flex items-center mb-3">
            <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-sky-500 to-indigo-500 flex items-center justify-center shadow-lg shadow-sky-500/30 flex-shrink-0">
              <Globe2 className="h-5 w-5 text-white" />
            </div>
            <h2 className="ml-3 text-lg font-semibold text-white">
              {en ? 'Rules by region' : 'Règles par région'}
            </h2>
          </div>
          <p className="text-sm text-slate-400 leading-relaxed">
            {en
              ? 'A starting point, not a complete list. Laws change, so check the official source for the countries you call.'
              : 'Un point de départ, pas une liste complète. Les lois évoluent : consultez la source officielle pour les pays que vous appelez.'}
          </p>
          <dl className="mt-4 divide-y divide-white/[0.07]">
            {regions.map((r) => (
              <div key={r.name} className="py-4 last:pb-0 sm:grid sm:grid-cols-[9rem_1fr] sm:gap-5">
                <dt className="text-sm font-semibold text-slate-200">{r.name}</dt>
                <dd className="mt-1 sm:mt-0 text-sm text-slate-400 leading-relaxed">
                  {r.text}
                  {r.href && (
                    <>
                      {' '}
                      <a href={r.href} target="_blank" rel="noopener noreferrer" className="text-indigo-300 hover:text-indigo-200 whitespace-nowrap">
                        {en ? 'Source:' : 'Source :'} {r.link}
                      </a>
                    </>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </div>

        {/* Contact */}
        <div className="glass-card p-6 sm:p-7">
          <div className="flex items-center mb-3">
            <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-500 flex items-center justify-center shadow-lg shadow-emerald-500/30 flex-shrink-0">
              <Mail className="h-5 w-5 text-white" />
            </div>
            <h2 className="ml-3 text-lg font-semibold text-white">
              {en ? 'Contact & privacy requests' : 'Contact et demandes de confidentialité'}
            </h2>
          </div>
          <p className="text-sm text-slate-400 leading-relaxed">
            {en
              ? 'For privacy questions, data access or deletion requests, reach our privacy contact:'
              : 'Pour toute question de confidentialité ou demande d’accès ou de suppression, contactez notre responsable :'}
          </p>
          <div className="mt-4 space-y-2 text-sm">
            <a href="mailto:privacy@call-ia.com" className="flex items-center text-indigo-300 hover:text-indigo-200 transition-colors">
              <Mail className="h-4 w-4 mr-2.5" />
              privacy@call-ia.com
            </a>
            <Link to="/contact-sales" className="flex items-center text-indigo-300 hover:text-indigo-200 transition-colors">
              <PhoneCall className="h-4 w-4 mr-2.5" />
              {en ? 'Contact sales' : 'Contacter les ventes'}
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Legal;
