import React, { useEffect, useState } from 'react';
import {
  Users,
  UserPlus,
  Trash2,
  Crown,
  Shield,
  User as UserIcon,
  Copy,
  Check,
  X,
  AlertCircle,
  CheckCircle,
  Mail,
} from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { useUser } from '../contexts/UserContext';
import { useFeatures } from '../hooks/useFeatures';
import { api } from '../lib/api';

interface Member {
  id: string;
  name: string;
  email: string;
  org_role: string;
  platform_role: string;
}

interface Invite {
  id: string;
  email: string;
  org_role: string;
  created_at: number;
}

const ROLE_META: Record<string, { icon: React.ElementType; color: string; en: string; fr: string }> = {
  org_owner: { icon: Crown, color: 'text-amber-300', en: 'Owner', fr: 'Propriétaire' },
  org_admin: { icon: Shield, color: 'text-indigo-300', en: 'Admin', fr: 'Admin' },
  org_member: { icon: UserIcon, color: 'text-slate-300', en: 'Member', fr: 'Membre' },
};

const Team = () => {
  const { language } = useLanguage();
  const en = language === 'en';
  const { user } = useUser();

  const isStaff = user?.role === 'admin' || user?.role === 'superadmin';
  const isOwner = isStaff || user?.orgRole === 'org_owner';
  const canManage = isOwner || user?.orgRole === 'org_admin';

  const { features } = useFeatures();
  const seatLimit = features?.team_seats ?? null; // null = unlimited

  const [orgName, setOrgName] = useState('');
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('org_member');
  const [inviting, setInviting] = useState(false);
  const [lastLink, setLastLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const seatsUsed = members.length + invites.length;
  const atSeatCap = !isStaff && seatLimit != null && seatsUsed >= seatLimit;

  const flash = (type: 'ok' | 'error', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 6000);
  };

  const load = async () => {
    try {
      const [orgRes, memRes] = await Promise.all([api.getOrg(), api.listMembers()]);
      setOrgName(orgRes.org?.name || '');
      setMembers(memRes.members || []);
      if (canManage) {
        const invRes = await api.listInvites().catch(() => ({ invites: [] }));
        setInvites(invRes.invites || []);
      }
    } catch (err: any) {
      flash('error', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveOrgName = async () => {
    try {
      await api.updateOrg(orgName.trim());
      flash('ok', en ? 'Workspace name saved.' : 'Nom de l’espace enregistré.');
    } catch (err: any) {
      flash('error', err.message);
    }
  };

  const invite = async () => {
    if (!inviteEmail.trim()) return flash('error', en ? 'Enter an email.' : 'Entrez une adresse e-mail.');
    setInviting(true);
    try {
      const res = await api.createInvite(inviteEmail.trim(), inviteRole);
      setInviteEmail('');
      setLastLink(res.invite?.accept_link || null);
      setCopied(false);
      flash(
        'ok',
        res.invite?.email_sent
          ? en
            ? 'Invitation sent by email.'
            : 'Invitation envoyée par e-mail.'
          : en
          ? 'Invite created — copy the link below to share it.'
          : 'Invitation créée — copiez le lien ci-dessous pour la partager.'
      );
      const invRes = await api.listInvites().catch(() => ({ invites: [] }));
      setInvites(invRes.invites || []);
    } catch (err: any) {
      flash('error', err.message);
    } finally {
      setInviting(false);
    }
  };

  const changeRole = async (m: Member, role: string) => {
    setBusyId(m.id);
    try {
      await api.setMemberRole(m.id, role);
      setMembers((list) => list.map((x) => (x.id === m.id ? { ...x, org_role: role } : x)));
      flash('ok', en ? 'Role updated.' : 'Rôle mis à jour.');
    } catch (err: any) {
      flash('error', err.message);
    } finally {
      setBusyId(null);
    }
  };

  const removeMember = async (m: Member) => {
    if (
      !window.confirm(
        en
          ? `Remove ${m.name || m.email} from the workspace? Their account is deleted; their data stays.`
          : `Retirer ${m.name || m.email} de l’espace ? Son compte est supprimé ; ses données restent.`
      )
    )
      return;
    setBusyId(m.id);
    try {
      await api.removeMember(m.id);
      setMembers((list) => list.filter((x) => x.id !== m.id));
      flash('ok', en ? 'Member removed.' : 'Membre retiré.');
    } catch (err: any) {
      flash('error', err.message);
    } finally {
      setBusyId(null);
    }
  };

  const revokeInvite = async (inv: Invite) => {
    setBusyId(inv.id);
    try {
      await api.revokeInvite(inv.id);
      setInvites((list) => list.filter((x) => x.id !== inv.id));
    } catch (err: any) {
      flash('error', err.message);
    } finally {
      setBusyId(null);
    }
  };

  const copyLink = () => {
    if (!lastLink) return;
    navigator.clipboard?.writeText(lastLink).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  const roleLabel = (r: string) => (en ? ROLE_META[r]?.en : ROLE_META[r]?.fr) || r;

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-white flex items-center">
          <Users className="h-6 w-6 mr-2 text-indigo-300" />
          {en ? 'Team' : 'Équipe'}
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          {en
            ? 'Everyone here shares this workspace — its contacts, campaigns, calls and leads.'
            : 'Tout le monde ici partage cet espace — ses contacts, campagnes, appels et prospects.'}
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
            <CheckCircle className="h-5 w-5 mr-2 flex-shrink-0" />
          ) : (
            <AlertCircle className="h-5 w-5 mr-2 flex-shrink-0" />
          )}
          {feedback.text}
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-16">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-400" />
        </div>
      ) : (
        <div className="max-w-4xl space-y-6">
          {/* Workspace name */}
          <div className="glass-card p-5">
            <label className="block text-sm font-medium text-slate-300 mb-1.5">
              {en ? 'Workspace name' : 'Nom de l’espace'}
            </label>
            <div className="flex gap-2">
              <input
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                disabled={!canManage}
                className="input-glass flex-1"
              />
              {canManage && (
                <button onClick={saveOrgName} className="btn-primary px-4 py-2 text-sm">
                  {en ? 'Save' : 'Enregistrer'}
                </button>
              )}
            </div>
          </div>

          {/* Invite (admins) */}
          {canManage && (
            <div className="glass-card p-5">
              <p className="text-sm font-medium text-slate-300 mb-3 flex items-center">
                <UserPlus className="h-4 w-4 mr-2 text-indigo-300" />
                {en ? 'Invite a teammate' : 'Inviter un coéquipier'}
                {seatLimit != null && (
                  <span className="ml-2 text-xs font-normal text-slate-500">
                    {seatsUsed}/{seatLimit} {en ? 'seats' : 'sièges'}
                  </span>
                )}
              </p>

              {atSeatCap && (
                <div className="mb-3 flex items-start gap-2 rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                  <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5" />
                  <span>
                    {seatLimit === 1
                      ? en
                        ? 'Your plan is single-user. Upgrade to a paid plan to invite teammates.'
                        : 'Votre forfait est mono-utilisateur. Passez à un forfait payant pour inviter des coéquipiers.'
                      : en
                      ? `You've used all ${seatLimit} seats on your plan. Upgrade for more.`
                      : `Vous avez utilisé vos ${seatLimit} sièges. Améliorez votre forfait pour en avoir plus.`}
                  </span>
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder={en ? 'teammate@company.com' : 'coequipier@entreprise.com'}
                  className="input-glass flex-1"
                  disabled={atSeatCap}
                />
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value)}
                  className="input-glass sm:w-40 [&>option]:bg-[#0d1228]"
                  disabled={atSeatCap}
                >
                  <option value="org_member">{roleLabel('org_member')}</option>
                  <option value="org_admin">{roleLabel('org_admin')}</option>
                </select>
                <button
                  onClick={invite}
                  disabled={inviting || !inviteEmail.trim() || atSeatCap}
                  className="btn-primary px-5 py-2 text-sm whitespace-nowrap"
                >
                  <Mail className="h-4 w-4 mr-2" />
                  {inviting ? (en ? 'Sending…' : 'Envoi…') : en ? 'Send invite' : 'Inviter'}
                </button>
              </div>

              {lastLink && (
                <div className="mt-3 flex items-center gap-2 rounded-lg border border-indigo-400/30 bg-indigo-500/10 px-3 py-2">
                  <span className="text-xs text-slate-300 truncate flex-1 font-mono">{lastLink}</span>
                  <button
                    onClick={copyLink}
                    className="inline-flex items-center px-2.5 py-1 text-xs rounded-md border border-white/15 text-indigo-200 hover:bg-white/10"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 mr-1" /> : <Copy className="h-3.5 w-3.5 mr-1" />}
                    {copied ? (en ? 'Copied' : 'Copié') : en ? 'Copy link' : 'Copier'}
                  </button>
                </div>
              )}

              {/* Pending invites */}
              {invites.length > 0 && (
                <div className="mt-4 space-y-2">
                  <p className="text-xs text-slate-500">{en ? 'Pending invites' : 'Invitations en attente'}</p>
                  {invites.map((inv) => (
                    <div
                      key={inv.id}
                      className="flex items-center justify-between rounded-lg bg-white/[0.04] border border-white/[0.06] px-3 py-2"
                    >
                      <span className="text-sm text-slate-200 min-w-0 truncate">
                        {inv.email}
                        <span className="ml-2 text-xs text-slate-500">· {roleLabel(inv.org_role)}</span>
                      </span>
                      <button
                        onClick={() => revokeInvite(inv)}
                        disabled={busyId === inv.id}
                        className="ml-2 text-rose-400 hover:text-rose-300 disabled:opacity-40 flex-shrink-0"
                        title={en ? 'Revoke' : 'Révoquer'}
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Members */}
          <div className="glass-card p-5">
            <p className="text-sm font-medium text-slate-300 mb-3">
              {en ? 'Members' : 'Membres'} ({members.length})
            </p>
            <div className="space-y-2">
              {members.map((m) => {
                const meta = ROLE_META[m.org_role] || ROLE_META.org_member;
                const Icon = meta.icon;
                const isSelf = m.id === user?.id;
                return (
                  <div
                    key={m.id}
                    className="flex items-center justify-between rounded-xl bg-white/[0.03] border border-white/[0.06] px-4 py-3"
                  >
                    <div className="flex items-center min-w-0">
                      <div className="h-9 w-9 rounded-full bg-gradient-to-br from-indigo-500/40 to-fuchsia-500/40 flex items-center justify-center flex-shrink-0">
                        <span className="text-sm font-semibold text-white">
                          {(m.name || m.email).charAt(0).toUpperCase()}
                        </span>
                      </div>
                      <div className="ml-3 min-w-0">
                        <p className="text-sm font-medium text-white truncate">
                          {m.name || m.email}
                          {isSelf && (
                            <span className="ml-2 text-xs text-slate-500">{en ? '(you)' : '(vous)'}</span>
                          )}
                        </p>
                        <p className="text-xs text-slate-500 truncate">{m.email}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-shrink-0">
                      {canManage && !isSelf ? (
                        <select
                          value={m.org_role}
                          onChange={(e) => changeRole(m, e.target.value)}
                          disabled={busyId === m.id}
                          className="input-glass !py-1.5 !w-32 text-xs [&>option]:bg-[#0d1228]"
                        >
                          <option value="org_member">{roleLabel('org_member')}</option>
                          <option value="org_admin">{roleLabel('org_admin')}</option>
                          {isOwner && <option value="org_owner">{roleLabel('org_owner')}</option>}
                        </select>
                      ) : (
                        <span className={`inline-flex items-center text-xs font-medium ${meta.color}`}>
                          <Icon className="h-3.5 w-3.5 mr-1" />
                          {roleLabel(m.org_role)}
                        </span>
                      )}
                      {canManage && !isSelf && (
                        <button
                          onClick={() => removeMember(m)}
                          disabled={busyId === m.id}
                          title={en ? 'Remove' : 'Retirer'}
                          className="px-2 py-1.5 rounded-lg border border-rose-400/30 text-rose-300 hover:bg-rose-500/10 disabled:opacity-40"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Team;
