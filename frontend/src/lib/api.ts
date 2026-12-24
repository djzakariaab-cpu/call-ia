// Backend API client (replaces Supabase).
// Talks to the Flask backend; attaches the auth token from localStorage.

// API base: explicit env var wins; on the Vite dev server (ports 517x) talk to
// the local backend; anywhere else (Flask-served build, tunnels) use the same
// origin so the app works on any public URL without rebuilding.
const isViteDev =
  window.location.hostname === 'localhost' && window.location.port !== '5000';
const API_URL = import.meta.env.VITE_API_URL || (isViteDev ? 'http://localhost:5000' : '');
const TOKEN_KEY = 'auth_token';

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (t: string) => localStorage.setItem(TOKEN_KEY, t);
export const clearToken = () => localStorage.removeItem(TOKEN_KEY);

// Recordings need the login token, which must stay out of URLs (they end up in
// logs and history), so audio is fetched with the header and played as a blob.
export async function fetchRecording(url: string, signal?: AbortSignal): Promise<Blob> {
  const token = getToken();
  const res = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    signal,
  });
  if (!res.ok) throw new Error(`Recording not available (${res.status})`);
  return res.blob();
}

async function request(path: string, options: RequestInit = {}) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  const token = getToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(`${API_URL}${path}`, { ...options, headers });
  let data: any = {};
  try {
    data = await res.json();
  } catch {
    /* non-JSON response */
  }

  if (res.status === 401) {
    clearToken();
  }
  if (!res.ok || data?.success === false) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  // --- Auth ---
  register: (
    email: string,
    password: string,
    name?: string,
    plan?: string,
    phone?: string,
    captchaToken?: string,
  ) =>
    request('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password, name, plan, phone, captchaToken }),
    }),
  signupConfig: () =>
    request('/api/auth/signup-config') as Promise<{ turnstile_site_key: string; sms_regions: string[] }>,
  login: (email: string, password: string) =>
    request('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  me: () => request('/api/auth/me'),
  updateMe: (data: { name?: string; avatar?: string }) =>
    request('/api/auth/me', { method: 'PUT', body: JSON.stringify(data) }),
  changePassword: async (currentPassword: string, newPassword: string) => {
    const res = await request('/api/auth/password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    // Changing the password revokes other sessions; keep this one alive.
    if (res.token) setToken(res.token);
    return res;
  },
  logoutAll: () => request('/api/auth/logout-all', { method: 'POST' }),
  forgot: (email: string) =>
    request('/api/auth/forgot', { method: 'POST', body: JSON.stringify({ email }) }),
  resetPassword: (token: string, password: string) =>
    request('/api/auth/reset', { method: 'POST', body: JSON.stringify({ token, password }) }),
  verifyEmail: (code: string) =>
    request('/api/auth/verify-email', { method: 'POST', body: JSON.stringify({ code }) }),
  resendVerification: () =>
    request('/api/auth/resend-verification', { method: 'POST' }),
  sendPhoneCode: (phoneNumber?: string) =>
    request('/api/auth/send-phone-code', {
      method: 'POST',
      body: JSON.stringify({ phoneNumber }),
    }),
  verifyPhone: (code: string) =>
    request('/api/auth/verify-phone', { method: 'POST', body: JSON.stringify({ code }) }),

  // --- Notifications (dismiss / clear) ---
  dismissNotification: (id: string) =>
    request(`/api/notifications/${encodeURIComponent(id)}/dismiss`, { method: 'POST' }),
  clearNotifications: () => request('/api/notifications/clear', { method: 'POST' }),

  // --- Organization (team) ---
  getOrg: () => request('/api/org'),
  updateOrg: (name: string) =>
    request('/api/org', { method: 'PATCH', body: JSON.stringify({ name }) }),
  listMembers: () => request('/api/org/members'),
  setMemberRole: (userId: string, orgRole: string) =>
    request(`/api/org/members/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify({ org_role: orgRole }),
    }),
  removeMember: (userId: string) =>
    request(`/api/org/members/${userId}`, { method: 'DELETE' }),
  listInvites: () => request('/api/org/invites'),
  createInvite: (email: string, orgRole: string) =>
    request('/api/org/invites', {
      method: 'POST',
      body: JSON.stringify({ email, org_role: orgRole }),
    }),
  revokeInvite: (id: string) => request(`/api/org/invites/${id}`, { method: 'DELETE' }),
  // Public (no auth) — used by the accept-invite page.
  previewInvite: (token: string) => request(`/api/org/invites/${token}/preview`),
  acceptInvite: (token: string, name: string, password: string, phone?: string) =>
    request(`/api/org/invites/${token}/accept`, {
      method: 'POST',
      body: JSON.stringify({ name, password, phone }),
    }),

  // --- Contacts ---
  listContacts: () => request('/api/contacts'),
  createContact: (contact: any) =>
    request('/api/contacts', { method: 'POST', body: JSON.stringify(contact) }),
  updateContact: (id: string, contact: any) =>
    request(`/api/contacts/${id}`, { method: 'PUT', body: JSON.stringify(contact) }),
  deleteContact: (id: string) => request(`/api/contacts/${id}`, { method: 'DELETE' }),
  bulkContacts: (contacts: any[]) =>
    request('/api/contacts/bulk', { method: 'POST', body: JSON.stringify({ contacts }) }),

  // --- Agents ---
  listAgents: (activeOnly = false) =>
    request(`/api/agents${activeOnly ? '?active=true' : ''}`),
  createAgent: (agent: any) =>
    request('/api/agents', { method: 'POST', body: JSON.stringify(agent) }),
  updateAgent: (id: string, agent: any) =>
    request(`/api/agents/${id}`, { method: 'PUT', body: JSON.stringify(agent) }),
  toggleAgent: (id: string) => request(`/api/agents/${id}/toggle`, { method: 'POST' }),
  deleteAgent: (id: string) => request(`/api/agents/${id}`, { method: 'DELETE' }),

  // --- ElevenLabs agents (the real agents that run calls) ---
  listElevenLabsAgents: () => request('/api/elevenlabs-agents'),

  // --- Agent Studio (create / fine-tune real agents, admin) ---
  listAgentsDetailed: () => request('/api/elevenlabs/agents'),
  duplicateElevenLabsAgent: (id: string) =>
    request(`/api/elevenlabs/agents/${id}/duplicate`, { method: 'POST' }),
  listVoices: () => request('/api/elevenlabs/voices'),
  // Clone a voice from audio samples (multipart — bypasses the JSON helper).
  cloneVoice: async (name: string, files: File[], consent: boolean, description?: string) => {
    const fd = new FormData();
    fd.append('name', name);
    fd.append('consent', consent ? 'true' : 'false');
    if (description) fd.append('description', description);
    files.forEach((f) => fd.append('files', f));
    const token = getToken();
    const res = await fetch(`${API_URL}/api/elevenlabs/voices/clone`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: fd,
    });
    let data: any = {};
    try {
      data = await res.json();
    } catch {
      /* non-JSON */
    }
    if (!res.ok || data?.success === false) {
      throw new Error(data?.error || `Clone failed (${res.status})`);
    }
    return data;
  },
  deleteVoice: (voiceId: string) =>
    request(`/api/elevenlabs/voices/${voiceId}`, { method: 'DELETE' }),
  listLlms: () => request('/api/elevenlabs/llms'),
  getElevenLabsAgent: (id: string) => request(`/api/elevenlabs/agents/${id}`),
  // AI builder: describe an agent in plain language; it's generated/fine-tuned
  // by Claude and applied to the live ElevenLabs agent immediately.
  aiStatus: () => request('/api/elevenlabs/ai-status'),
  aiBuildAgent: (body: { description: string; agent_id?: string }) =>
    request('/api/elevenlabs/agents/ai-build', { method: 'POST', body: JSON.stringify(body) }),
  createElevenLabsAgent: (fields: any) =>
    request('/api/elevenlabs/agents', { method: 'POST', body: JSON.stringify(fields) }),
  updateElevenLabsAgent: (id: string, fields: any) =>
    request(`/api/elevenlabs/agents/${id}`, { method: 'PATCH', body: JSON.stringify(fields) }),
  deleteElevenLabsAgent: (id: string) =>
    request(`/api/elevenlabs/agents/${id}`, { method: 'DELETE' }),
  setAgentMode: (id: string, mode: 'inbound' | 'outbound' | 'both') =>
    request(`/api/elevenlabs/agents/${id}/mode`, { method: 'POST', body: JSON.stringify({ mode }) }),
  // Rehearse a call against the agent without dialing anyone.
  simulateAgent: (
    id: string,
    body: { persona: string; first_message?: string; language?: string; contact_name?: string },
  ) => request(`/api/elevenlabs/agents/${id}/simulate`, { method: 'POST', body: JSON.stringify(body) }),

  // --- Agent knowledge base ---
  listAgentKnowledge: (id: string) => request(`/api/elevenlabs/agents/${id}/knowledge`),
  addAgentKnowledge: (id: string, doc: { name: string; text?: string; url?: string }) =>
    request(`/api/elevenlabs/agents/${id}/knowledge`, {
      method: 'POST',
      body: JSON.stringify(doc),
    }),
  // File upload (PDF/docx/txt…) — multipart, so it bypasses the JSON `request`
  // helper (the browser must set the multipart boundary itself).
  addAgentKnowledgeFile: async (
    id: string,
    file: File,
    name: string,
    useRag = true,
  ) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('name', name || file.name);
    fd.append('use_rag', useRag ? 'true' : 'false');
    const token = getToken();
    const res = await fetch(`${API_URL}/api/elevenlabs/agents/${id}/knowledge/file`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: fd,
    });
    let data: any = {};
    try {
      data = await res.json();
    } catch {
      /* non-JSON */
    }
    if (!res.ok || data?.success === false) {
      throw new Error(data?.error || `Upload failed (${res.status})`);
    }
    return data;
  },
  removeAgentKnowledge: (id: string, docId: string) =>
    request(`/api/elevenlabs/agents/${id}/knowledge/${docId}`, { method: 'DELETE' }),

  // --- Agent pronunciation (say brand names/terms correctly) ---
  listAgentPronunciations: (id: string) =>
    request(`/api/elevenlabs/agents/${id}/pronunciations`),
  addAgentPronunciation: (id: string, word: string, alias: string) =>
    request(`/api/elevenlabs/agents/${id}/pronunciations`, {
      method: 'POST',
      body: JSON.stringify({ word, alias }),
    }),
  removeAgentPronunciation: (id: string, word: string) =>
    request(`/api/elevenlabs/agents/${id}/pronunciations?word=${encodeURIComponent(word)}`, {
      method: 'DELETE',
    }),

  // --- Conversations (inbound + outbound, from ElevenLabs) ---
  listConversations: (direction?: string, enrich = false) => {
    const params = new URLSearchParams();
    if (direction) params.set('direction', direction);
    if (enrich) params.set('enrich', 'true');
    const qs = params.toString();
    return request(`/api/conversations${qs ? `?${qs}` : ''}`);
  },
  conversationAudioUrl: (conversationId: string) =>
    `${API_URL}/api/conversations/${encodeURIComponent(conversationId)}/audio`,
  getConversationTranscript: (conversationId: string) =>
    request(`/api/conversations/${conversationId}/transcript`),

  // --- Analytics ---
  analyticsSummary: (days = 7) => request(`/api/analytics/summary?days=${days}`),

  // --- Plan usage (minute metering) ---
  getUsage: () => request('/api/usage'),

  // --- Leads (captured from calls) ---
  listLeads: () => request('/api/leads'),
  getLead: (id: string) => request(`/api/leads/${id}`),
  updateLead: (id: string, data: { status?: string; assigned_to?: string | null }) =>
    request(`/api/leads/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteLead: (id: string) => request(`/api/leads/${id}`, { method: 'DELETE' }),
  clearLeads: (statuses?: string[]) =>
    request('/api/leads/clear', {
      method: 'POST',
      body: JSON.stringify(statuses ? { statuses } : {}),
    }),

  // --- Reception (inbound appointments) ---
  getReceptionSettings: () => request('/api/reception/settings'),
  updateReceptionSettings: (data: any) =>
    request('/api/reception/settings', { method: 'PUT', body: JSON.stringify(data) }),
  listServices: (activeOnly = false) =>
    request(`/api/reception/services${activeOnly ? '?active=1' : ''}`),
  createService: (data: any) =>
    request('/api/reception/services', { method: 'POST', body: JSON.stringify(data) }),
  updateService: (id: string, data: any) =>
    request(`/api/reception/services/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteService: (id: string) =>
    request(`/api/reception/services/${id}`, { method: 'DELETE' }),
  getAvailability: (serviceId: string, date: string) =>
    request(`/api/reception/availability?service_id=${serviceId}&date=${date}`),
  listAppointments: (fromTs?: number, toTs?: number) => {
    const p = new URLSearchParams();
    if (fromTs != null) p.set('from', String(fromTs));
    if (toTs != null) p.set('to', String(toTs));
    const qs = p.toString();
    return request(`/api/reception/appointments${qs ? `?${qs}` : ''}`);
  },
  createAppointment: (data: any) =>
    request('/api/reception/appointments', { method: 'POST', body: JSON.stringify(data) }),
  updateAppointment: (id: string, data: any) =>
    request(`/api/reception/appointments/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  googleConnectUrl: () => request('/api/reception/google/connect'),
  googleDisconnect: () => request('/api/reception/google/disconnect', { method: 'POST' }),

  // --- Restaurant (inbound reservations + orders) ---
  getRestaurantSettings: () => request('/api/restaurant/settings'),
  updateRestaurantSettings: (data: any) =>
    request('/api/restaurant/settings', { method: 'PUT', body: JSON.stringify(data) }),
  listMenu: () => request('/api/restaurant/menu'),
  createMenuItem: (data: any) =>
    request('/api/restaurant/menu', { method: 'POST', body: JSON.stringify(data) }),
  updateMenuItem: (id: string, data: any) =>
    request(`/api/restaurant/menu/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteMenuItem: (id: string) =>
    request(`/api/restaurant/menu/${id}`, { method: 'DELETE' }),
  getRestaurantAvailability: (date: string, partySize: number) =>
    request(`/api/restaurant/availability?date=${date}&party_size=${partySize}`),
  listReservations: (fromTs?: number, toTs?: number) => {
    const p = new URLSearchParams();
    if (fromTs != null) p.set('from', String(fromTs));
    if (toTs != null) p.set('to', String(toTs));
    const qs = p.toString();
    return request(`/api/restaurant/reservations${qs ? `?${qs}` : ''}`);
  },
  createReservation: (data: any) =>
    request('/api/restaurant/reservations', { method: 'POST', body: JSON.stringify(data) }),
  updateReservation: (id: string, data: any) =>
    request(`/api/restaurant/reservations/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  listOrders: () => request('/api/restaurant/orders'),
  updateOrder: (id: string, data: any) =>
    request(`/api/restaurant/orders/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),

  // --- Global search & notifications ---
  search: (q: string) => request(`/api/search?q=${encodeURIComponent(q)}`),
  getNotifications: () => request('/api/notifications'),

  // --- Calls ---
  makeCall: (phoneNumber: string, contactName?: string, agentId?: string) =>
    request('/api/make-call', {
      method: 'POST',
      body: JSON.stringify({ phoneNumber, contactName, agentId }),
    }),
  hangupCall: (sessionId: string) =>
    request(`/api/calls/${sessionId}/hangup`, { method: 'POST' }),
  listSessions: () => request('/api/sessions'),
  getSession: (id: string) => request(`/api/sessions/${id}`),
  audioUrl: (id: string) => `${API_URL}/api/sessions/${encodeURIComponent(id)}/audio`,
  getTranscript: (id: string) => request(`/api/sessions/${id}/transcript`),

  // --- Campaigns (bulk calling) ---
  listCampaigns: () => request('/api/campaigns'),
  getCampaign: (id: string) => request(`/api/campaigns/${id}`),
  createCampaign: (campaign: {
    name: string;
    agentId?: string;
    contactIds?: string[];
    allContacts?: boolean;
    maxConcurrent?: number;
    maxAttempts?: number;
    retryDelaySecs?: number;
    scheduledAt?: string | number;
  }) => request('/api/campaigns', { method: 'POST', body: JSON.stringify(campaign) }),
  startCampaign: (id: string) => request(`/api/campaigns/${id}/start`, { method: 'POST' }),
  pauseCampaign: (id: string) => request(`/api/campaigns/${id}/pause`, { method: 'POST' }),
  cancelCampaign: (id: string) => request(`/api/campaigns/${id}/cancel`, { method: 'POST' }),
  deleteCampaign: (id: string) => request(`/api/campaigns/${id}`, { method: 'DELETE' }),

  // --- Scheduled calls (fired automatically by the backend) ---
  listScheduledCalls: () => request('/api/scheduled-calls'),
  createScheduledCall: (call: {
    phoneNumber: string;
    scheduledAt: string | number;
    contactName?: string;
    agentId?: string;
    contactId?: string;
  }) => request('/api/scheduled-calls', { method: 'POST', body: JSON.stringify(call) }),
  cancelScheduledCall: (id: string) => request(`/api/scheduled-calls/${id}`, { method: 'DELETE' }),

  // --- Contact sales ---
  contactSales: (data: {
    name: string;
    email: string;
    company?: string;
    phone?: string;
    message: string;
    plan?: string;
  }) => request('/api/sales-requests', { method: 'POST', body: JSON.stringify(data) }),
  listSalesRequests: () => request('/api/admin/sales-requests'),
  setSalesRequestStatus: (id: string, status: 'new' | 'contacted' | 'closed') =>
    request(`/api/admin/sales-requests/${id}/status`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    }),
  deleteSalesRequest: (id: string) =>
    request(`/api/admin/sales-requests/${id}`, { method: 'DELETE' }),

  // --- Admin ---
  listUsers: () => request('/api/admin/users'),
  deleteUser: (userId: string) =>
    request(`/api/admin/users/${userId}`, { method: 'DELETE' }),
  promote: (email: string) =>
    request('/api/admin/promote', { method: 'POST', body: JSON.stringify({ email }) }),
  setUserRole: (userId: string, role: 'admin' | 'client') =>
    request(`/api/admin/users/${userId}/role`, {
      method: 'POST',
      body: JSON.stringify({ role }),
    }),
  setUserPlan: (userId: string, plan: string) =>
    request(`/api/admin/users/${userId}/plan`, {
      method: 'POST',
      body: JSON.stringify({ plan }),
    }),
  setUserSuspended: (userId: string, suspended: boolean) =>
    request(`/api/admin/users/${userId}/suspend`, {
      method: 'POST',
      body: JSON.stringify({ suspended }),
    }),
  setUserInbound: (userId: string, enabled: boolean) =>
    request(`/api/admin/users/${userId}/inbound`, {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    }),
};

export default api;
