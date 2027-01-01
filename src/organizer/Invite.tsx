import { useMemo, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Copy } from '@openai/apps-sdk-ui/components/Icon';
import type { PartyInfo } from '../shared/party.ts';
import { formatDate, partyPath } from '../ui/party.tsx';
import { toast } from '../ui/Toast.tsx';
import { qrShapes } from './qr.ts';

export const guestLink = (code: string) => location.origin + partyPath('camera', code);
export const hostLink = (code: string) => location.origin + partyPath('host-dashboard', code);
const onlyHere = ['localhost', '127.0.0.1'].includes(location.hostname);

export async function copy(text: string, what: string) {
  try { await navigator.clipboard.writeText(text); toast(`${what} copied`); } catch { toast('Couldn’t copy. Select the text and copy it yourself.'); }
}

/** Always dark on white, so phones can read it in any theme. */
function QrCode({ text, className }: { text: string; className?: string }) {
  const { size, dots, eyes, middle } = useMemo(() => qrShapes(text), [text]);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className={className} role="img" aria-label="QR code for the camera">
      <path d={`M0 0h${size}v${size}H0z`} fill="#fff" />
      <path d={dots} fill="#000" />
      {eyes.map(([x, y]) => (
        <g key={`${x} ${y}`}>
          <rect x={x + 0.5} y={y + 0.5} width="6" height="6" rx="1.9" fill="none" stroke="#000" />
          <rect x={x + 2} y={y + 2} width="3" height="3" rx="1" fill="#000" />
        </g>
      ))}
      {/* The camera in the middle */}
      <g transform={`translate(${middle - 3.5} ${middle - 3.5})`}>
        <path d="M2.300.900h2.400l.55.9H6a1 1 0 0 1 1 1v2.600a1 1 0 0 1-1 1H1a1 1 0 0 1-1-1V2.800a1 1 0 0 1 1-1h.75z" fill="#000" />
        <circle cx="3.500" cy="4" r="1.350" fill="#ffd60a" />
      </g>
    </svg>
  );
}

/** A link or code with a button to copy it. */
export const CopyRow = ({ label, text, what, children }: { label: string; text: string; what: string; children?: ReactNode }) => (
  <div>
    <div className="text-sm font-medium mb-1">{label}</div>
    <div className="flex items-center gap-2 rounded-xl bg-surface-secondary pl-3.5 pr-1.5 py-1.5">
      <span className="flex-1 min-w-0 break-all text-sm select-all">{text}</span>
      <Button color="secondary" variant="ghost" size="xl" uniform onClick={() => copy(text, what)} aria-label={`Copy ${what.toLowerCase()}`}><Copy /></Button>
    </div>
    {children}
  </div>
);

export function GuestInvite({ party }: { party: PartyInfo }) {
  const link = guestLink(party.code);
  return (
    <div className="grid sm:grid-cols-[auto_1fr] gap-4 items-start">
      <QrCode text={link} className="size-44 rounded-2xl border border-subtle" />
      <div className="grid gap-3 min-w-0">
        <CopyRow label="Party code" text={party.code} what="Party code" />
        <CopyRow label="Guest link" text={link} what="Guest link" />
        {onlyHere && <p className="text-xs text-secondary">This link only works on this computer until Party Cam is online.</p>}
        <div><Button color="secondary" variant="soft" size="xl" onClick={() => print()}>Print poster</Button></div>
      </div>
      <Poster party={party} link={link} />
    </div>
  );
}

/** What comes out of the printer; not visible on the page. */
const Poster = ({ party, link }: { party: PartyInfo; link: string }) => createPortal(
  <div id="poster" aria-hidden="true">
    <header>
      <h1 className={party.name.length > 28 ? 'long' : party.name.length > 14 ? 'medium' : ''}>{party.name}</h1>
      {party.date && <p>{formatDate(party.date)}</p>}
    </header>
    <div className="finder"><QrCode text={link} /></div>
    <footer>
      <h2>Scan. Snap. Share.</h2>
      <p>Point your phone’s camera here and take {party.allowVideo ? 'photos and videos' : 'photos'} for the party.</p>
      <div className="code">
        <p>Or go to <b>{location.host}/camera</b> and type</p>
        <div>{[...party.code].map((letter, i) => <span key={i}>{letter}</span>)}</div>
      </div>
    </footer>
  </div>, document.body);
