import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from './api';

// Small data hook: loading / error / data / reload. Errors are shown, never replaced with fake data.
export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(path));
  const load = useCallback(async () => {
    if (!path) return;
    setLoading(true); setError(null);
    try { setData(await api<T>(path)); } catch (e) { setError(e instanceof ApiError ? `Request failed (${e.status})` : 'Network error'); } finally { setLoading(false); }
  }, [path]);
  useEffect(() => { void load(); }, [load]);
  return { data, error, loading, reload: load };
}
