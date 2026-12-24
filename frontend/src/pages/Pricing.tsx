import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Check, ArrowRight, Star, Shield, Clock, Zap, Languages, Mail, Phone } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import ParticleField from '../components/fx/ParticleField';
import CursorGlow from '../components/fx/CursorGlow';
import TiltCard from '../components/fx/TiltCard';
import MagneticButton from '../components/fx/MagneticButton';

const Pricing = () => {
  const navigate = useNavigate();
  const { language, setLanguage, t } = useLanguage();
  const [billingPeriod, setBillingPeriod] = useState<'monthly' | 'annual'>('monthly');
  const en = language === 'en';

  // Plans are anchored to AI-call minutes. True marginal cost per connected
  // minute is ~$0.11–0.12 — ElevenLabs Agents $0.08/min + LLM passthrough
  // ~$0.02/min + Twilio telephony ~$0.014/min — plus a small fixed overhead
  // (number rental, hosting, email) amortized into the monthly base. Tiers are
  // tuned to a 50–70% gross margin on a $0.12/min cost:
  //   Starter   $0.33/min effective → 64% · overage $0.40/min → 70%
  //   Pro       $0.29/min effective → 59% · overage $0.35/min → 66%
  //   Enterprise from $0.25/min     → 52% (volume floor)
  // Annual = 20% off monthly (matches the "Save 20%" badge).
  const plans = [
    {
      name: t('freeTrial'),
      price: {
        monthly: '$0',
        annual: '$0',
      },
      perMinute: en ? 'Free' : 'Gratuit',
      minutes: en ? '5 min of AI calls' : '5 min d’appels IA',
      overage: null,
      description: t('freeTrialDesc'),
      features: [
        t('freeTrialFeature1'),
        t('freeTrialFeature2'),
        t('freeTrialFeature3'),
        t('freeTrialFeature4'),
        t('freeTrialFeature5'),
      ],
      popular: false,
      icon: Clock,
      iconGradient: 'from-emerald-500 to-teal-400',
      iconGlow: 'shadow-emerald-500/40',
      buttonClass:
        'bg-gradient-to-r from-emerald-500 to-teal-500 shadow-lg shadow-emerald-500/30 hover:shadow-emerald-500/50',
      trial: true,
    },
    {
      name: t('starter'),
      price: {
        monthly: '$499',
        annual: '$4,790',
      },
      perMinute: '$0.33',
      minutes: en ? '1,500 min of AI calls included / month' : '1 500 min d’appels IA inclus / mois',
      overage: en ? 'then $0.40/min' : 'puis 0,40 $/min',
      description: t('starterDesc'),
      features: [
        t('starterFeature1'),
        t('starterFeature2'),
        t('starterFeature3'),
        t('starterFeature4'),
        t('starterFeature5'),
        t('starterFeature6'),
      ],
      popular: false,
      icon: Star,
      iconGradient: 'from-sky-500 to-cyan-400',
      iconGlow: 'shadow-sky-500/40',
      buttonClass:
        'bg-gradient-to-r from-sky-500 to-cyan-500 shadow-lg shadow-sky-500/30 hover:shadow-sky-500/50',
    },
    {
      name: t('professional'),
      price: {
        monthly: '$999',
        annual: '$9,590',
      },
      perMinute: '$0.29',
      minutes: en ? '3,500 min of AI calls included / month' : '3 500 min d’appels IA inclus / mois',
      overage: en ? 'then $0.35/min' : 'puis 0,35 $/min',
      description: t('professionalDesc'),
      features: [
        t('professionalFeature1'),
        t('professionalFeature2'),
        t('professionalFeature3'),
        t('professionalFeature4'),
        t('professionalFeature5'),
        t('professionalFeature6'),
        t('professionalFeature7'),
      ],
      popular: true,
      icon: Zap,
      iconGradient: 'from-indigo-500 to-violet-500',
      iconGlow: 'shadow-indigo-500/40',
      buttonClass:
        'bg-gradient-to-r from-indigo-500 via-violet-500 to-fuchsia-500 shadow-lg shadow-indigo-500/40 hover:shadow-indigo-500/60',
    },
    {
      name: t('enterprise'),
      price: {
        monthly: t('custom'),
        annual: t('custom'),
      },
      perMinute: en ? 'from $0.25' : 'dès 0,25 $',
      minutes: en ? 'Custom call volume' : 'Volume d’appels sur mesure',
      overage: en ? 'volume rates from $0.25/min' : 'tarifs volume dès 0,25 $/min',
      description: t('enterpriseDesc'),
      features: [
        t('enterpriseFeature1'),
        t('enterpriseFeature2'),
        t('enterpriseFeature3'),
        t('enterpriseFeature4'),
        t('enterpriseFeature5'),
        t('enterpriseFeature6'),
        t('enterpriseFeature7'),
        t('enterpriseFeature8'),
      ],
      popular: false,
      icon: Shield,
      iconGradient: 'from-fuchsia-500 to-pink-500',
      iconGlow: 'shadow-fuchsia-500/40',
      buttonClass:
        'bg-gradient-to-r from-fuchsia-500 to-pink-500 shadow-lg shadow-fuchsia-500/30 hover:shadow-fuchsia-500/50',
      enterprise: true,
    },
  ];

  const handleSelectPlan = (plan: any) => {
    if (plan.trial) {
      // For free trial, go directly to registration
      navigate('/register', {
        state: {
          selectedPlan: plan.name,
        },
      });
    } else if (plan.enterprise) {
      // For enterprise plan, navigate to contact sales page
      navigate('/contact-sales', {
        state: {
          plan: {
            name: plan.name,
            features: plan.features,
          },
        },
      });
    } else {
      // For other paid plans, go to checkout
      navigate('/checkout', {
        state: {
          plan: {
            name: plan.name,
            price: plan.price[billingPeriod],
            billingPeriod,
          },
        },
      });
    }
  };

  return (
    <div className="min-h-screen aurora-bg text-slate-200 overflow-x-hidden">
      <div className="aurora-grid" aria-hidden="true" />
      <CursorGlow />
      {/* Fixed so the constellation follows the cursor on every section. */}
      <div className="fixed inset-0 z-0 pointer-events-none" aria-hidden="true">
        <ParticleField density={0.7} />
      </div>

      {/* Header */}
      <div className="relative overflow-hidden pt-10 pb-16">
        <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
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
              onClick={() => setLanguage(language === 'en' ? 'fr' : 'en')}
              className="inline-flex items-center px-4 py-2 rounded-xl border border-white/15 text-sm font-medium text-slate-200 hover:bg-white/10 transition-colors"
            >
              <Languages className="h-5 w-5 mr-2 text-slate-400" />
              {language === 'en' ? 'Français' : 'English'}
            </button>
          </div>

          <div className="text-center animate-fade-up">
            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-white">
              <span className="text-gradient">{t('pricingTitle')}</span>
            </h1>
            <p className="mt-4 text-xl text-slate-400 max-w-3xl mx-auto">{t('pricingDesc')}</p>

            {/* Billing Toggle */}
            <div className="mt-12 flex justify-center items-center space-x-3">
              <span
                className={`text-sm transition-colors ${
                  billingPeriod === 'monthly' ? 'text-white font-medium' : 'text-slate-500'
                }`}
              >
                {t('monthlyBilling')}
              </span>
              <button
                onClick={() => setBillingPeriod(billingPeriod === 'monthly' ? 'annual' : 'monthly')}
                className={`relative inline-flex h-7 w-12 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                  billingPeriod === 'annual'
                    ? 'bg-gradient-to-r from-indigo-500 to-violet-500 shadow-lg shadow-indigo-500/40'
                    : 'bg-white/15'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                    billingPeriod === 'annual' ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
              <span
                className={`text-sm transition-colors ${
                  billingPeriod === 'annual' ? 'text-white font-medium' : 'text-slate-500'
                }`}
              >
                {t('annualBilling')}
                <span className="ml-1.5 inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-400/20">
                  {t('save20')}
                </span>
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Pricing Cards */}
      <div className="relative z-10 max-w-7xl mx-auto px-4 pb-24 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-4 lg:items-stretch">
          {plans.map((plan, i) => {
            const PlanIcon = plan.icon;
            return (
              <TiltCard
                key={plan.name}
                maxTilt={7}
                className={`rounded-2xl animate-fade-up ${
                  plan.popular ? 'glow-border lg:-mt-3 lg:mb-3' : ''
                }`}
                style={{ animationDelay: `${i * 90}ms` }}
              >
                <div
                  className={`relative rounded-2xl h-full flex flex-col p-6 ${
                    plan.popular
                      ? 'bg-[#0b1024]/95'
                      : 'border border-white/10 bg-white/[0.04] backdrop-blur-xl'
                  }`}
                >
                  {plan.popular && (
                    <div className="absolute top-0 right-6 -translate-y-1/2" style={{ transform: 'translateZ(30px) translateY(-50%)' }}>
                      <span className="inline-flex items-center px-3 py-1 rounded-full text-sm font-semibold bg-gradient-to-r from-indigo-500 to-fuchsia-500 text-white shadow-lg shadow-indigo-500/40">
                        {t('mostPopular')}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center space-x-3" style={{ transform: 'translateZ(25px)' }}>
                    <div
                      className={`p-2.5 rounded-xl bg-gradient-to-br ${plan.iconGradient} shadow-lg ${plan.iconGlow}`}
                    >
                      <PlanIcon className="h-6 w-6 text-white" />
                    </div>
                    <h3 className="text-xl font-semibold text-white">{plan.name}</h3>
                  </div>
                  <p className="mt-4 text-sm text-slate-400">{plan.description}</p>
                  <div className="mt-6" style={{ transform: 'translateZ(20px)' }}>
                    <p className="text-4xl font-bold text-white">
                      {plan.perMinute}
                      {plan.perMinute.includes('$') && (
                        <span className="text-lg font-normal text-slate-500">/min</span>
                      )}
                    </p>
                    <p className="mt-2 inline-flex items-center rounded-full bg-indigo-500/15 border border-indigo-400/20 px-3 py-1 text-xs font-medium text-indigo-300">
                      {plan.minutes}
                    </p>
                    {plan.overage && (
                      <p className="mt-1.5 text-xs text-slate-500">{plan.overage}</p>
                    )}
                    {!plan.trial && !plan.enterprise && (
                      <p className="mt-1.5 text-xs text-slate-500">
                        {billingPeriod === 'monthly'
                          ? en
                            ? 'billed monthly'
                            : 'facturé mensuellement'
                          : en
                          ? 'billed annually · save 20%'
                          : 'facturé annuellement · économisez 20 %'}
                      </p>
                    )}
                    {plan.trial && <p className="mt-1.5 text-sm text-slate-500">{t('noCreditCard')}</p>}
                  </div>
                  <ul className="mt-6 space-y-3.5 flex-grow">
                    {plan.features.map((feature) => (
                      <li key={feature} className="flex items-start">
                        <Check className="h-5 w-5 text-emerald-400 flex-shrink-0" />
                        <span className="ml-3 text-sm text-slate-400">{feature}</span>
                      </li>
                    ))}
                  </ul>
                  <MagneticButton
                    onClick={() => handleSelectPlan(plan)}
                    className={`mt-8 w-full inline-flex items-center justify-center px-4 py-3 text-sm font-semibold rounded-xl text-white transition-all hover:scale-[1.02] ${plan.buttonClass}`}
                  >
                    {plan.enterprise ? (
                      <>
                        <Mail className="h-4 w-4 mr-2" />
                        {t('contactSales')}
                      </>
                    ) : (
                      <>
                        {plan.trial ? t('startFreeTrial') : t('getStartedButton')}
                        <ArrowRight className="ml-2 h-4 w-4" />
                      </>
                    )}
                  </MagneticButton>
                </div>
              </TiltCard>
            );
          })}
        </div>

        {/* Minute accounting footnote */}
        <p className="mt-10 text-center text-sm text-slate-500 max-w-2xl mx-auto">
          {en
            ? 'A minute is counted only while a call is connected — voicemail-free, second-precise. Unused minutes don’t roll over; overage is billed at the end of the month.'
            : 'Une minute n’est comptée que lorsque l’appel est connecté — à la seconde près. Les minutes inutilisées ne sont pas reportées ; les dépassements sont facturés en fin de mois.'}
        </p>
      </div>
    </div>
  );
};

export default Pricing;
