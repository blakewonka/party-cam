import { useCallback, useEffect, useRef, useState } from 'react';
import type { HostItem } from '../shared/media.ts';

const EVERY_MS = 4000;

export const fileUrl = (id: string) => `/api/host/media/${id}/file`;
export const thumbUrl = (id: string) => `/api/host/media/${id}/thumb`;

async function message(res: Response) {
  return ((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? 'Something went wrong. Please try again.';
}

/** Resolves to what went wrong, or null once logged in. */
export async function login(password: string) {
  try {
    const res = await fetch('/api/host/login', { method: 'POST', body: JSON.stringify({ password }) });
    return res.ok ? null : await message(res);
  } catch { return 'Can’t reach the server. Check your connection.'; }
}
export const logout = () => fetch('/api/host/logout', { method: 'POST' });

export type Access = 'checking' | 'out' | 'in';

/** Everything guests have shared, kept up to date while the page is showing. */
export function useMedia() {
  const [access, setAccess] = useState<Access>('checking');
  const [items, setItems] = useState<HostItem[] | null>(null);
  const [offline, setOffline] = useState(false);
  const revision = useRef('');
  const latest = useRef(0); // ignores answers that were overtaken by a newer question

  const refresh = useCallback(async () => {
    const turn = ++latest.current;
    try {
      const res = await fetch(`/api/host/media?since=${revision.current}`);
      if (turn !== latest.current) return;
      setOffline(!res.ok && res.status !== 401);
      if (res.status === 401) { revision.current = ''; setItems(null); setAccess('out'); return; }
      if (res.ok) setAccess('in');
      if (res.status !== 200) return;
      const data = await res.json() as { revision: number; items: HostItem[] };
      if (turn !== latest.current) return;
      revision.current = String(data.revision);
      setItems(data.items);
    } catch {
      if (turn === latest.current) setOffline(true);
    }
  }, []);

  useEffect(() => {
    refresh();
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [refresh]);
  useEffect(() => {
    if (access === 'out') return;
    const timer = setInterval(() => { if (!document.hidden) refresh(); }, EVERY_MS);
    return () => clearInterval(timer);
  }, [access, refresh]);

  /** Resolves true if it is gone. */
  const remove = async (id: string) => {
    const res = await fetch(`/api/host/media/${id}`, { method: 'DELETE' }).catch(() => null);
    const gone = !!res && (res.ok || res.status === 404);
    if (gone) setItems((old) => old?.filter((item) => item.id !== id) ?? null);
    refresh();
    return gone;
  };
  return { access, items, offline, refresh, remove };
}
