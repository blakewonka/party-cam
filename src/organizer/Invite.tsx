import { useMemo, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import qrcode from 'qrcode-generator';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Copy } from '@openai/apps-sdk-ui/components/Icon';
import type { PartyInfo } from '../shared/party.ts';
import { formatDate, partyPath } from '../ui/party.tsx';
import { toast } from '../ui/Toast.tsx';

export const guestLink = (code: string) => location.origin + partyPath('camera', code);
export const hostLink = (code: string) => location.origin + partyPath('host-dashboard', code);
const onlyHere = ['localhost', '127.0.0.1'].includes(location.hostname);

export async function copy(text: string, what: string) {
  try { await navigator.clipboard.writeText(text); toast(`${what} copied`); } catch { toast('Couldn’t copy. Select the text and copy it yourself.'); }
}

/** Always dark on white, so phones can read it in any theme. */
function QrCode({ text, className }: { text: string; className: string }) {
  const { path, size } = useMemo(() => {
    const code = qrcode(0, 'M');
    code.addData(text);
    code.make();
    const count = code.getModuleCount();
    let d = '';
    for (let y = 0; y < count; y++) for (let x = 0; x < count; x++) if (code.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
    return { path: d, size: count + 8 };
  }, [text]);
  return <svg viewBox={`0 0 ${size} ${size}`} className={className} role="img" aria-label="QR code for the camera" shapeRendering="crispEdges"><path d={`M0 0h${size}v${size}H0z`} fill="#fff" /><path d={path} fill="#000" /></svg>;
}

/** A link or password with a button to copy it. */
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
      <QrCode text={link} className="size-36 rounded-xl border border-subtle" />
      <div className="grid gap-3 min-w-0">
        <CopyRow label="Guest link" text={link} what="Guest link" />
        {onlyHere && <p className="text-xs text-secondary">This link only works on this computer until Party Cam is online.</p>}
        <div><Button color="secondary" variant="soft" size="xl" onClick={() => print()}>Print QR code</Button></div>
      </div>
      <Poster party={party} link={link} />
    </div>
  );
}

/** What comes out of the printer; not visible on the page. */
const Poster = ({ party, link }: { party: PartyInfo; link: string }) => createPortal(
  <div id="poster" aria-hidden="true">
    <h1>{party.name}</h1>
    {party.date && <p>{formatDate(party.date)}</p>}
    <QrCode text={link} className="qr" />
    <p className="big">Scan to take photos{party.allowVideo ? ' and videos' : ''}</p>
    <p>{link.replace(/^https?:\/\//, '')}</p>
  </div>, document.body);
