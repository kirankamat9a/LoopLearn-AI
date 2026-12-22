import type { SystemHealthResponse } from '@looplearn/shared';
import { useCallback, useEffect, useState } from 'react';
import { apiClient, ApiRequestError } from '../lib/apiClient';

export interface SystemHealthState {
  data: SystemHealthResponse | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

export function useSystemHealth(): SystemHealthState {
  const [data, setData] = useState<SystemHealthResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const health = await apiClient.getHealth();
      setData(health);
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setError(err.message);
      } else {
        setError('Unable to reach LoopLearn API server.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { data, loading, error, refresh };
}
