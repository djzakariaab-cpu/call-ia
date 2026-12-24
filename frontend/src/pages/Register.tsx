import React, { useState, useRef, useEffect } from 'react';
import { api } from '../lib/api';

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      reset: (id?: string) => void;
    };
  }
}
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { Phone, Upload, User, Lock, Mail, Smartphone, AlertCircle, Eye, EyeOff } from 'lucide-react';
import { useUser } from '../contexts/UserContext';
import { useLanguage } from '../contexts/LanguageContext';

const Register = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { register } = useUser();
  const { t } = useLanguage();
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Direct sign-ups (no plan chosen on the pricing page) start on the Free
  // Trial; the Pricing/Checkout flows pass an explicit plan via router state.
  // The value may arrive in either language (Pricing passes the translated
  // name); the backend's normalize_plan accepts both, so we keep it raw for
  // register() and only localize the *displayed* label below.
  const selectedPlan = location.state?.selectedPlan || 'Free Trial';

  // Map any plan label (en/fr) onto its translation key for display. Mirrors
  // the backend's _PLAN_ALIASES so the shown plan matches the page language.
  const PLAN_KEY: Record<string, string> = {
    'free trial': 'freeTrial', 'essai gratuit': 'freeTrial',
    'starter': 'starter', 'débutant': 'starter', 'debutant': 'starter',
    'professional': 'professional', 'professionnel': 'professional',
    'enterprise': 'enterprise', 'entreprise': 'enterprise',
  };
  const planKey = PLAN_KEY[selectedPlan.trim().toLowerCase()];

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    phone: '',
    password: '',
    confirmPassword: '',
    photoUrl: '',
  });

  const [previewUrl, setPreviewUrl] = useState('');
  const [error, setError] = useState('');
  // Cloudflare Turnstile (anti-bot). Rendered only when the backend has a key.
  const [captchaKey, setCaptchaKey] = useState('');
  const [captchaToken, setCaptchaToken] = useState('');
  const captchaRef = useRef<HTMLDivElement>(null);
  const captchaWidget = useRef<string | null>(null);

  useEffect(() => {
    api.signupConfig().then((c) => setCaptchaKey(c.turnstile_site_key || '')).catch(() => {});
  }, []);

  useEffect(() => {
    if (!captchaKey || !captchaRef.current) return;
    const render = () => {
      if (!window.turnstile || !captchaRef.current || captchaWidget.current) return;
      captchaWidget.current = window.turnstile.render(captchaRef.current, {
        sitekey: captchaKey,
        theme: 'dark',
        callback: (tok: string) => setCaptchaToken(tok),
        'expired-callback': () => setCaptchaToken(''),
        'error-callback': () => setCaptchaToken(''),
      });
    };
    if (window.turnstile) return render();
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = render;
    document.head.appendChild(s);
  }, [captchaKey]);
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const url = URL.createObjectURL(file);
      setPreviewUrl(url);
      setFormData({ ...formData, photoUrl: url });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (formData.password !== formData.confirmPassword) {
      setError(t('registerPasswordsNoMatch'));
      return;
    }

    setIsLoading(true);
    setError('');

    try {
      await register(
        formData.email,
        formData.password,
        formData.name,
        selectedPlan,
        formData.phone,
        captchaToken || undefined,
      );
      // New accounts must confirm email + phone; the verify page sends already-
      // verified users (e.g. the first/owner account) straight to the dashboard.
      navigate('/verify-account');
    } catch (err: any) {
      console.error('Registration error:', err);
      setError(err.message || t('registerFailed'));
      // A Turnstile token is single-use: get a fresh one for the retry.
      if (captchaWidget.current && window.turnstile) {
        window.turnstile.reset(captchaWidget.current);
        setCaptchaToken('');
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen aurora-bg text-slate-200 flex flex-col justify-center py-12 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <div className="flex justify-center">
          <Phone className="h-12 w-12 text-indigo-300" />
        </div>
        <h2 className="mt-6 text-center text-3xl font-extrabold text-white">
          {t('registerTitle')}
        </h2>
        <p className="mt-2 text-center text-sm text-slate-400">
          {t('registerSelectedPlan')} <span className="font-semibold text-indigo-300">{planKey ? t(planKey) : selectedPlan}</span>
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="glass-card py-8 px-4 sm:px-10">
          <form className="space-y-6" onSubmit={handleSubmit}>
            {error && (
              <div className="bg-red-50 border border-red-400 text-red-700 px-4 py-3 rounded relative flex items-center">
                <AlertCircle className="h-5 w-5 mr-2" />
                {error}
              </div>
            )}

            <div className="flex justify-center">
              <div className="relative">
                <div 
                  className="h-24 w-24 rounded-full bg-white/10 flex items-center justify-center cursor-pointer overflow-hidden"
                  onClick={() => fileInputRef.current?.click()}
                >
                  {previewUrl ? (
                    <img src={previewUrl} alt="Profile preview" className="h-full w-full object-cover" />
                  ) : (
                    <Upload className="h-8 w-8 text-slate-500" />
                  )}
                </div>
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handlePhotoChange}
                  accept="image/*"
                  className="hidden"
                />
                <div className="mt-2 text-center">
                  <span className="text-sm text-slate-400">{t('registerUploadPhoto')}</span>
                </div>
              </div>
            </div>

            <div>
              <label htmlFor="name" className="block text-sm font-medium text-slate-300">
                {t('registerFullName')}
              </label>
              <div className="mt-1 relative rounded-md shadow-sm">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <User className="h-5 w-5 text-slate-500" />
                </div>
                <input
                  id="name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  required
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="pl-10 block w-full px-3 py-2 input-glass sm:text-sm"
                />
              </div>
            </div>

            <div>
              <label htmlFor="email" className="block text-sm font-medium text-slate-300">
                {t('registerEmailLabel')}
              </label>
              <div className="mt-1 relative rounded-md shadow-sm">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Mail className="h-5 w-5 text-slate-500" />
                </div>
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  required
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  className="pl-10 block w-full px-3 py-2 input-glass sm:text-sm"
                />
              </div>
            </div>

            <div>
              <label htmlFor="phone" className="block text-sm font-medium text-slate-300">
                {t('registerPhoneLabel')}
              </label>
              <div className="mt-1 relative rounded-md shadow-sm">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Smartphone className="h-5 w-5 text-slate-500" />
                </div>
                <input
                  id="phone"
                  name="phone"
                  type="tel"
                  autoComplete="tel"
                  required
                  placeholder="+1 202 555 0123"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  className="pl-10 block w-full px-3 py-2 input-glass sm:text-sm"
                />
              </div>
              <p className="mt-1 text-xs text-slate-500">
                {t('registerPhoneHint')}
              </p>
            </div>

            <div>
              <label htmlFor="password" className="block text-sm font-medium text-slate-300">
                {t('registerPasswordLabel')}
              </label>
              <div className="mt-1 relative rounded-md shadow-sm">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Lock className="h-5 w-5 text-slate-500" />
                </div>
                <input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  minLength={8}
                  autoComplete="new-password"
                  required
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  className="pl-10 pr-10 block w-full px-3 py-2 input-glass sm:text-sm"
                />
                <div className="absolute inset-y-0 right-0 pr-3 flex items-center">
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword(!showPassword)}
                    className="text-slate-500 hover:text-slate-300 focus:outline-none"
                  >
                    {showPassword ? (
                      <EyeOff className="h-5 w-5" />
                    ) : (
                      <Eye className="h-5 w-5" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            <div>
              <label htmlFor="confirmPassword" className="block text-sm font-medium text-slate-300">
                {t('registerConfirmPassword')}
              </label>
              <div className="mt-1 relative rounded-md shadow-sm">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Lock className="h-5 w-5 text-slate-500" />
                </div>
                <input
                  id="confirmPassword"
                  name="confirmPassword"
                  type={showConfirmPassword ? "text" : "password"}
                  autoComplete="new-password"
                  required
                  value={formData.confirmPassword}
                  onChange={(e) => setFormData({ ...formData, confirmPassword: e.target.value })}
                  className="pl-10 pr-10 block w-full px-3 py-2 input-glass sm:text-sm"
                />
                <div className="absolute inset-y-0 right-0 pr-3 flex items-center">
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    className="text-slate-500 hover:text-slate-300 focus:outline-none"
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="h-5 w-5" />
                    ) : (
                      <Eye className="h-5 w-5" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            {captchaKey && <div ref={captchaRef} className="flex justify-center" />}

            <div>
              <button
                type="submit"
                disabled={isLoading || (!!captchaKey && !captchaToken)}
                className={`w-full flex justify-center py-2 px-4 border border-transparent rounded-xl text-sm font-medium text-white ${
                  isLoading
                    ? 'bg-white/10 cursor-not-allowed'
                    : 'bg-gradient-to-r from-indigo-500 to-violet-500 shadow-lg shadow-indigo-500/40 hover:from-indigo-400 hover:to-violet-400 focus:outline-none'
                }`}
              >
                {isLoading ? t('registerCreatingAccount') : t('registerCreateAccount')}
              </button>
            </div>
          </form>

          <div className="mt-6">
            <div className="relative">
              <div className="relative flex justify-center text-sm">
                <span className="px-2 bg-[#10162e] text-slate-400 rounded">
                  {t('registerHaveAccount')}{' '}
                  <Link
                    to="/login"
                    className="font-medium text-indigo-300 hover:text-indigo-200"
                  >
                    {t('registerSignIn')}
                  </Link>
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Register;