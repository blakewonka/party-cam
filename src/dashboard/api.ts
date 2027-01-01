import { useCallback, useEffect, useRef, useState } from 'react';
import type { HostItem } from '../shared/media.ts';
import type { PartyInfo } from '../shared/party.ts';

const EVERY_MS = 4000;

export const hostApi = (code: string) => `/api/host/${code}`;

/** Everything guests have shared at one party, kept up to date while the page is showing. */
export function useMedia(code: string) {
  const [unknown, setUnknown] = useState(false);
  const [items, setItems] = useState<HostItem[] | null>(null);
  const [party, setParty] = useState<PartyInfo | null>(null);
  const [offline, setOffline] = useState(false);
  const revision = useRef('');
  const latest = useRef(0); // ignores answers that were overtaken by a newer question

  const refresh = useCallback(async () => {
    const turn = ++latest.current;
    try {
      const res = await fetch(`${hostApi(code)}/media?since=${revision.current}`);
      if (turn !== latest.current) return;
      setOffline(!res.ok && res.status !== 410);
      setUnknown(res.status === 410); // never existed, or was deleted
      if (res.status !== 200) return;
      const data = await res.json() as { revision: number; party: PartyInfo; items: HostItem[] };
      if (turn !== latest.current) return;
      revision.current = String(data.revision);
      setParty(data.party);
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
    const timer = setInterval(() => { if (!document.hidden) refresh(); }, EVERY_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  /** Resolves true if it is gone. */
  const remove = async (id: string) => {
    const res = await fetch(`${hostApi(code)}/media/${id}`, { method: 'DELETE' }).catch(() => null);
    const gone = !!res && (res.ok || res.status === 404);
    if (gone) setItems((old) => old?.filter((item) => item.id !== id) ?? null);
    refresh();
    return gone;
  };
  return { code, unknown, party, items, offline, remove };
}
