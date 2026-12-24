import React, { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { Phone, ShieldCheck, AlertCircle, Loader2 } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { useUser } from '../contexts/UserContext';
import { api, setToken } from '../lib/api';

interface Preview {
  email: string;
  org_role: string;
  org_name: string | null;
  valid: boolean;
  expired: boolean;
  status: string;
}

const AcceptInvite = () => {
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const { language } = useLanguage();
  const { refreshUser } = useUser();
  const en = language === 'en';

  const [preview, setPreview] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    api
      .previewInvite(token)
      .then((res) => setPreview(res.invite))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [token]);

  const accept = async () => {
    if (!token) return;
    if (password.length < 8)
      return setError(en ? 'Password must be at least 8 characters.' : 'Le mot de passe doit comporter au moins 8 caractères.');
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.acceptInvite(token, name.trim(), password);
      setToken(res.token);
      await refreshUser();
      navigate('/dashboard');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const roleLabel = (r?: string) =>
    r === 'org_admin' ? (en ? 'admin' : 'admin') : en ? 'member' : 'membre';

  return (
    <div className="min-h-screen aurora-bg text-slate-200 flex items-center justify-center p-4">
      <div className="aurora-grid" aria-hidden="true" />
      <div className="glass-card w-full max-w-md p-8 relative z-10">
        <Link to="/" className="flex items-center justify-center mb-6">
          <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 flex items-center justify-center shadow-lg shadow-indigo-500/40">
            <Phone className="h-5 w-5 text-white" />
          </div>
          <span className="ml-2.5 text-2xl font-bold text-white">
            Call<span className="text-gradient">-IA</span>
          </span>
        </Link>

        {loading ? (
          <div className="flex justify-center py-10">
            <Loader2 className="h-7 w-7 animate-spin text-indigo-400" />
          </div>
        ) : !preview || !preview.valid ? (
          <div className="text-center py-6">
            <AlertCircle className="h-10 w-10 mx-auto text-rose-400 mb-3" />
            <h1 className="text-lg font-semibold text-white">
              {preview?.expired
                ? en
                  ? 'This invitation has expired'
                  : 'Cette invitation a expiré'
                : en
                ? 'Invitation not valid'
                : 'Invitation non valide'}
            </h1>
            <p className="mt-2 text-sm text-slate-400">
              {error ||
                (en
                  ? 'Ask your workspace admin to send a new invite.'
                  : 'Demandez à l’admin de votre espace de renvoyer une invitation.')}
            </p>
            <Link to="/login" className="mt-5 inline-block text-sm text-indigo-300 hover:text-indigo-200">
              {en ? 'Go to sign in' : 'Aller à la connexion'}
            </Link>
          </div>
        ) : (
          <>
            <div className="text-center mb-6">
              <div className="inline-flex items-center rounded-full border border-indigo-400/30 bg-indigo-500/10 px-3 py-1 text-xs text-indigo-300 mb-3">
                <ShieldCheck className="h-3.5 w-3.5 mr-1.5" />
                {en ? 'Invitation' : 'Invitation'}
              </div>
              <h1 className="text-xl font-bold text-white">
                {en ? 'Join ' : 'Rejoindre '}
                <span className="text-gradient">{preview.org_name || 'the workspace'}</span>
              </h1>
              <p className="mt-2 text-sm text-slate-400">
                {en ? 'You were invited as ' : 'Vous êtes invité comme '}
                <span className="text-slate-200 font-medium">{roleLabel(preview.org_role)}</span>
                {' · '}
                {preview.email}
              </p>
            </div>

            {error && (
              <div className="mb-4 flex items-center rounded-xl bg-rose-500/10 text-rose-300 border border-rose-400/30 p-3 text-sm">
                <AlertCircle className="h-5 w-5 mr-2 flex-shrink-0" />
                {error}
              </div>
            )}

            <div className="space-y-3">
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1.5">
                  {en ? 'Your name' : 'Votre nom'}
                </label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={en ? 'Jane Doe' : 'Marie Tremblay'}
                  className="input-glass"
                  autoFocus
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1.5">
                  {en ? 'Create a password' : 'Créez un mot de passe'}
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && accept()}
                  placeholder="••••••••"
                  className="input-glass"
                />
              </div>
              <button
                onClick={accept}
                disabled={submitting || !password}
                className="btn-primary w-full py-2.5 text-sm"
              >
                {submitting
                  ? en
                    ? 'Joining…'
                    : 'Adhésion…'
                  : en
                  ? 'Join workspace'
                  : 'Rejoindre l’espace'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default AcceptInvite;
