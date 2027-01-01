import { useRef, type ReactNode } from 'react';
import { ButtonLink, Button } from '@openai/apps-sdk-ui/components/Button';
import { EmptyMessage } from '@openai/apps-sdk-ui/components/EmptyMessage';
import { Camera, Copy, Images, Members, SettingsSlider, SquareImage } from '@openai/apps-sdk-ui/components/Icon';
import { formatBytes, formatDuration, isVideoType } from '../shared/media.ts';
import type { LatestItem, Overview, PartyOverview } from '../shared/party.ts';
import { copy, CopyRow } from '../organizer/Invite.tsx';
import { ActivityList, Offline, StateBadge, Stats, Warnings, ago, count } from '../organizer/parts.tsx';
import { useOverview } from '../organizer/api.ts';
import { QrCode } from '../poster/PosterView.tsx';
import { Ticker, useListMotion } from '../ui/motion.tsx';
import { partyPath } from '../ui/party.tsx';
import { Toaster } from '../ui/Toast.tsx';

const onlyHere = ['localhost', '127.0.0.1'].includes(location.hostname);

/** Everything in one place, for the person running the parties. */
export function HomePage() {
  const { overview, offline } = useOverview();
  return (
    <div className="min-h-dvh bg-surface text-default">
      {overview ? <Home overview={overview} offline={offline} /> : offline && <div className="p-5 max-w-lg mx-auto"><Offline /></div>}
      <Toaster />
    </div>
  );
}

function Home({ overview, offline }: { overview: Overview; offline: boolean }) {
  const { parties, activity, latest, wifi } = overview, list = useRef<HTMLUListElement>(null);
  useListMotion(list, parties);
  const sum = (key: 'photos' | 'videos') => parties.reduce((total, party) => total + party[key], 0);
  // Links made on this computer should also work on a phone.
  const base = onlyHere && wifi ? wifi : location.origin;
  return (
    <>
      <header className="sticky top-0 z-1 bg-surface border-b border-subtle">
        <div className="max-w-6xl mx-auto px-5 py-3.5 flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-50">
            <h1 className="heading-md">Party Cam</h1>
            <p id="summary" className="text-sm text-secondary"><Ticker value={`${count(sum('photos'), 'photo')} · ${count(sum('videos'), 'video')} · ${count(parties.filter(({ state }) => state === 'open').length, 'open party', 'open parties')}`} /></p>
          </div>
          <ButtonLink href="/organizer/" color="primary" size="2xl"><SettingsSlider />Manage parties</ButtonLink>
        </div>
      </header>
      <main className="max-w-6xl mx-auto px-5 py-5 grid grid-cols-1 gap-x-8 gap-y-7 lg:grid-cols-[minmax(0,1fr)_320px] items-start">
        <div className="grid grid-cols-1 gap-7">
          {(offline || parties.length > 0) && <div className="grid gap-3 empty:hidden">{offline && <Offline />}<Warnings overview={overview} /></div>}
          <Section title="Parties">
            {!parties.length && (
              <EmptyMessage fill="none">
                <EmptyMessage.Icon><Members /></EmptyMessage.Icon>
                <EmptyMessage.Title>No parties yet</EmptyMessage.Title>
                <EmptyMessage.Description>Create one under “Manage parties”. Its links then appear here.</EmptyMessage.Description>
              </EmptyMessage>
            )}
            <ul id="parties" ref={list} className="grid grid-cols-1 gap-3">{parties.map((party) => <PartyCard key={party.code} party={party} base={base} />)}</ul>
          </Section>
          {latest.length > 0 && <Section title="Latest photos and videos"><Latest items={latest} /></Section>}
        </div>
        <div className="grid grid-cols-1 gap-7">
          <Section title="Storage">
            <div>
              <div className="h-1.5 rounded-full bg-surface-tertiary overflow-hidden" role="progressbar" aria-label="Storage used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(1, overview.usedBytes / overview.maxBytes) * 100)}>
                <div className="grow-bar h-full rounded-full bg-primary-solid" style={{ transform: `translateX(${Math.min(100, overview.usedBytes / overview.maxBytes * 100) - 100}%)` }} />
              </div>
              <p className="text-sm text-secondary mt-1.5">{formatBytes(overview.usedBytes)} of {formatBytes(overview.maxBytes)} used · {formatBytes(overview.freeBytes)} free on this computer</p>
            </div>
          </Section>
          <Phone wifi={wifi} />
          {activity.length > 0 && <ActivityList title="Latest activity" activity={activity.slice(0, 10)} withParty />}
        </div>
      </main>
    </>
  );
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="grid grid-cols-1 gap-3"><h2 className="heading-sm">{title}</h2>{children}</section>
);

/** One party with a button for each of its pages. */
function PartyCard({ party, base }: { party: PartyOverview; base: string }) {
  const { code } = party, button = { color: 'secondary', variant: 'soft', size: 'xl' } as const;
  return (
    <li data-id={code} className="rounded-2xl border border-default p-4 grid grid-cols-1 gap-4">
      <div className="flex items-start gap-3 justify-between">
        <div className="min-w-0">
          <h3 className="font-semibold break-words">{party.name}</h3>
          <p className="text-sm text-secondary">Code {code} · {party.lastAt ? `Last photo: ${ago(party.lastAt)}` : 'No photos yet'}</p>
        </div>
        <StateBadge state={party.state} />
      </div>
      <Stats party={party} />
      <nav aria-label={party.name} className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
        <ButtonLink href={partyPath('camera', code)} {...button}><Camera />Camera</ButtonLink>
        <ButtonLink href={`${partyPath('host-dashboard', code)}?organizer`} {...button}><Images />Photos</ButtonLink>
        <ButtonLink href={`/organizer/#${code}/poster`} {...button}><SquareImage />Poster</ButtonLink>
        <ButtonLink href={`/organizer/#${code}`} {...button}><SettingsSlider />Manage</ButtonLink>
        <Button {...button} className="col-span-2" onClick={() => copy(base + partyPath('camera', code), 'Guest link')}><Copy />Copy guest link</Button>
      </nav>
    </li>
  );
}

function Latest({ items }: { items: LatestItem[] }) {
  const list = useRef<HTMLUListElement>(null);
  useListMotion(list, items);
  return (
    <ul id="latest" ref={list} className="grid gap-2 grid-cols-3 sm:grid-cols-4 md:grid-cols-6">
      {items.map((item) => (
        <li key={item.id} data-id={item.id}>
          <a href={`${partyPath('host-dashboard', item.code)}?organizer`} aria-label={`${isVideoType(item.type) ? 'Video' : 'Photo'} by ${item.guest || 'Guest'} at ${item.party}, ${ago(item.receivedAt)}`} className="press zoom-image block relative aspect-square rounded-xl overflow-hidden bg-surface-secondary">
            <img src={`/api/host/${item.code}/media/${item.id}/thumb`} alt="" loading="lazy" className="size-full object-cover" />
            {isVideoType(item.type) && <span className="absolute left-1.5 bottom-1.5 rounded-md bg-black/65 px-1.5 py-0.5 text-xs font-medium tabular-nums text-white">{formatDuration(item.duration ?? 0)}</span>}
          </a>
          <p className="mt-1 text-xs text-secondary truncate">{item.guest || 'Guest'} · {item.party}</p>
        </li>
      ))}
    </ul>
  );
}

/** How to get here from a phone. */
function Phone({ wifi }: { wifi: string | null }) {
  if (!wifi && !onlyHere) return null; // already online
  return (
    <Section title="Open on your phone">
      {wifi ? <>
        <QrCode link={wifi} label="QR code for this page" className="size-40 rounded-2xl border border-subtle" />
        <CopyRow label="Address on your Wi-Fi" text={wifi} what="Address" />
        <p className="text-sm text-secondary text-pretty">The phone must be on the same Wi-Fi. It warns once about the certificate; continue past it, or <a href={`${wifi.replace('https:', 'http:')}/trust`} className="underline">stop the warning</a>.</p>
      </> : <p className="text-sm text-secondary text-pretty">Phones can’t reach this computer right now. Stop Party Cam and start it with <code>npm run phone</code>.</p>}
    </Section>
  );
}
