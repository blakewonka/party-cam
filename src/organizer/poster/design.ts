// A party's design: loading, saving by itself, undo and redo.
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { PartyInfo } from '../../shared/party.ts';
import type { Poster } from '../../shared/poster.ts';
import { createState } from '../../ui/state.ts';
import { formatDate, partyPath } from '../../ui/party.tsx';
import type { Content } from '../../poster/layout.ts';
import { defaultPoster } from '../../poster/templates.ts';
import { loadPoster, savePoster } from '../api.ts';

export const contentFor = (party: PartyInfo): Content => ({
  party, date: formatDate(party.date), address: `${location.host}/camera`, link: location.origin + partyPath('camera', party.code),
});
export const imageUrlFor = (code: string) => (id: string) => `/api/organizer/parties/${code}/images/${id}`;

/** The latest known design of each party; null means it has none of its own. */
const designs = createState<ReadonlyMap<string, Poster | null>>(new Map());
const remember = (code: string, design: Poster | null) => designs.set(new Map(designs.get()).set(code, design));

/** For showing and printing. */
export function usePoster(party: PartyInfo) {
  const design = designs.use().get(party.code);
  useEffect(() => { if (!designs.get().has(party.code)) loadPoster(party.code).then((found) => { if (!designs.get().has(party.code)) remember(party.code, found); }).catch(() => {}); }, [party.code]);
  return useMemo(() => design ?? defaultPoster(party), [design, party.name, party.allowVideo]);
}

interface History { past: Poster[]; now: Poster; future: Poster[]; key: string; at: number }
type Step = { do: 'change'; to: Poster; key: string } | { do: 'undo' | 'redo' };
const STEPS = 100;

function step(h: History, s: Step): History {
  const at = Date.now();
  switch (s.do) {
    case 'undo': return h.past.length ? { past: h.past.slice(0, -1), now: h.past.at(-1)!, future: [h.now, ...h.future], key: '', at } : h;
    case 'redo': return h.future.length ? { past: [...h.past, h.now], now: h.future[0], future: h.future.slice(1), key: '', at } : h;
    case 'change': {
      // One drag, or typing in one field, is one step.
      const same = s.key !== '' && s.key === h.key && at - h.at < 1500;
      return { past: same ? h.past : [...h.past, h.now].slice(-STEPS), now: s.to, future: [], key: s.key, at };
    }
  }
}

export type Saving = 'saved' | 'saving' | 'failed';
/** `key` joins changes that belong together into one undo step; '' always starts a new one. */
export type Change = (to: Poster, key?: string) => void;

export function useEditor(party: PartyInfo, start: Poster) {
  const [history, dispatch] = useReducer(step, { past: [], now: start, future: [], key: '', at: 0 });
  const { now } = history, [saving, setSaving] = useState<Saving>('saved'), saved = useRef(now), latest = useRef(now);
  latest.current = now;

  useEffect(() => {
    if (now === saved.current) return;
    remember(party.code, now);
    setSaving('saving');
    let timer: ReturnType<typeof setTimeout>;
    const save = async () => {
      try {
        await savePoster(party.code, now);
        saved.current = now;
        if (latest.current === now) setSaving('saved');
      } catch {
        if (latest.current !== now) return;
        setSaving('failed');
        timer = setTimeout(save, 5000);
      }
    };
    timer = setTimeout(save, 600);
    return () => clearTimeout(timer);
  }, [now, party.code]);
  // Leaving before it was saved.
  useEffect(() => {
    const flush = () => { if (latest.current !== saved.current) { saved.current = latest.current; savePoster(party.code, latest.current, true).catch(() => {}); } };
    addEventListener('pagehide', flush);
    return () => { removeEventListener('pagehide', flush); flush(); };
  }, [party.code]);

  const change: Change = useCallback((to, key = '') => dispatch({ do: 'change', to, key }), []);
  return { poster: now, change, saving, undo: () => dispatch({ do: 'undo' }), redo: () => dispatch({ do: 'redo' }), canUndo: history.past.length > 0, canRedo: history.future.length > 0 };
}
