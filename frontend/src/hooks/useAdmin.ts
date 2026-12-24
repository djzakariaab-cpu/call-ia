import { useUser } from '../contexts/UserContext';

// superadmin is the owner tier: everything an admin can do + role management.
export const useAdmin = () => {
  const { user } = useUser();
  return user?.role === 'admin' || user?.role === 'superadmin';
};

export const useSuperAdmin = () => {
  const { user } = useUser();
  return user?.role === 'superadmin';
};

export const useRole = () => {
  const { user } = useUser();
  return user?.role || 'client';
};
