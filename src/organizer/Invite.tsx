import type { ReactNode } from 'react';
import { Button, ButtonLink } from '@openai/apps-sdk-ui/components/Button';
import { Copy } from '@openai/apps-sdk-ui/components/Icon';
import type { PartyInfo } from '../shared/party.ts';
import { PrintedPoster } from '../poster/Print.tsx';
import { QrCode } from '../poster/PosterView.tsx';
import { partyPath } from '../ui/party.tsx';
import { toast } from '../ui/Toast.tsx';
import { contentFor, imageUrlFor, usePoster } from './poster/design.ts';

export const guestLink = (code: string) => location.origin + partyPath('camera', code);
export const hostLink = (code: string) => location.origin + partyPath('host-dashboard', code);
const onlyHere = ['localhost', '127.0.0.1'].includes(location.hostname);

export async function copy(text: string, what: string) {
  try { await navigator.clipboard.writeText(text); toast(`${what} copied`); } catch { toast('Couldn’t copy. Select the text and copy it yourself.'); }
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
  const link = guestLink(party.code), poster = usePoster(party);
  return (
    <div className="grid sm:grid-cols-[auto_1fr] gap-4 items-start">
      <QrCode link={link} className="size-44 rounded-2xl border border-subtle" />
      <div className="grid gap-3 min-w-0">
        <CopyRow label="Party code" text={party.code} what="Party code" />
        <CopyRow label="Guest link" text={link} what="Guest link" />
        {onlyHere && <p className="text-xs text-secondary">This link only works on this computer until Party Cam is online.</p>}
        <div className="flex flex-wrap gap-2">
          <ButtonLink href={`#${party.code}/poster`} color="secondary" variant="soft" size="xl">Design poster</ButtonLink>
          <Button color="secondary" variant="soft" size="xl" onClick={() => print()}>Print poster</Button>
        </div>
      </div>
      <PrintedPoster poster={poster} content={contentFor(party)} imageUrl={imageUrlFor(party.code)} />
    </div>
  );
}
