import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Save,
  User,
  Lock,
  CreditCard,
  Languages,
  Camera,
  Crown,
  ArrowRight,
  CheckCircle,
  AlertCircle,
} from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { useUser } from '../contexts/UserContext';
import { api } from '../lib/api';

interface Usage {
  plan: string;
  included_minutes: number | null;
  unlimited: boolean;
  used_minutes: number;
  remaining_minutes: number | null;
  overage_minutes: number;
  overage_cost: number;
  percent_used: number | null;
  trial?: { days_left: number | null; expired: boolean };
}

const Settings = () => {
  const { language, setLanguage } = useLanguage();
  const { user, setUser } = useUser();
  const navigate = useNavigate();
  const en = language === 'en';

  const flashTimer = useRef<ReturnType<typeof setTimeout>>();
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const flash = (type: 'ok' | 'error', text: string) => {
    clearTimeout(flashTimer.current);
    setFeedback({ type, text });
    flashTimer.current = setTimeout(() => setFeedback(null), 5000);
  };

  // --- Profile -------------------------------------------------------------
  const [name, setName] = useState(user?.name || '');
  const [avatar, setAvatar] = useState<string | undefined>(user?.avatar);
  const [savingProfile, setSavingProfile] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setName(user?.name || '');
    setAvatar(user?.avatar);
  }, [user]);

  const onAvatarPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 300_000) {
      flash('error', en ? 'Image too large (max 300KB).' : 'Image trop lourde (max 300 Ko).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setAvatar(reader.result as string);
    reader.readAsDataURL(file);
  };

  const profileDirty = name !== (user?.name || '') || avatar !== user?.avatar;

  const saveProfile = async () => {
    if (name.trim().length < 2) {
      flash('error', en ? 'Name must be at least 2 characters.' : 'Le nom doit faire au moins 2 caractères.');
      return;
    }
    setSavingProfile(true);
    try {
      const payload: { name?: string; avatar?: string } = { name: name.trim() };
      if (avatar !== user?.avatar) payload.avatar = avatar || '';
      const res = await api.updateMe(payload);
      if (user) {
        setUser({ ...user, name: res.user.name, avatar: res.user.avatar });
      }
      flash('ok', en ? 'Profile updated.' : 'Profil mis à jour.');
    } catch (err: any) {
      flash('error', err.message);
    } finally {
      setSavingProfile(false);
    }
  };

  // --- Password ---------------------------------------------------------------
  const [currentPwd, setCurrentPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [savingPwd, setSavingPwd] = useState(false);

  const changePassword = async () => {
    if (newPwd.length < 8) {
      flash('error', en ? 'New password must be at least 8 characters.' : 'Le nouveau mot de passe doit faire au moins 8 caractères.');
      return;
    }
    if (newPwd !== confirmPwd) {
      flash('error', en ? "Passwords don't match." : 'Les mots de passe ne correspondent pas.');
      return;
    }
    setSavingPwd(true);
    try {
      await api.changePassword(currentPwd, newPwd);
      setCurrentPwd('');
      setNewPwd('');
      setConfirmPwd('');
      flash('ok', en ? 'Password changed.' : 'Mot de passe modifié.');
    } catch (err: any) {
      flash('error', err.message);
    } finally {
      setSavingPwd(false);
    }
  };

  // --- Plan & usage --------------------------------------------------------------
  const [usage, setUsage] = useState<Usage | null>(null);
  useEffect(() => {
    api
      .getUsage()
      .then((res) => setUsage(res.usage))
      .catch(() => {});
  }, []);

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-white">{en ? 'Settings' : 'Paramètres'}</h1>
        <p className="mt-1 text-sm text-slate-400">
          {en ? 'Your account, security and plan.' : 'Votre compte, votre sécurité et votre forfait.'}
        </p>
      </div>

      {feedback && (
        <div
          className={`mb-6 flex items-center rounded-xl p-3 text-sm border ${
            feedback.type === 'ok'
              ? 'bg-emerald-500/10 text-emerald-300 border-emerald-400/30'
              : 'bg-rose-500/10 text-rose-300 border-rose-400/30'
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Profile */}
        <div className="glass-card p-6">
          <div className="flex items-center mb-5">
            <User className="h-5 w-5 text-indigo-300 mr-2" />
            <h2 className="text-lg font-semibold text-white">{en ? 'Profile' : 'Profil'}</h2>
          </div>

          <div className="flex items-center gap-4 mb-6">
            <button
              onClick={() => fileRef.current?.click()}
              className="group relative h-16 w-16 rounded-full overflow-hidden ring-2 ring-indigo-400/30 flex-shrink-0"
              title={en ? 'Change photo' : 'Changer la photo'}
            >
              {avatar ? (
                <img src={avatar} alt="" className="h-full w-full object-cover" />
              ) : (
                <div className="h-full w-full flex items-center justify-center bg-gradient-to-br from-indigo-500/40 to-fuchsia-500/40 text-xl font-semibold text-white">
                  {(name || user?.email || 'U').charAt(0).toUpperCase()}
                </div>
              )}
              <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                <Camera className="h-5 w-5 text-white" />
              </div>
            </button>
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onAvatarPick} />
            <div className="min-w-0">
              <p className="text-sm text-slate-400">
                {en ? 'Click the photo to change it.' : 'Cliquez sur la photo pour la changer.'}
              </p>
              {avatar && (
                <button
                  onClick={() => setAvatar(undefined)}
                  className="text-xs text-rose-400 hover:text-rose-300 mt-1"
                >
                  {en ? 'Remove photo' : 'Retirer la photo'}
                </button>
              )}
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1.5">
                {en ? 'Display name' : 'Nom affiché'}
              </label>
              <input value={name} onChange={(e) => setName(e.target.value)} className="input-glass" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1.5">Email</label>
              <input value={user?.email || ''} disabled className="input-glass opacity-50 cursor-not-allowed" />
              <p className="mt-1 text-xs text-slate-500">
                {en ? 'Email is your login and can’t be changed here.' : 'L’email sert d’identifiant et ne peut pas être modifié ici.'}
              </p>
            </div>
          </div>

          <div className="mt-6 flex justify-end">
            <button
              onClick={saveProfile}
              disabled={!profileDirty || savingProfile}
              className="btn-primary px-4 py-2 text-sm"
            >
              <Save className="h-4 w-4 mr-2" />
              {savingProfile ? (en ? 'Saving…' : 'Enregistrement…') : en ? 'Save profile' : 'Enregistrer le profil'}
            </button>
          </div>
        </div>

        {/* Security */}
        <div className="glass-card p-6">
          <div className="flex items-center mb-5">
            <Lock className="h-5 w-5 text-indigo-300 mr-2" />
            <h2 className="text-lg font-semibold text-white">{en ? 'Security' : 'Sécurité'}</h2>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1.5">
                {en ? 'Current password' : 'Mot de passe actuel'}
              </label>
              <input
                type="password"
                value={currentPwd}
                onChange={(e) => setCurrentPwd(e.target.value)}
                autoComplete="current-password"
                className="input-glass"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1.5">
                {en ? 'New password' : 'Nouveau mot de passe'}
              </label>
              <input
                type="password"
                value={newPwd}
                onChange={(e) => setNewPwd(e.target.value)}
                autoComplete="new-password"
                className="input-glass"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1.5">
                {en ? 'Confirm new password' : 'Confirmer le nouveau mot de passe'}
              </label>
              <input
                type="password"
                value={confirmPwd}
                onChange={(e) => setConfirmPwd(e.target.value)}
                autoComplete="new-password"
                className="input-glass"
              />
            </div>
          </div>

          <div className="mt-6 flex justify-end">
            <button
              onClick={changePassword}
              disabled={!currentPwd || !newPwd || !confirmPwd || savingPwd}
              className="btn-primary px-4 py-2 text-sm"
            >
              <Lock className="h-4 w-4 mr-2" />
              {savingPwd ? (en ? 'Changing…' : 'Modification…') : en ? 'Change password' : 'Changer le mot de passe'}
            </button>
          </div>
        </div>

        {/* Plan & usage */}
        <div className="glass-card p-6">
          <div className="flex items-center mb-5">
            <CreditCard className="h-5 w-5 text-indigo-300 mr-2" />
            <h2 className="text-lg font-semibold text-white">{en ? 'Plan & usage' : 'Forfait et consommation'}</h2>
          </div>

          {usage ? (
            <>
              <div className="flex items-center justify-between mb-4">
                <span className="inline-flex items-center rounded-full bg-indigo-500/15 border border-indigo-400/25 px-3 py-1 text-sm font-medium text-indigo-300">
                  <Crown className="h-4 w-4 mr-1.5" />
                  {usage.plan}
                </span>
                {usage.trial && usage.trial.days_left !== null && !usage.trial.expired && (
                  <span className="text-xs text-amber-300">
                    {en
                      ? `Trial — ${usage.trial.days_left} days left`
                      : `Essai — ${usage.trial.days_left} jours restants`}
                  </span>
                )}
              </div>

              {!usage.unlimited && usage.included_minutes !== null ? (
                <>
                  <p className="text-sm text-slate-400 mb-2">
                    <span className="font-semibold text-white">{usage.used_minutes}</span> /{' '}
                    {usage.included_minutes} {en ? 'min used this month' : 'min utilisées ce mois-ci'}
                    {usage.overage_minutes > 0 && (
                      <span className="ml-2 text-amber-300">
                        +{usage.overage_minutes} min (≈ ${usage.overage_cost})
                      </span>
                    )}
                  </p>
                  <div className="w-full bg-white/[0.07] rounded-full h-2 overflow-hidden mb-5">
                    <div
                      className={`h-2 rounded-full ${
                        (usage.percent_used ?? 0) >= 100
                          ? 'bg-gradient-to-r from-rose-500 to-red-500'
                          : (usage.percent_used ?? 0) >= 80
                          ? 'bg-gradient-to-r from-amber-400 to-orange-500'
                          : 'bg-gradient-to-r from-indigo-500 to-fuchsia-500'
                      }`}
                      style={{ width: `${Math.min(100, usage.percent_used ?? 0)}%` }}
                    />
                  </div>
                </>
              ) : (
                <p className="text-sm text-slate-400 mb-5">
                  {usage.used_minutes} {en ? 'min this month — no cap on your account.' : 'min ce mois-ci — aucun plafond sur votre compte.'}
                </p>
              )}

              <button onClick={() => navigate('/pricing')} className="btn-ghost px-4 py-2 text-sm">
                {en ? 'Compare plans & upgrade' : 'Comparer les forfaits'}
                <ArrowRight className="h-4 w-4 ml-2" />
              </button>
            </>
          ) : (
            <p className="text-sm text-slate-500">{en ? 'Loading…' : 'Chargement…'}</p>
          )}
        </div>

        {/* Preferences */}
        <div className="glass-card p-6">
          <div className="flex items-center mb-5">
            <Languages className="h-5 w-5 text-indigo-300 mr-2" />
            <h2 className="text-lg font-semibold text-white">{en ? 'Preferences' : 'Préférences'}</h2>
          </div>

          <label className="block text-sm font-medium text-slate-300 mb-2">
            {en ? 'Interface language' : 'Langue de l’interface'}
          </label>
          <div className="inline-flex rounded-xl border border-white/10 bg-white/[0.05] p-1">
            {(['fr', 'en'] as const).map((lang) => (
              <button
                key={lang}
                onClick={() => setLanguage(lang)}
                className={`px-4 py-1.5 text-sm font-medium rounded-lg transition-colors ${
                  language === lang
                    ? 'bg-gradient-to-r from-indigo-500 to-violet-500 text-white shadow-lg shadow-indigo-500/30'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {lang === 'fr' ? 'Français' : 'English'}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-slate-500">
            {en ? 'Saved automatically — applies everywhere, instantly.' : 'Enregistrée automatiquement — appliquée partout, instantanément.'}
          </p>

          <div className="mt-6 pt-5 border-t border-white/[0.07] text-sm text-slate-500 space-y-1">
            <p>
              {en ? 'Signed in as' : 'Connecté en tant que'}{' '}
              <span className="text-slate-300">{user?.email}</span>
              {(user?.role === 'admin' || user?.role === 'superadmin') && (
                <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded-full text-xs bg-amber-500/15 text-amber-300 border border-amber-400/25">
                  admin
                </span>
              )}
            </p>
            <p>
              {en ? 'Voice, language and behavior of the calling agents are managed in' : 'La voix, la langue et le comportement des agents s’ajustent dans'}{' '}
              <button
                onClick={() => navigate('/dashboard/agents')}
                className="text-indigo-300 hover:text-indigo-200"
              >
                {en ? 'Agents Management' : 'Gestion des Agents'}
              </button>
              .
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Settings;
