import { useState, useSyncExternalStore } from 'react';
import { Alert } from '@openai/apps-sdk-ui/components/Alert';
import { Badge } from '@openai/apps-sdk-ui/components/Badge';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { EmptyMessage } from '@openai/apps-sdk-ui/components/EmptyMessage';
import { ChevronRight, Logout, Members, Plus } from '@openai/apps-sdk-ui/components/Icon';
import { formatBytes } from '../shared/media.ts';
import type { Activity, Overview, PartyOverview, PartyState } from '../shared/party.ts';
import { ConfirmDialog } from '../ui/Confirm.tsx';
import { Login } from '../ui/Login.tsx';
import { Modal } from '../ui/Modal.tsx';
import { formatDate } from '../ui/party.tsx';
import { Toaster } from '../ui/Toast.tsx';
import { createParty, logout, useOverview } from './api.ts';
import { CopyRow, GuestInvite, hostLink } from './Invite.tsx';
import { PartyDetails } from './PartyDetails.tsx';
import { PartyForm } from './PartyForm.tsx';

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** "Just now", "5 min ago", or the time and date. */
export function ago(at: number) {
  const minutes = Math.floor((Date.now() - at) / 60e3);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  const date = new Date(at), today = date.toDateString() === new Date().toDateString();
  return date.toLocaleString(undefined, { hour: 'numeric', minute: '2-digit', ...(!today && { day: 'numeric', month: 'short' }) });
}

const STATES: Record<PartyState, { text: string; color: 'success' | 'info' | 'secondary' }> = {
  open: { text: 'Open', color: 'success' }, upcoming: { text: 'Not started', color: 'info' }, closed: { text: 'Closed', color: 'secondary' },
};
export const StateBadge = ({ state }: { state: PartyState }) => <Badge color={STATES[state].color} size="lg" pill>{STATES[state].text}</Badge>;

/** The party being looked at is in the address, so the back button works. */
const onHash = (listener: () => void) => { addEventListener('hashchange', listener); return () => removeEventListener('hashchange', listener); };
const useSelected = () => useSyncExternalStore(onHash, () => location.hash.slice(1));

export function OrganizerPage() {
  const { access, overview, offline, refresh } = useOverview();
  const selected = useSelected();
  const party = overview?.parties.find(({ code }) => code === selected);
  return (
    <div className="min-h-dvh bg-surface text-default">
      {access === 'out' && <Login title="Organizer" text="Log in to manage all parties." path="/api/organizer/login" onDone={refresh} />}
      {overview && (party
        ? <PartyDetails key={party.code} party={party} activity={overview.activity.filter(({ code }) => code === party.code)} offline={offline} refresh={refresh} />
        : <Parties overview={overview} offline={offline} refresh={refresh} />)}
      {access === 'checking' && offline && <div className="p-5 max-w-lg mx-auto"><Offline /></div>}
      <ConfirmDialog />
      <Toaster />
    </div>
  );
}

export const Offline = () => <Alert color="warning" variant="soft" title="Can’t reach the server" description="What you see may be out of date until the connection is back." />;

function Parties({ overview, offline, refresh }: { overview: Overview; offline: boolean; refresh: () => Promise<void> }) {
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<{ code: string; password: string } | null>(null);
  const { parties, activity } = overview;
  const open = parties.filter(({ state }) => state === 'open').length;
  const newParty = created && parties.find(({ code }) => code === created.code);
  return (
    <>
      <header className="sticky top-0 z-1 bg-surface border-b border-subtle">
        <div className="max-w-6xl mx-auto px-5 py-3.5 flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-50">
            <h1 className="heading-md">Parties</h1>
            <p id="summary" className="text-sm text-secondary">{count(parties.length, 'party', 'parties')} · {open} open · {formatBytes(overview.usedBytes)} of {formatBytes(overview.maxBytes)} used</p>
          </div>
          <Button color="primary" size="2xl" onClick={() => setCreating(true)}><Plus />New party</Button>
          <Button color="secondary" variant="soft" size="2xl" onClick={async () => { await logout(); refresh(); }}><Logout />Log out</Button>
        </div>
      </header>
      <main className="max-w-6xl mx-auto px-5 py-5 grid gap-x-8 gap-y-6 lg:grid-cols-[1fr_320px] items-start">
        <div className="grid gap-4 min-w-0">
          {offline && <Offline />}
          <Warnings overview={overview} />
          {!parties.length && (
            <div className="my-[12vh]">
              <EmptyMessage fill="none">
                <EmptyMessage.Icon><Members /></EmptyMessage.Icon>
                <EmptyMessage.Title>No parties yet</EmptyMessage.Title>
                <EmptyMessage.Description>Create one to get a camera link and QR code for its guests.</EmptyMessage.Description>
              </EmptyMessage>
            </div>
          )}
          <ul id="parties" className="grid gap-3">{parties.map((party) => <PartyRow key={party.code} party={party} />)}</ul>
        </div>
        {activity.length > 0 && <ActivityList title="Latest activity" activity={activity.slice(0, 15)} withParty />}
      </main>
      {creating && <PartyForm onClose={() => setCreating(false)} onSave={async (settings, now) => {
        const result = await createParty(settings, now);
        await refresh();
        setCreating(false);
        setCreated(result);
      }} />}
      {created && newParty && (
        <Modal title={`${newParty.name} is ready`}>
          <div className="grid gap-5">
            <GuestInvite party={newParty} />
            <CopyRow label="Host link" text={hostLink(created.code)} what="Host link" />
            <HostPassword password={created.password} />
            <Button color="primary" size="2xl" block onClick={() => { location.hash = created.code; setCreated(null); }}>Done</Button>
          </div>
        </Modal>
      )}
    </>
  );
}

export const HostPassword = ({ password }: { password: string }) => (
  <CopyRow label="Host password" text={password} what="Host password">
    <p className="text-sm text-secondary mt-1.5">Copy it now. It’s only shown once, but you can always make a new one.</p>
  </CopyRow>
);

function Warnings({ overview: { parties, usedBytes, maxBytes, freeBytes } }: { overview: Overview }) {
  const full = parties.filter((p) => p.state === 'open' && p.bytes > p.maxBytes * 0.9);
  const tight = usedBytes > maxBytes * 0.9 || freeBytes < 5e9;
  return (
    <>
      {tight && <Alert color="danger" variant="soft" title="Storage is almost full" description={`New photos will be refused soon. ${formatBytes(Math.max(0, Math.min(maxBytes - usedBytes, freeBytes)))} left for all parties together.`} />}
      {full.map((p) => <Alert key={p.code} color="warning" variant="soft" title={`${p.name} has almost used up its storage`} description={`${formatBytes(p.bytes)} of ${formatBytes(p.maxBytes)}. Edit the party to give it more.`} />)}
    </>
  );
}

const PartyRow = ({ party }: { party: PartyOverview }) => (
  <li>
    <a href={`#${party.code}`} className="flex items-center gap-4 rounded-2xl border border-default p-4 hover:bg-surface-secondary">
      <div className="flex-1 min-w-0 grid gap-3">
        <div className="flex items-start gap-3 justify-between">
          <div className="min-w-0">
            <h2 className="font-semibold break-words">{party.name}</h2>
            <p className="text-sm text-secondary">{[formatDate(party.date), party.lastAt ? `Last photo: ${ago(party.lastAt)}` : 'No photos yet'].filter(Boolean).join(' · ')}</p>
          </div>
          <StateBadge state={party.state} />
        </div>
        <Stats party={party} />
      </div>
      <ChevronRight className="text-tertiary" width={20} height={20} />
    </a>
  </li>
);

export const Stats = ({ party }: { party: PartyOverview }) => (
  <dl className="grid grid-cols-4 gap-2">
    {([['Photos', party.photos.toLocaleString()], ['Videos', party.videos.toLocaleString()], ['Guests', party.guests.toLocaleString()], ['Storage', formatBytes(party.bytes)]] as const).map(([label, value]) => (
      <div key={label} className="flex flex-col-reverse min-w-0">
        <dt className="text-xs text-secondary">{label}</dt>
        <dd className="font-semibold tabular-nums whitespace-nowrap">{value}</dd>
      </div>
    ))}
  </dl>
);

function describe(e: Activity) {
  switch (e.kind) {
    case 'shared': return `${e.guest || 'A guest'} shared ${[e.photos && count(e.photos, 'photo'), e.videos && count(e.videos, 'video')].filter(Boolean).join(' and ')}`;
    case 'created': return 'Party created';
    case 'opened': return 'Party opened';
    case 'closed': return 'Party closed';
    case 'edited': return 'Details changed';
    case 'password': return 'New host password';
    case 'deleted': return 'Party deleted';
  }
}

export const ActivityList = ({ title, activity, withParty = false }: { title: string; activity: Activity[]; withParty?: boolean }) => (
  <section aria-labelledby="activity-title" className="min-w-0">
    <h2 id="activity-title" className="heading-sm mb-2">{title}</h2>
    <ul id="activity">
      {activity.map((e, i) => (
        <li key={`${e.at}-${e.code}-${e.kind}-${i}`} className="flex gap-3 justify-between py-2.5 border-b border-subtle text-sm">
          <span className="min-w-0 break-words">{describe(e)}{withParty && <span className="block text-secondary">{e.party}</span>}</span>
          <time dateTime={new Date(e.at).toISOString()} className="text-secondary whitespace-nowrap">{ago(e.at)}</time>
        </li>
      ))}
    </ul>
  </section>
);
