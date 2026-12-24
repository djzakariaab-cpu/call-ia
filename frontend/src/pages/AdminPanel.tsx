import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Shield, ShieldOff, AlertCircle, CheckCircle, Crown, Mail, Phone, Building, Sparkles, Trash2, Ban, Play } from 'lucide-react';
import { useAdmin, useSuperAdmin } from '../hooks/useAdmin';
import { useUser } from '../contexts/UserContext';
import { useLanguage } from '../contexts/LanguageContext';
import { api } from '../lib/api';

interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: string;
  plan: string;
  used_minutes: number;
  included_minutes: number | null;
  created_at: number;
  last_sign_in_at: number;
  org_id: string | null;
  org_status: 'active' | 'suspended';
  inbound_enabled?: boolean;
}

interface SalesRequest {
  id: string;
  name: string;
  email: string;
  company: string;
  phone: string;
  message: string;
  plan: string;
  status: 'new' | 'contacted' | 'closed';
  created_at: number;
  user_id: string | null;
  user_plan: string | null;
}

const PLAN_OPTIONS = ['Free Trial', 'Starter', 'Professional', 'Enterprise'];

const REQUEST_STATUS_STYLES: Record<string, string> = {
  new: 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-400/30',
  contacted: 'bg-amber-500/15 text-amber-300 border-amber-400/25',
  closed: 'bg-white/10 text-slate-400 border-white/10',
};

const PLAN_STYLES: Record<string, string> = {
  'Free Trial': 'bg-emerald-500/15 text-emerald-300 border-emerald-400/25',
  Starter: 'bg-sky-500/15 text-sky-300 border-sky-400/25',
  Professional: 'bg-indigo-500/15 text-indigo-300 border-indigo-400/25',
  Enterprise: 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-400/25',
};

const AdminPanel = () => {
  const navigate = useNavigate();
  const isAdmin = useAdmin();
  const isSuperAdmin = useSuperAdmin();
  const { user: me } = useUser();
  const { language } = useLanguage();
  const en = language === 'en';
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [requests, setRequests] = useState<SalesRequest[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const flash = (type: 'ok' | 'error', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 6000);
  };

  useEffect(() => {
    if (!isAdmin) {
      navigate('/dashboard');
      return;
    }
    fetchUsers();
  }, [isAdmin, navigate]);

  const fetchUsers = async () => {
    try {
      const [usersRes, requestsRes] = await Promise.all([
        api.listUsers(),
        api.listSalesRequests().catch(() => ({ requests: [] })),
      ]);
      setUsers(usersRes.users);
      setRequests(requestsRes.requests || []);
    } catch (err: any) {
      flash('error', err.message);
    } finally {
      setIsLoading(false);
    }
  };

  const setRequestStatus = async (req: SalesRequest, status: 'new' | 'contacted' | 'closed') => {
    setBusyId(req.id);
    try {
      await api.setSalesRequestStatus(req.id, status);
      flash(
        'ok',
        en ? `Request from ${req.name} marked ${status}.` : `Demande de ${req.name} marquée « ${status} ».`
      );
      await fetchUsers();
    } catch (err: any) {
      flash('error', err.message);
    } finally {
      setBusyId(null);
    }
  };

  const grantEnterprise = async (req: SalesRequest) => {
    if (!req.user_id) return;
    setBusyId(req.id);
    try {
      await api.setUserPlan(req.user_id, 'Enterprise');
      flash(
        'ok',
        en
          ? `${req.email} is now on the Enterprise plan — custom experience unlocked.`
          : `${req.email} est maintenant sur le forfait Entreprise — expérience sur mesure activée.`
      );
      await fetchUsers();
    } catch (err: any) {
      flash('error', err.message);
    } finally {
      setBusyId(null);
    }
  };

  const changeRole = async (user: AdminUser, role: 'admin' | 'client') => {
    if (role === 'client') {
      const isSelf = user.id === me?.id;
      const msg = isSelf
        ? en
          ? 'Remove YOUR OWN admin access? You will lose this panel immediately.'
          : 'Retirer VOTRE PROPRE accès admin ? Vous perdrez ce panneau immédiatement.'
        : en
        ? `Remove admin access for ${user.email}?`
        : `Retirer l’accès admin de ${user.email} ?`;
      if (!window.confirm(msg)) return;
    }
    setBusyId(user.id);
    try {
      await api.setUserRole(user.id, role);
      flash(
        'ok',
        role === 'admin'
          ? en
            ? `${user.email} is now an admin.`
            : `${user.email} est maintenant admin.`
          : en
          ? `${user.email} is now a regular user.`
          : `${user.email} est maintenant un utilisateur régulier.`
      );
      if (user.id === me?.id && role === 'client') {
        navigate('/dashboard');
        return;
      }
      await fetchUsers();
    } catch (err: any) {
      flash('error', err.message);
    } finally {
      setBusyId(null);
    }
  };

  const changePlan = async (user: AdminUser, plan: string) => {
    if (plan === user.plan) return;
    setBusyId(user.id);
    try {
      await api.setUserPlan(user.id, plan);
      flash(
        'ok',
        en
          ? `${user.email} moved to the ${plan} plan.`
          : `${user.email} est passé au forfait ${plan}.`
      );
      await fetchUsers();
    } catch (err: any) {
      flash('error', err.message);
      await fetchUsers(); // restore the real value in the select
    } finally {
      setBusyId(null);
    }
  };

  const deleteRequest = async (req: SalesRequest) => {
    if (
      !window.confirm(
        en ? `Delete the request from ${req.name}?` : `Supprimer la demande de ${req.name} ?`
      )
    )
      return;
    setBusyId(req.id);
    try {
      await api.deleteSalesRequest(req.id);
      setRequests((rs) => rs.filter((r) => r.id !== req.id));
      flash('ok', en ? 'Request deleted.' : 'Demande supprimée.');
    } catch (err: any) {
      flash('error', err.message);
    } finally {
      setBusyId(null);
    }
  };

  const toggleSuspend = async (user: AdminUser) => {
    const suspend = user.org_status !== 'suspended';
    if (
      suspend &&
      !window.confirm(
        en
          ? `Suspend ${user.email}'s organization? This blocks all outbound calls (theirs and their team's, including running campaigns) until you reactivate it.`
          : `Suspendre l’organisation de ${user.email} ? Tous les appels sortants (les siens et ceux de son équipe, campagnes incluses) seront bloqués jusqu’à réactivation.`
      )
    )
      return;
    setBusyId(user.id);
    try {
      await api.setUserSuspended(user.id, suspend);
      const next: 'active' | 'suspended' = suspend ? 'suspended' : 'active';
      setUsers((us) => us.map((u) => (u.id === user.id ? { ...u, org_status: next } : u)));
      flash(
        'ok',
        suspend
          ? en ? 'Organization suspended.' : 'Organisation suspendue.'
          : en ? 'Organization reactivated.' : 'Organisation réactivée.'
      );
    } catch (err: any) {
      flash('error', err.message);
    } finally {
      setBusyId(null);
    }
  };

  const toggleInbound = async (user: AdminUser) => {
    const enable = user.inbound_enabled === false; // currently off → turn on
    setBusyId(user.id);
    try {
      await api.setUserInbound(user.id, enable);
      setUsers((us) => us.map((u) => (u.id === user.id ? { ...u, inbound_enabled: enable } : u)));
      flash(
        'ok',
        enable
          ? en ? 'Inbound add-on enabled.' : 'Module entrant activé.'
          : en ? 'Inbound add-on disabled.' : 'Module entrant désactivé.'
      );
    } catch (err: any) {
      flash('error', err.message);
    } finally {
      setBusyId(null);
    }
  };

  const deleteUserAccount = async (user: AdminUser) => {
    if (
      !window.confirm(
        en
          ? `Delete ${user.email}? Their account is removed; their data stays in the workspace. This can't be undone.`
          : `Supprimer ${user.email} ? Le compte est supprimé ; ses données restent dans l’espace. Action irréversible.`
      )
    )
      return;
    setBusyId(user.id);
    try {
      await api.deleteUser(user.id);
      setUsers((us) => us.filter((u) => u.id !== user.id));
      flash('ok', en ? 'User deleted.' : 'Utilisateur supprimé.');
    } catch (err: any) {
      flash('error', err.message);
    } finally {
      setBusyId(null);
    }
  };

  const usageLabel = (user: AdminUser) => {
    if (user.role === 'admin' || user.included_minutes === null) {
      return `${user.used_minutes} min`;
    }
    return `${user.used_minutes} / ${user.included_minutes} min`;
  };

  const usagePercent = (user: AdminUser) => {
    if (!user.included_minutes) return null;
    return Math.min(100, Math.round((user.used_minutes / user.included_minutes) * 100));
  };

  if (!isAdmin) {
    return null;
  }

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-white">
          {en ? 'User Management' : 'Gestion des Utilisateurs'}
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          {en
            ? 'Roles, plans and minute usage for every account.'
            : 'Rôles, forfaits et consommation de minutes de chaque compte.'}
        </p>
      </div>

      {feedback && (
        <div
          className={`mb-4 flex items-center rounded-xl p-3 text-sm border ${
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

      {isLoading ? (
        <div className="flex justify-center py-16">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-400" />
        </div>
      ) : (
        <>
          {/* Sales requests queue */}
          {requests.length > 0 && (
            <div className="mb-8">
              <div className="flex items-center mb-3">
                <Mail className="h-5 w-5 text-fuchsia-300 mr-2" />
                <h2 className="text-lg font-semibold text-white">
                  {en ? 'Sales requests' : 'Demandes commerciales'}
                </h2>
                {requests.some((r) => r.status === 'new') && (
                  <span className="ml-3 inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-gradient-to-r from-fuchsia-500 to-pink-500 text-white shadow-lg shadow-fuchsia-500/30">
                    {requests.filter((r) => r.status === 'new').length} {en ? 'new' : 'nouvelles'}
                  </span>
                )}
              </div>
              <div className="space-y-4">
                {requests.map((req) => (
                  <div
                    key={req.id}
                    className={`glass-card p-5 ${req.status === 'new' ? 'border-fuchsia-400/30' : ''}`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-base font-semibold text-white">{req.name}</p>
                          <span
                            className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-medium border ${REQUEST_STATUS_STYLES[req.status]}`}
                          >
                            {req.status}
                          </span>
                          {req.plan && (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-indigo-500/15 text-indigo-300 border border-indigo-400/25">
                              {req.plan}
                            </span>
                          )}
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-400">
                          {req.company && (
                            <span className="inline-flex items-center">
                              <Building className="h-3.5 w-3.5 mr-1.5 text-slate-500" />
                              {req.company}
                            </span>
                          )}
                          <a href={`mailto:${req.email}`} className="inline-flex items-center text-indigo-300 hover:text-indigo-200">
                            <Mail className="h-3.5 w-3.5 mr-1.5" />
                            {req.email}
                          </a>
                          {req.phone && (
                            <a href={`tel:${req.phone}`} className="inline-flex items-center text-indigo-300 hover:text-indigo-200">
                              <Phone className="h-3.5 w-3.5 mr-1.5" />
                              {req.phone}
                            </a>
                          )}
                        </div>
                      </div>
                      <span className="text-xs text-slate-500">
                        {new Date(req.created_at * 1000).toLocaleString()}
                      </span>
                    </div>

                    <p className="mt-3 text-sm text-slate-300 bg-white/[0.04] border border-white/[0.06] rounded-xl px-4 py-3 whitespace-pre-wrap">
                      {req.message}
                    </p>

                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      {req.status === 'new' && (
                        <button
                          onClick={() => setRequestStatus(req, 'contacted')}
                          disabled={busyId === req.id}
                          className="px-3 py-1.5 text-xs font-medium rounded-lg border border-amber-400/40 text-amber-300 hover:bg-amber-500/10 disabled:opacity-40"
                        >
                          {en ? 'Mark contacted' : 'Marquer contacté'}
                        </button>
                      )}
                      {req.status !== 'closed' && (
                        <button
                          onClick={() => setRequestStatus(req, 'closed')}
                          disabled={busyId === req.id}
                          className="px-3 py-1.5 text-xs font-medium rounded-lg border border-white/15 text-slate-300 hover:bg-white/10 disabled:opacity-40"
                        >
                          {en ? 'Close' : 'Clore'}
                        </button>
                      )}
                      {req.status === 'closed' && (
                        <button
                          onClick={() => setRequestStatus(req, 'new')}
                          disabled={busyId === req.id}
                          className="px-3 py-1.5 text-xs font-medium rounded-lg border border-white/15 text-slate-300 hover:bg-white/10 disabled:opacity-40"
                        >
                          {en ? 'Reopen' : 'Rouvrir'}
                        </button>
                      )}
                      {req.user_id ? (
                        req.user_plan === 'Enterprise' ? (
                          <span className="inline-flex items-center px-3 py-1.5 text-xs font-medium rounded-lg bg-fuchsia-500/10 text-fuchsia-300 border border-fuchsia-400/25">
                            <Sparkles className="h-3.5 w-3.5 mr-1.5" />
                            {en ? 'Already on Enterprise' : 'Déjà sur Entreprise'}
                          </span>
                        ) : (
                          <button
                            onClick={() => grantEnterprise(req)}
                            disabled={busyId === req.id}
                            className="inline-flex items-center px-3 py-1.5 text-xs font-semibold rounded-lg text-white bg-gradient-to-r from-fuchsia-500 to-pink-500 shadow-lg shadow-fuchsia-500/30 hover:shadow-fuchsia-500/50 disabled:opacity-40"
                          >
                            <Sparkles className="h-3.5 w-3.5 mr-1.5" />
                            {en ? 'Set Enterprise plan' : 'Activer le forfait Entreprise'}
                          </button>
                        )
                      ) : (
                        <span className="text-xs text-slate-500">
                          {en
                            ? 'No account with this email yet — they can register, then upgrade them here.'
                            : 'Aucun compte avec cet email — après inscription, activez le forfait ici.'}
                        </span>
                      )}
                      <button
                        onClick={() => deleteRequest(req)}
                        disabled={busyId === req.id}
                        title={en ? 'Delete request' : 'Supprimer la demande'}
                        className="ml-auto inline-flex items-center px-3 py-1.5 text-xs font-medium rounded-lg border border-rose-400/40 text-rose-300 hover:bg-rose-500/10 disabled:opacity-40"
                      >
                        <Trash2 className="h-3.5 w-3.5 mr-1.5" />
                        {en ? 'Delete' : 'Supprimer'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="glass-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-white/[0.07]">
              <thead className="bg-white/[0.04]">
                <tr>
                  {[
                    en ? 'User' : 'Utilisateur',
                    en ? 'Role' : 'Rôle',
                    en ? 'Plan' : 'Forfait',
                    en ? 'Usage this month' : 'Conso ce mois-ci',
                    en ? 'Actions' : 'Actions',
                  ].map((h) => (
                    <th
                      key={h}
                      className="px-5 py-3 text-left text-xs font-medium text-slate-400 uppercase tracking-wider"
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.07]">
                {users.map((user) => {
                  const pct = usagePercent(user);
                  const canDelete =
                    user.role !== 'superadmin' &&
                    user.id !== me?.id &&
                    (user.role !== 'admin' || isSuperAdmin);
                  return (
                    <tr key={user.id} className="hover:bg-white/[0.03]">
                      <td className="px-5 py-4 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-medium text-white">{user.name || user.email}</p>
                          {user.org_status === 'suspended' && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide bg-rose-500/15 text-rose-300 border border-rose-400/30">
                              <Ban className="h-3 w-3 mr-1" />
                              {en ? 'Suspended' : 'Suspendu'}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500">{user.email}</p>
                      </td>
                      <td className="px-5 py-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                            user.role === 'superadmin'
                              ? 'bg-gradient-to-r from-fuchsia-500/25 to-amber-500/25 text-fuchsia-200 border-fuchsia-400/40'
                              : user.role === 'admin'
                              ? 'bg-amber-500/15 text-amber-300 border-amber-400/25'
                              : 'bg-white/10 text-slate-300 border-white/10'
                          }`}
                        >
                          {(user.role === 'admin' || user.role === 'superadmin') && (
                            <Crown className="h-3 w-3 mr-1" />
                          )}
                          {user.role === 'superadmin' ? (en ? 'owner' : 'propriétaire') : user.role}
                        </span>
                      </td>
                      <td className="px-5 py-4 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span
                            className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                              PLAN_STYLES[user.plan] || 'bg-white/10 text-slate-300 border-white/10'
                            }`}
                          >
                            {user.plan}
                          </span>
                          <select
                            value={user.plan}
                            disabled={busyId === user.id}
                            onChange={(e) => changePlan(user, e.target.value)}
                            className="input-glass py-1 pl-2 pr-7 text-xs w-36 disabled:opacity-40 [&>option]:bg-[#0d1228]"
                          >
                            {PLAN_OPTIONS.map((p) => (
                              <option key={p} value={p}>
                                {p}
                              </option>
                            ))}
                          </select>
                        </div>
                      </td>
                      <td className="px-5 py-4 whitespace-nowrap">
                        <p className="text-sm text-slate-300">{usageLabel(user)}</p>
                        {pct !== null && user.role !== 'admin' && (
                          <div className="mt-1.5 w-32 bg-white/[0.07] rounded-full h-1.5 overflow-hidden">
                            <div
                              className={`h-1.5 rounded-full ${
                                pct >= 100
                                  ? 'bg-gradient-to-r from-rose-500 to-red-500'
                                  : pct >= 80
                                  ? 'bg-gradient-to-r from-amber-400 to-orange-500'
                                  : 'bg-gradient-to-r from-indigo-500 to-fuchsia-500'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-4 whitespace-nowrap">
                        {/* Role changes are owner-only; the owner itself is immutable. */}
                        <div className="flex items-center gap-2">
                          {user.role === 'superadmin' ? (
                            <span className="text-xs text-slate-500">
                              {en ? 'Owner — protected' : 'Propriétaire — protégé'}
                            </span>
                          ) : !isSuperAdmin ? (
                            <span className="text-xs text-slate-500">
                              {en ? 'Only the owner manages roles' : 'Seul le propriétaire gère les rôles'}
                            </span>
                          ) : user.role !== 'admin' ? (
                            <button
                              onClick={() => changeRole(user, 'admin')}
                              disabled={busyId === user.id}
                              className="inline-flex items-center px-3 py-1.5 text-xs font-medium rounded-lg text-white bg-gradient-to-r from-indigo-500 to-violet-500 shadow-lg shadow-indigo-500/30 hover:from-indigo-400 hover:to-violet-400 disabled:opacity-40"
                            >
                              <Shield className="h-3.5 w-3.5 mr-1.5" />
                              {en ? 'Make admin' : 'Rendre admin'}
                            </button>
                          ) : (
                            <button
                              onClick={() => changeRole(user, 'client')}
                              disabled={busyId === user.id}
                              className="inline-flex items-center px-3 py-1.5 text-xs font-medium rounded-lg border border-rose-400/40 text-rose-300 hover:bg-rose-500/10 disabled:opacity-40"
                            >
                              <ShieldOff className="h-3.5 w-3.5 mr-1.5" />
                              {en ? 'Remove admin' : 'Retirer admin'}
                            </button>
                          )}
                          {user.role !== 'admin' && user.role !== 'superadmin' && user.org_id && (
                            user.org_status === 'suspended' ? (
                              <button
                                onClick={() => toggleSuspend(user)}
                                disabled={busyId === user.id}
                                title={en ? 'Reactivate organization' : 'Réactiver l’organisation'}
                                className="p-1.5 rounded-lg border border-emerald-400/30 text-emerald-300 hover:bg-emerald-500/10 disabled:opacity-40"
                              >
                                <Play className="h-4 w-4" />
                              </button>
                            ) : (
                              <button
                                onClick={() => toggleSuspend(user)}
                                disabled={busyId === user.id}
                                title={en ? 'Suspend organization (blocks calling)' : 'Suspendre l’organisation (bloque les appels)'}
                                className="p-1.5 rounded-lg border border-amber-400/30 text-amber-300 hover:bg-amber-500/10 disabled:opacity-40"
                              >
                                <Ban className="h-4 w-4" />
                              </button>
                            )
                          )}
                          {user.role !== 'admin' && user.role !== 'superadmin' && user.org_id && (
                            <button
                              onClick={() => toggleInbound(user)}
                              disabled={busyId === user.id}
                              title={en ? 'Toggle the inbound add-on (Reception / Restaurant)' : 'Activer/désactiver le module entrant (Réception / Restaurant)'}
                              className={`inline-flex items-center px-2.5 py-1.5 text-xs font-medium rounded-lg border disabled:opacity-40 ${
                                user.inbound_enabled === false
                                  ? 'border-white/15 text-slate-400 hover:bg-white/10'
                                  : 'border-indigo-400/40 text-indigo-300 hover:bg-indigo-500/10'
                              }`}
                            >
                              {en ? 'Inbound' : 'Entrant'}: {user.inbound_enabled === false ? 'off' : 'on'}
                            </button>
                          )}
                          {canDelete && (
                            <button
                              onClick={() => deleteUserAccount(user)}
                              disabled={busyId === user.id}
                              title={en ? 'Delete user' : 'Supprimer l’utilisateur'}
                              className="p-1.5 rounded-lg border border-rose-400/30 text-rose-300 hover:bg-rose-500/10 disabled:opacity-40"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </div>
        </>
      )}
    </div>
  );
};

export default AdminPanel;
