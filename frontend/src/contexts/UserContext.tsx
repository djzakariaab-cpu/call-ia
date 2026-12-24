import React, { createContext, useContext, useEffect, useState } from 'react';
import { api, getToken, setToken, clearToken } from '../lib/api';

interface User {
  id: string;
  name: string;
  email: string;
  role: string;
  orgId?: string;
  orgRole?: string;
  plan?: string;
  avatar?: string;
  emailVerified: boolean;
  phoneVerified: boolean;
  phone?: string;
  trialStartDate?: Date;
  trialEndDate?: Date;
}

interface UserContextType {
  user: User | null;
  loading: boolean;
  setUser: (user: User | null) => void;
  login: (email: string, password: string) => Promise<void>;
  register: (
    email: string,
    password: string,
    name: string,
    plan?: string,
    phone?: string,
      captchaToken?: string,
) => Promise<void>;
  logout: () => void;
  refreshUser: () => Promise<void>;
  getRemainingTrialDays: () => number;
}

const UserContext = createContext<UserContextType>({
  user: null,
  loading: true,
  setUser: () => {},
  login: async () => {},
  register: async () => {},
  logout: () => {},
  refreshUser: async () => {},
  getRemainingTrialDays: () => 0,
});

export const useUser = () => useContext(UserContext);

// Map a backend user record onto the context's User shape.
const mapUser = (u: any): User => ({
  id: u.id,
  name: u.name || u.email,
  email: u.email,
  role: u.role,
  orgId: u.org_id,
  orgRole: u.org_role,
  plan: u.plan,
  avatar: u.avatar,
  // Default to true so older backends (no field) don't lock anyone out.
  emailVerified: u.email_verified ?? true,
  phoneVerified: u.phone_verified ?? true,
  phone: u.phone_number || undefined,
  trialStartDate: u.trial_start_date ? new Date(u.trial_start_date * 1000) : undefined,
  trialEndDate: u.trial_end_date ? new Date(u.trial_end_date * 1000) : undefined,
});

export const UserProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  // Rehydrate the session from a stored token on load.
  useEffect(() => {
    const token = getToken();
    if (!token) {
      setLoading(false);
      return;
    }
    api
      .me()
      .then((res) => setUser(mapUser(res.user)))
      .catch(() => clearToken())
      .finally(() => setLoading(false));
  }, []);

  const login = async (email: string, password: string) => {
    const res = await api.login(email, password);
    setToken(res.token);
    setUser(mapUser(res.user));
  };

  const register = async (
    email: string,
    password: string,
    name: string,
    plan?: string,
    phone?: string,
    captchaToken?: string,
  ) => {
    const res = await api.register(email, password, name, plan, phone, captchaToken);
    setToken(res.token);
    setUser(mapUser(res.user));
  };

  const logout = () => {
    clearToken();
    setUser(null);
  };

  // Re-fetch the current user (e.g. after email verification flips a flag).
  const refreshUser = async () => {
    const res = await api.me();
    setUser(mapUser(res.user));
  };

  const getRemainingTrialDays = () => {
    if (!user?.trialEndDate || user.plan !== 'Free Trial') {
      return 0;
    }
    const diffTime = new Date(user.trialEndDate).getTime() - Date.now();
    return Math.max(0, Math.ceil(diffTime / (1000 * 60 * 60 * 24)));
  };

  return (
    <UserContext.Provider
      value={{ user, loading, setUser, login, register, logout, refreshUser, getRemainingTrialDays }}
    >
      {children}
    </UserContext.Provider>
  );
};
