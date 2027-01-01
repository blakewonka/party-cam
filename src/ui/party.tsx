import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import { CODE_PATTERN, type PartyInfo } from '../shared/party.ts';
import { shake } from './motion.tsx';

type Page = 'camera' | 'host-dashboard';
/** The party in this page's address, like /camera/abcd2345. */
export const codeInAddress = () => { const code = location.pathname.split('/')[2] ?? ''; return CODE_PATTERN.test(code) ? code : null; };
export const partyPath = (page: Page, code: string) => `/${page}/${code}`;

export const formatDate = (date: string) => (date ? new Date(`${date}T00:00`).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '');

const EVERY_MS = 20_000;
const saved = (code: string) => { try { return JSON.parse(localStorage.getItem(`party-cam-party-${code}`)!) as PartyInfo | null; } catch { return null; } };

/**
 * What's known about a party, kept up to date. Without a connection the last known
 * details are used, so guests can keep taking photos.
 */
export function useParty(code: string) {
  const [party, setParty] = useState<PartyInfo | null>(() => saved(code));
  const [problem, setProblem] = useState<'unknown' | 'offline' | null>(null);
  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`/api/party/${code}`);
      if (res.status === 410) { setParty(null); setProblem('unknown'); localStorage.removeItem(`party-cam-party-${code}`); return; }
      if (!res.ok) throw new Error(res.statusText);
      const next = await res.json() as PartyInfo;
      setParty((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
      setProblem(null);
      localStorage.setItem(`party-cam-party-${code}`, JSON.stringify(next));
    } catch { setProblem((old) => (old === 'unknown' ? old : 'offline')); }
  }, [code]);
  useEffect(() => {
    refresh();
    const again = () => { if (!document.hidden) refresh(); };
    const timer = setInterval(again, EVERY_MS);
    addEventListener('online', again);
    document.addEventListener('visibilitychange', again);
    return () => { clearInterval(timer); removeEventListener('online', again); document.removeEventListener('visibilitychange', again); };
  }, [refresh]);
  return { party, problem };
}

/** For people who came without a party's link, or with a wrong one. */
export function CodeForm({ page, wrong = false }: { page: Page; wrong?: boolean }) {
  const [code, setCode] = useState('');
  const [invalid, setInvalid] = useState(wrong), field = useRef<HTMLDivElement>(null);
  return (
    <main className="min-h-dvh grid place-content-center px-5 bg-surface text-default">
      <form className="w-[min(100vw-40px,340px)] grid gap-4" noValidate onSubmit={(e) => {
        e.preventDefault();
        const given = code.trim().toLowerCase();
        if (CODE_PATTERN.test(given)) location.assign(partyPath(page, given)); else { setInvalid(true); shake(field.current); }
      }}>
        <div>
          <h1 className="heading-lg">Party Cam</h1>
          <p className="text-secondary mt-1 text-pretty">Scan the QR code at the party, or type the code at the end of its link.</p>
        </div>
        <div ref={field}>
          <label htmlFor="code" className="block text-sm font-medium mb-1.5">Party code</label>
          <Input id="code" size="3xl" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={12} invalid={invalid} aria-describedby={invalid ? 'code-problem' : undefined}
            value={code} onChange={(e) => { setCode(e.target.value); setInvalid(false); }} />
          {invalid && <p id="code-problem" role="alert" className="appear text-sm text-danger mt-1.5">There’s no party with this code. Check it and try again.</p>}
        </div>
        <Button type="submit" color="primary" size="3xl" block>Continue</Button>
      </form>
    </main>
  );
}
