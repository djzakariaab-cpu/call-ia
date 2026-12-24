import React, { useState, useEffect } from 'react';
import { Bot, Phone, Languages } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { api } from '../lib/api';

interface Agent {
  id: string;
  name: string;
  purpose: string;
  voiceId: {
    en: string;
    fr: string;
  };
  status: 'active' | 'inactive';
}

const ClientAgentView = () => {
  const { t } = useLanguage();
  const [agents, setAgents] = useState<Agent[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    fetchAgents();
  }, []);

  const fetchAgents = async () => {
    try {
      const { agents: data } = await api.listAgents(true);

      setAgents(data.map((agent: any) => ({
        id: agent.id,
        name: agent.name,
        purpose: agent.purpose,
        voiceId: {
          en: agent.voice_id_en,
          fr: agent.voice_id_fr
        },
        status: agent.status
      })));
    } catch (err: any) {
      console.error('Error fetching agents:', err);
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex-1 overflow-y-auto p-6">
        <div className="flex justify-center items-center h-full">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-400"></div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex-1 overflow-y-auto p-6">
        <div className="bg-rose-500/10 border-l-4 border-red-400 p-4">
          <div className="flex">
            <div className="flex-shrink-0">
              <svg className="h-5 w-5 text-red-400" viewBox="0 0 20 20" fill="currentColor">
                <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clipRule="evenodd" />
              </svg>
            </div>
            <div className="ml-3">
              <p className="text-sm text-rose-300">{error}</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-white">Available AI Agents</h1>
        <p className="mt-1 text-sm text-slate-400">Select an AI agent to assist you with your calls</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {agents.map((agent) => (
          <div key={agent.id} className="glass-card hover:shadow-md transition-shadow duration-200">
            <div className="p-6">
              <div className="flex items-center mb-4">
                <div className="h-12 w-12 rounded-full bg-indigo-500/20 flex items-center justify-center">
                  <Bot className="h-6 w-6 text-indigo-300" />
                </div>
                <div className="ml-4">
                  <h2 className="text-lg font-medium text-white">{agent.name}</h2>
                  <p className="text-sm text-slate-400">{agent.purpose}</p>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center text-sm text-slate-400">
                  <Languages className="h-5 w-5 mr-2 text-slate-500" />
                  <span>Supports English & French</span>
                </div>
                <div className="flex items-center text-sm text-slate-400">
                  <Phone className="h-5 w-5 mr-2 text-slate-500" />
                  <span>Available for calls</span>
                </div>
              </div>

              <div className="mt-6">
                <button 
                  onClick={() => {/* Handle agent selection */}}
                  className="w-full bg-indigo-500/10 text-indigo-300 hover:bg-indigo-500/20 py-2 px-4 rounded-lg font-medium transition-colors duration-200"
                >
                  Select Agent
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default ClientAgentView;