import { useEffect, useState } from 'react';
import { api } from '../lib/api';

/**
 * Plan capability flags, mirrored from the backend `plan_service` feature
 * catalog (returned inside `/api/usage`). Used to gate UI client-side; the
 * backend remains the real enforcement point.
 */
export interface PlanFeatures {
  calls: 'own_number' | 'any';
  campaigns: boolean;
  agent_studio: boolean;
  ai_builder: boolean;
  team_seats: number | null; // null = unlimited
}

export function useFeatures() {
  const [features, setFeatures] = useState<PlanFeatures | null>(null);
  const [usage, setUsage] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    api
      .getUsage()
      .then((res: any) => {
        if (!alive) return;
        // /api/usage wraps the report: { success, usage: {...} }.
        const report = res?.usage ?? null;
        setUsage(report);
        setFeatures((report?.features as PlanFeatures) ?? null);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  return { features, usage, loading };
}

export default useFeatures;
