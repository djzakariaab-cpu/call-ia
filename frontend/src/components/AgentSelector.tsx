import React, { useEffect, useState } from 'react';
import { Bot } from 'lucide-react';
import Select from 'react-select';
import { api } from '../lib/api';

interface ElevenLabsAgent {
  agent_id: string;
  name: string;
}

interface AgentSelectorProps {
  selectedAgent: string | null;
  onAgentSelect: (agentId: string) => void;
}

const AgentSelector: React.FC<AgentSelectorProps> = ({ selectedAgent, onAgentSelect }) => {
  const [agents, setAgents] = useState<ElevenLabsAgent[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .listElevenLabsAgents()
      .then((res) => setAgents(res.agents || []))
      .catch((err) => setError(err.message))
      .finally(() => setIsLoading(false));
  }, []);

  const agentOptions = agents.map((agent) => ({
    value: agent.agent_id,
    label: agent.name || agent.agent_id,
    agent,
  }));

  const selected = agentOptions.find((o) => o.value === selectedAgent) || null;

  return (
    <div className="glass-card p-6">
      <h2 className="text-lg font-medium text-white mb-4">Sélectionner un Agent IA</h2>

      {error && <div className="mb-4 text-sm text-rose-400">{error}</div>}

      <Select classNamePrefix="rs"
        isLoading={isLoading}
        options={agentOptions}
        value={selected}
        onChange={(option) => option && onAgentSelect(option.value)}
        className="mb-2"
        placeholder="Sélectionner un agent..."
        noOptionsMessage={() => 'Aucun agent disponible'}
        menuPortalTarget={document.body}
        styles={{ menuPortal: (base) => ({ ...base, zIndex: 70 }) }}
      />

      {selected && (
        <div className="mt-4 bg-white/[0.04] rounded-lg p-4">
          <div className="flex items-center">
            <div className="h-10 w-10 rounded-full bg-indigo-500/20 flex items-center justify-center">
              <Bot className="h-5 w-5 text-indigo-300" />
            </div>
            <div className="ml-3">
              <h3 className="text-sm font-medium text-white">{selected.label}</h3>
              <p className="text-xs text-slate-400 font-mono">{selected.value}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AgentSelector;
