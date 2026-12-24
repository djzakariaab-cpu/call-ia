import React, { useState } from 'react';
import { useLocation, Link } from 'react-router-dom';
import { Phone, Mail, Building, Send, ArrowLeft, CheckCircle2, Sparkles, Check } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import CursorGlow from '../components/fx/CursorGlow';
import { api } from '../lib/api';

const ContactSales = () => {
  const location = useLocation();
  const { t, language } = useLanguage();
  const en = language === 'en';
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    company: '',
    phone: '',
    message: '',
  });

  const plan = location.state?.plan || {
    name: t('enterprise'),
    features: [],
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError('');
    try {
      await api.contactSales({ ...formData, plan: plan.name });
      setSubmitted(true);
    } catch (err: any) {
      setError(err.message || (en ? 'Failed to send — try again.' : 'Échec de l’envoi — réessayez.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const inputClass = 'input-glass';

  if (submitted) {
    return (
      <div className="min-h-screen aurora-bg text-slate-200 flex flex-col justify-center py-12 sm:px-6 lg:px-8">
        <div className="aurora-grid" aria-hidden="true" />
        <CursorGlow />
        <div className="relative z-10 sm:mx-auto sm:w-full sm:max-w-md text-center animate-fade-up">
          <div className="mx-auto h-16 w-16 rounded-full bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center">
            <CheckCircle2 className="h-8 w-8 text-emerald-400" />
          </div>
          <h2 className="mt-6 text-3xl font-extrabold text-white">{t('thankYou')}</h2>
          <p className="mt-3 text-slate-400">
            {en
              ? 'Your request reached our team — we’ll get back to you within one business day with a custom proposal.'
              : 'Votre demande est bien arrivée — notre équipe revient vers vous sous un jour ouvrable avec une proposition sur mesure.'}
          </p>
          <div className="mt-8">
            <Link
              to="/"
              className="inline-flex items-center px-6 py-3 text-sm font-semibold rounded-xl text-white bg-gradient-to-r from-indigo-500 to-violet-500 shadow-lg shadow-indigo-500/30 hover:from-indigo-400 hover:to-violet-400"
            >
              {t('returnToHomepage')}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen aurora-bg text-slate-200 py-12 sm:px-6 lg:px-8">
      <div className="aurora-grid" aria-hidden="true" />
      <CursorGlow />

      <div className="relative z-10 max-w-5xl mx-auto px-4">
        <div className="text-center animate-fade-up">
          <div className="mx-auto h-12 w-12 rounded-xl bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 flex items-center justify-center shadow-lg shadow-indigo-500/40">
            <Phone className="h-6 w-6 text-white" />
          </div>
          <h2 className="mt-6 text-3xl sm:text-4xl font-extrabold text-white">
            {t('contactSalesTitle')}
          </h2>
          <p className="mt-2 text-slate-400">{t('contactSalesDesc')}</p>
        </div>

        <div className="mt-10 grid grid-cols-1 lg:grid-cols-5 gap-8 items-start">
          {/* Plan recap */}
          <div className="lg:col-span-2 glass-card p-6 animate-fade-up" style={{ animationDelay: '100ms' }}>
            <div className="inline-flex items-center rounded-full border border-fuchsia-400/30 bg-fuchsia-500/10 px-3 py-1 text-sm text-fuchsia-300 mb-4">
              <Sparkles className="h-4 w-4 mr-2" />
              {plan.name}
            </div>
            <p className="text-sm text-slate-400 mb-4">
              {en
                ? 'Tell us about your volume and goals — we build a plan around them: custom minute pricing (from $0.20/min), dedicated agents and onboarding.'
                : 'Parlez-nous de votre volume et de vos objectifs — nous construisons un forfait autour : tarif minutes sur mesure (dès 0,20 $/min), agents dédiés et accompagnement.'}
            </p>
            {plan.features?.length > 0 && (
              <ul className="space-y-2.5">
                {plan.features.map((f: string) => (
                  <li key={f} className="flex items-start text-sm text-slate-300">
                    <Check className="h-4 w-4 mr-2 mt-0.5 text-emerald-400 flex-shrink-0" />
                    {f}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Form */}
          <div className="lg:col-span-3 glass-card p-6 sm:p-8 animate-fade-up" style={{ animationDelay: '180ms' }}>
            {error && (
              <div className="mb-4 rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-sm text-rose-300">
                {error}
              </div>
            )}
            <form onSubmit={handleSubmit} className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div>
                  <label htmlFor="name" className="block text-sm font-medium text-slate-300 mb-1.5">
                    {t('fullName')}
                  </label>
                  <input
                    type="text"
                    id="name"
                    required
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="email" className="block text-sm font-medium text-slate-300 mb-1.5">
                    {t('workEmail')}
                  </label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                    <input
                      type="email"
                      id="email"
                      required
                      value={formData.email}
                      onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                      className={`${inputClass} pl-9`}
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="company" className="block text-sm font-medium text-slate-300 mb-1.5">
                    {t('companyName')}
                  </label>
                  <div className="relative">
                    <Building className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                    <input
                      type="text"
                      id="company"
                      required
                      value={formData.company}
                      onChange={(e) => setFormData({ ...formData, company: e.target.value })}
                      className={`${inputClass} pl-9`}
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="phone" className="block text-sm font-medium text-slate-300 mb-1.5">
                    {t('phoneNumber')}
                  </label>
                  <div className="relative">
                    <Phone className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                    <input
                      type="tel"
                      id="phone"
                      required
                      value={formData.phone}
                      onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                      className={`${inputClass} pl-9`}
                    />
                  </div>
                </div>
              </div>

              <div>
                <label htmlFor="message" className="block text-sm font-medium text-slate-300 mb-1.5">
                  {t('howCanWeHelp')}
                </label>
                <textarea
                  id="message"
                  rows={4}
                  required
                  placeholder={
                    en
                      ? 'Monthly call volume, use case, timeline…'
                      : 'Volume d’appels mensuel, cas d’usage, échéancier…'
                  }
                  value={formData.message}
                  onChange={(e) => setFormData({ ...formData, message: e.target.value })}
                  className={inputClass}
                />
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full flex justify-center items-center py-3 px-4 text-sm font-semibold rounded-xl text-white bg-gradient-to-r from-indigo-500 via-violet-500 to-fuchsia-500 shadow-lg shadow-indigo-500/40 hover:shadow-indigo-500/60 hover:scale-[1.01] transition-all disabled:opacity-40"
              >
                <Send className="h-5 w-5 mr-2" />
                {isSubmitting ? t('sending') : t('sendMessage')}
              </button>
            </form>

            <div className="mt-6">
              <Link
                to="/pricing"
                className="flex items-center justify-center text-sm text-indigo-300 hover:text-indigo-200"
              >
                <ArrowLeft className="h-4 w-4 mr-2" />
                {en ? 'Back to pricing' : 'Retour aux tarifs'}
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ContactSales;
