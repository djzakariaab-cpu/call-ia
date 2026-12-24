import React, { useState, useCallback, useEffect } from 'react';
import { Database, Plus, Search, Edit2, Trash2, Upload, AlertCircle } from 'lucide-react';
import { useDropzone } from 'react-dropzone';
import { useLocation } from 'react-router-dom';
import Papa from 'papaparse';
import { api } from '../lib/api';

interface Client {
  id: string;
  first_name: string;
  last_name: string;
  phone_number: string;
  age: number;
  profession: string;
  status: 'Active' | 'Inactive';
}

const ClientDatabase = () => {
  const location = useLocation();
  const [isAddingClient, setIsAddingClient] = useState(false);
  // Pre-filled when arriving from the header's global search.
  const [searchQuery, setSearchQuery] = useState(
    (location.state as { search?: string } | null)?.search || ''
  );
  const [clients, setClients] = useState<Client[]>([]);
  const [uploadError, setUploadError] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    phoneNumber: '',
    age: '',
    profession: ''
  });

  useEffect(() => {
    fetchClients();
  }, []);

  const fetchClients = async () => {
    try {
      const { contacts } = await api.listContacts();
      setClients(contacts || []);
    } catch (err: any) {
      console.error('Error fetching clients:', err);
    }
  };

  const filteredClients = clients.filter(client => 
    `${client.first_name} ${client.last_name}`.toLowerCase().includes(searchQuery.toLowerCase()) ||
    client.phone_number.includes(searchQuery) ||
    client.profession.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const onDrop = useCallback(async (acceptedFiles: File[]) => {
    setUploadError('');
    setIsUploading(true);

    try {
      const file = acceptedFiles[0];
      
      Papa.parse(file, {
        header: true,
        complete: async (results) => {
          try {
            const parsedClients = results.data.map((row: any) => ({
              first_name: row.firstName || row['First Name'] || '',
              last_name: row.lastName || row['Last Name'] || '',
              phone_number: row.phoneNumber || row['Phone Number'] || '',
              age: parseInt(row.age || row['Age'] || '0'),
              profession: row.profession || row['Profession'] || '',
              status: 'Active' as const
            }));

            const invalidClients = parsedClients.filter(client => 
              !client.first_name || 
              !client.last_name || 
              !client.phone_number ||
              isNaN(client.age) ||
              !client.profession
            );

            if (invalidClients.length > 0) {
              throw new Error(`Found ${invalidClients.length} invalid records. Please check your CSV format.`);
            }

            await api.bulkContacts(parsedClients);

            await fetchClients();
            setUploadError('Clients imported successfully!');
          } catch (err: any) {
            setUploadError(err.message);
          }
        },
        error: (error: any) => {
          setUploadError(`Error parsing CSV: ${error.message}`);
        }
      });
    } catch (err: any) {
      setUploadError(err.message);
    } finally {
      setIsUploading(false);
    }
  }, []);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: {
      'text/csv': ['.csv']
    },
    multiple: false
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    try {
      const newClient = {
        first_name: formData.firstName,
        last_name: formData.lastName,
        phone_number: formData.phoneNumber,
        age: parseInt(formData.age),
        profession: formData.profession,
        status: 'Active'
      };

      await api.createContact(newClient);

      await fetchClients();
      setIsAddingClient(false);
      setFormData({
        firstName: '',
        lastName: '',
        phoneNumber: '',
        age: '',
        profession: ''
      });
    } catch (err: any) {
      console.error('Error adding client:', err);
    }
  };

  const handleDelete = async (id: string) => {
    if (window.confirm('Are you sure you want to delete this client?')) {
      try {
        await api.deleteContact(id);
        await fetchClients();
      } catch (err: any) {
        console.error('Error deleting client:', err);
      }
    }
  };

  const handleEdit = (client: Client) => {
    setFormData({
      firstName: client.first_name,
      lastName: client.last_name,
      phoneNumber: client.phone_number,
      age: client.age.toString(),
      profession: client.profession
    });
    setIsAddingClient(true);
  };

  return (
    <div className="flex-1 flex flex-col">
      <div className="p-6">
        <div className="flex justify-between items-center mb-6">
          <div>
            <h1 className="text-2xl font-bold text-white">Client Database</h1>
            <p className="mt-1 text-sm text-slate-400">Manage your client information</p>
          </div>
          <div className="flex space-x-4">
            <div {...getRootProps()} className="relative">
              <input {...getInputProps()} />
              <button
                className={`flex items-center px-4 py-2 ${
                  isDragActive ? 'bg-indigo-400' : 'bg-gradient-to-r from-indigo-500 to-violet-500 shadow-lg shadow-indigo-500/30'
                } text-white rounded-lg hover:from-indigo-400 hover:to-violet-400`}
              >
                <Upload className="h-5 w-5 mr-2" />
                Import CSV
              </button>
            </div>
            <button
              onClick={() => setIsAddingClient(true)}
              className="flex items-center px-4 py-2 bg-gradient-to-r from-indigo-500 to-violet-500 shadow-lg shadow-indigo-500/30 text-white rounded-lg hover:from-indigo-400 hover:to-violet-400"
            >
              <Plus className="h-5 w-5 mr-2" />
              Add New Client
            </button>
          </div>
        </div>

        {uploadError && (
          <div className={`mb-4 p-4 rounded-lg ${
            uploadError.includes('successfully') 
              ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-400/30'
              : 'bg-rose-500/10 text-rose-300 border border-rose-400/30'
          }`}>
            <div className="flex items-center">
              <AlertCircle className="h-5 w-5 mr-2" />
              <span>{uploadError}</span>
            </div>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-hidden">
        <div className="h-full flex flex-col glass-card">
          <div className="p-4 border-b border-white/10">
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <Search className="h-5 w-5 text-slate-500" />
              </div>
              <input
                type="text"
                placeholder="Search clients..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="block w-full pl-10 pr-3 py-2 border border-white/15 rounded-xl leading-5 bg-white/[0.06] text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-400/60 sm:text-sm"
              />
            </div>
          </div>

          <div className="flex-1 overflow-auto">
            <table className="min-w-full divide-y divide-white/[0.07]">
              <thead className="bg-white/[0.04] sticky top-0">
                <tr>
                  <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">Name</th>
                  <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">Phone Number</th>
                  <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">Age</th>
                  <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">Profession</th>
                  <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">Status</th>
                  <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.07]">
                {filteredClients.map((client) => (
                  <tr key={client.id} className="hover:bg-white/5">
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="text-sm font-medium text-white">
                        {client.first_name} {client.last_name}
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="text-sm text-slate-400">{client.phone_number}</div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="text-sm text-slate-400">{client.age}</div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="text-sm text-slate-400">{client.profession}</div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-emerald-500/15 text-emerald-300">
                        {client.status}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-400">
                      <div className="flex space-x-2">
                        <button 
                          onClick={() => handleEdit(client)}
                          className="text-indigo-300 hover:text-indigo-200"
                        >
                          <Edit2 className="h-4 w-4" />
                        </button>
                        <button 
                          onClick={() => handleDelete(client.id)}
                          className="text-rose-400 hover:text-rose-300"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {isAddingClient && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="glass-modal p-6 w-full max-w-md">
            <h2 className="text-xl font-semibold mb-4">Add New Client</h2>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-200">First Name</label>
                <input
                  type="text"
                  required
                  value={formData.firstName}
                  onChange={(e) => setFormData({ ...formData, firstName: e.target.value })}
                  className="mt-1 block w-full input-glass sm:text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-200">Last Name</label>
                <input
                  type="text"
                  required
                  value={formData.lastName}
                  onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                  className="mt-1 block w-full input-glass sm:text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-200">Phone Number</label>
                <input
                  type="tel"
                  required
                  value={formData.phoneNumber}
                  onChange={(e) => setFormData({ ...formData, phoneNumber: e.target.value })}
                  className="mt-1 block w-full input-glass sm:text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-200">Age</label>
                <input
                  type="number"
                  required
                  value={formData.age}
                  onChange={(e) => setFormData({ ...formData, age: e.target.value })}
                  className="mt-1 block w-full input-glass sm:text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-200">Profession</label>
                <input
                  type="text"
                  required
                  value={formData.profession}
                  onChange={(e) => setFormData({ ...formData, profession: e.target.value })}
                  className="mt-1 block w-full input-glass sm:text-sm"
                />
              </div>
              <div className="flex justify-end space-x-3 mt-6">
                <button
                  type="button"
                  onClick={() => setIsAddingClient(false)}
                  className="px-4 py-2 border border-white/15 rounded-md text-slate-200 hover:bg-white/5"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-gradient-to-r from-indigo-500 to-violet-500 shadow-lg shadow-indigo-500/30 text-white rounded-md hover:from-indigo-400 hover:to-violet-400"
                >
                  Save Client
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default ClientDatabase;