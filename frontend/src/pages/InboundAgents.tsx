import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bot, CalendarCheck, UtensilsCrossed, Globe2, Mic, Cpu, AlertTriangle,
  CheckCircle2, ArrowRight, Loader2, Plus, FlaskConical,
} from 'lucide-react';
import { api } from '../lib/api';
import { useLanguage } from '../contexts/LanguageContext';

interface Agent {
  agent_id: string;
  name: string;
  language?: string;
  llm?: string;
  voice_name?: string;
  mode?: 'inbound' | 'outbound' | 'both';
}

const InboundAgents = () => {
  const { language } = useLanguage();
  const en = language === 'en';
  const navigate = useNavigate();

  const [agents, setAgents] = useState<Agent[]>([]);
  const [receptionAgent, setReceptionAgent] = useState<string | null>(null);
  const [restaurantAgent, setRestaurantAgent] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.allSettled([
      api.listAgentsDetailed(),
      api.getReceptionSettings(),
      api.getRestaurantSettings(),
    ])
      .then(([a, rec, resto]) => {
        if (a.status === 'fulfilled') setAgents(a.value.agents || []);
        if (rec.status === 'fulfilled') setReceptionAgent(rec.value.settings?.inbound_agent_id || null);
        if (resto.status === 'fulfilled') setRestaurantAgent(resto.value.settings?.inbound_agent_id || null);
      })
      .finally(() => setLoading(false));
  }, []);

  const byId = useMemo(() => Object.fromEntries(agents.map((a) => [a.agent_id, a])), [agents]);
  const inboundAgents = agents.filter((a) => (a.mode || 'outbound') === 'inbound' || a.mode === 'both');

  const roleFor = (id: string) => {
    const roles: string[] = [];
    if (id === receptionAgent) roles.push(en ? 'Receptionist' : 'Réceptionniste');
    if (id === restaurantAgent) roles.push(en ? 'Restaurant host' : 'Hôte resto');
    return roles;
  };

  const RoleCard = ({ icon: Icon, title, agentId, to, configureLabel }: any) => {
    const agent = agentId ? byId[agentId] : null;
    return (
      <div className="glass-card p-5">
        <div className="flex items-center mb-2">
          <span className="h-9 w-9 rounded-xl bg-indigo-500/15 text-indigo-300 flex items-center justify-center mr-3">
            <Icon className="h-5 w-5" />
          </span>
          <h2 className="text-sm font-semibold text-white">{title}</h2>
        </div>
        {agent ? (
          <div className="flex items-center text-sm text-emerald-300 mb-3">
            <CheckCircle2 className="h-4 w-4 mr-1.5" />
            {agent.name}
          </div>
        ) : (
          <div className="flex items-center text-sm text-amber-300 mb-3">
            <AlertTriangle className="h-4 w-4 mr-1.5" />
            {en ? 'No agent assigned' : 'Aucun agent assigné'}
          </div>
        )}
        <button onClick={() => navigate(to)} className="text-xs text-indigo-300 hover:text-indigo-200 inline-flex items-center">
          {configureLabel} <ArrowRight className="h-3.5 w-3.5 ml-1" />
        </button>
      </div>
    );
  };

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="p-6">
        <div className="flex justify-between items-start mb-6">
          <div>
            <h1 className="text-2xl font-bold text-white flex items-center">
              <Bot className="h-6 w-6 mr-2 text-indigo-300" />
              {en ? 'Inbound agents' : 'Agents entrants'}
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              {en
                ? 'The AI agents that answer your inbound calls and their roles.'
                : 'Les agents IA qui répondent à vos appels entrants et leurs rôles.'}
            </p>
          </div>
          <button onClick={() => navigate('/dashboard/agents')} className="btn-primary px-4 py-2 text-sm">
            <Plus className="h-4 w-4 mr-2" /> {en ? 'New agent' : 'Nouvel agent'}
          </button>
        </div>

        {loading ? (
          <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-indigo-400" /></div>
        ) : (
          <>
            {/* Role assignments */}
            <div className="grid gap-3 sm:grid-cols-2 mb-6">
              <RoleCard
                icon={CalendarCheck}
                title={en ? 'Receptionist (appointments)' : 'Réceptionniste (rendez-vous)'}
                agentId={receptionAgent}
                to="/dashboard/reception"
                configureLabel={en ? 'Configure in Reception → Settings' : 'Configurer dans Réception → Réglages'}
              />
              <RoleCard
                icon={UtensilsCrossed}
                title={en ? 'Restaurant host (reservations & orders)' : 'Hôte resto (réservations & commandes)'}
                agentId={restaurantAgent}
                to="/dashboard/restaurant"
                configureLabel={en ? 'Configure in Restaurant → Settings' : 'Configurer dans Restaurant → Réglages'}
              />
            </div>

            {/* Inbound agents list */}
            <h2 className="text-sm font-semibold text-white mb-3">
              {en ? 'Agents tagged inbound' : 'Agents marqués entrants'}
              <span className="ml-2 text-xs text-slate-500">{inboundAgents.length}</span>
            </h2>
            {inboundAgents.length === 0 ? (
              <div className="glass-card p-10 text-center text-slate-400">
                <Bot className="h-10 w-10 mx-auto mb-3 text-slate-600" />
                <p className="text-sm mb-3">
                  {en
                    ? 'No inbound agents yet. Create one in Agent Studio, or assign one in Reception/Restaurant settings (it auto-tags as inbound).'
                    : 'Aucun agent entrant. Créez-en un dans le Studio, ou assignez-en un dans les réglages Réception/Restaurant (marqué entrant automatiquement).'}
                </p>
                <button onClick={() => navigate('/dashboard/agents')} className="btn-primary px-4 py-2 text-sm inline-flex">
                  {en ? 'Open Agent Studio' : 'Ouvrir le Studio'}
                </button>
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {inboundAgents.map((a) => (
                  <div key={a.agent_id} className="glass-card glass-card-hover p-5">
                    <div className="flex items-start justify-between mb-2">
                      <h3 className="text-lg font-semibold text-white truncate">{a.name}</h3>
                      {a.mode === 'both' && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full border bg-violet-500/15 text-violet-300 border-violet-400/25 flex-shrink-0">
                          {en ? 'in + out' : 'entr + sort'}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5 mb-3">
                      {roleFor(a.agent_id).map((r) => (
                        <span key={r} className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/25">{r}</span>
                      ))}
                      {a.language && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] bg-sky-500/15 text-sky-300 border border-sky-400/20"><Globe2 className="h-3 w-3 mr-1" />{a.language}</span>
                      )}
                      {a.voice_name && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] bg-fuchsia-500/15 text-fuchsia-300 border border-fuchsia-400/20"><Mic className="h-3 w-3 mr-1" />{a.voice_name.split(' - ')[0]}</span>
                      )}
                      {a.llm && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] bg-indigo-500/15 text-indigo-300 border border-indigo-400/20"><Cpu className="h-3 w-3 mr-1" />{a.llm}</span>
                      )}
                    </div>
                    <button
                      onClick={() => navigate('/dashboard/agents')}
                      className="w-full inline-flex items-center justify-center px-3 py-2 text-sm font-medium rounded-lg border border-white/15 text-slate-200 hover:bg-white/10"
                    >
                      <FlaskConical className="h-4 w-4 mr-2" />
                      {en ? 'Manage & test in Studio' : 'Gérer & tester dans le Studio'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default InboundAgents;
