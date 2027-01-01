import { useCallback, useEffect, useRef, useState } from 'react';
import type { Overview, PartySettings } from '../shared/party.ts';

const EVERY_MS = 5000;
async function errorText(res: Response) {
  return ((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? 'Something went wrong. Please try again.';
}

const PARTIES = '/api/organizer/parties';

/** All parties and what's happening, kept up to date while the page is showing. */
export function useOverview() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [offline, setOffline] = useState(false);
  const latest = useRef(0); // ignores answers that were overtaken by a newer question
  const refresh = useCallback(async () => {
    const turn = ++latest.current;
    const res = await fetch(PARTIES).catch(() => null);
    const data = res?.ok ? await res.json().catch(() => null) as Overview | null : null;
    if (turn !== latest.current) return;
    setOffline(!data);
    if (data) setOverview(data);
  }, []);
  useEffect(() => {
    refresh();
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [refresh]);
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) refresh(); }, EVERY_MS);
    return () => clearInterval(timer);
  }, [refresh]);
  return { overview, offline, refresh };
}

/** Resolves with the answer, or throws an Error that can be shown as it is. */
async function call<T = void>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try { res = await fetch(PARTIES + path, { method, body: body === undefined ? undefined : JSON.stringify(body) }); } catch { throw new Error('Can’t reach the server. Check your connection.'); }
  if (!res.ok) throw new Error(await errorText(res));
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export const createParty = (settings: PartySettings, open: boolean) => call<{ code: string }>('POST', '', { ...settings, open });
export const editParty = (code: string, settings: PartySettings) => call('PUT', `/${code}`, settings);
export const setPartyOpen = (code: string, open: boolean) => call('POST', `/${code}/${open ? 'open' : 'close'}`);
export const deleteParty = (code: string, name: string) => call('DELETE', `/${code}`, { name });
