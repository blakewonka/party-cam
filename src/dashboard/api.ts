import { useCallback, useEffect, useRef, useState } from 'react';
import type { HostItem } from '../shared/media.ts';
import type { PartyInfo } from '../shared/party.ts';

const EVERY_MS = 4000;

export const hostApi = (code: string) => `/api/host/${code}`;

export type Access = 'checking' | 'out' | 'in';

/** Everything guests have shared at one party, kept up to date while the page is showing. */
export function useMedia(code: string) {
  const [access, setAccess] = useState<Access>('checking');
  const [items, setItems] = useState<HostItem[] | null>(null);
  const [party, setParty] = useState<PartyInfo | null>(null);
  const [organizer, setOrganizer] = useState(false);
  const [offline, setOffline] = useState(false);
  const revision = useRef('');
  const latest = useRef(0); // ignores answers that were overtaken by a newer question

  const refresh = useCallback(async () => {
    const turn = ++latest.current;
    try {
      const res = await fetch(`${hostApi(code)}/media?since=${revision.current}`);
      if (turn !== latest.current) return;
      setOffline(!res.ok && res.status !== 401);
      if (res.status === 401) { revision.current = ''; setItems(null); setAccess('out'); return; }
      if (res.ok) setAccess('in');
      if (res.status !== 200) return;
      const data = await res.json() as { revision: number; party: PartyInfo; organizer: boolean; items: HostItem[] };
      if (turn !== latest.current) return;
      revision.current = String(data.revision);
      setParty(data.party);
      setOrganizer(data.organizer);
      setItems(data.items);
    } catch {
      if (turn === latest.current) setOffline(true);
    }
  }, [code]);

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
    const res = await fetch(`${hostApi(code)}/media/${id}`, { method: 'DELETE' }).catch(() => null);
    const gone = !!res && (res.ok || res.status === 404);
    if (gone) setItems((old) => old?.filter((item) => item.id !== id) ?? null);
    refresh();
    return gone;
  };
  return { code, access, party, organizer, items, offline, refresh, remove };
}
