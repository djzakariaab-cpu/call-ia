import React, { useState, useEffect } from 'react';
import { User, Search } from 'lucide-react';
import Select from 'react-select';
import { api } from '../lib/api';

interface Client {
  id: string;
  first_name: string;
  last_name: string;
  phone_number: string;
  profession: string;
}

interface ClientSelectorProps {
  onClientSelect: (clientId: string, client: Client) => void;
  selectedClient?: string;
}

const ClientSelector: React.FC<ClientSelectorProps> = ({ onClientSelect, selectedClient }) => {
  const [clients, setClients] = useState<Client[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    fetchClients();
  }, []);

  const fetchClients = async () => {
    try {
      const { contacts } = await api.listContacts();
      setClients(contacts || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  const clientOptions = clients.map(client => ({
    value: client.id,
    label: `${client.first_name} ${client.last_name}`,
    client: client
  }));

  return (
    <div className="glass-card p-6">
      <h2 className="text-lg font-medium text-white mb-4">Sélectionner un Client</h2>
      
      {error && (
        <div className="mb-4 text-sm text-rose-400">
          {error}
        </div>
      )}

      <Select classNamePrefix="rs"
        isLoading={isLoading}
        options={clientOptions}
        value={clientOptions.find(option => option.value === selectedClient)}
        onChange={(option) => option && onClientSelect(option.value, option.client)}
        className="mb-4"
        placeholder="Rechercher un client..."
        // Render the menu at body level: the glass cards create stacking
        // contexts, so an in-card menu gets painted under sibling cards.
        menuPortalTarget={document.body}
        styles={{ menuPortal: (base) => ({ ...base, zIndex: 70 }) }}
      />

      {selectedClient && (
        <div className="mt-4">
          {clientOptions
            .filter(option => option.value === selectedClient)
            .map(option => (
              <div key={option.value} className="bg-white/[0.04] rounded-lg p-4">
                <div className="flex items-center mb-3">
                  <div className="h-10 w-10 rounded-full bg-indigo-500/20 flex items-center justify-center">
                    <User className="h-5 w-5 text-indigo-300" />
                  </div>
                  <div className="ml-3">
                    <h3 className="text-sm font-medium text-white">{option.label}</h3>
                    <p className="text-sm text-slate-400">{option.client.profession}</p>
                  </div>
                </div>
                <div className="text-sm text-slate-400">
                  Téléphone: {option.client.phone_number}
                </div>
              </div>
            ))}
        </div>
      )}
    </div>
  );
};

export default ClientSelector;