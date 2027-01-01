import { useRef, useState, useSyncExternalStore } from 'react';
import { Button, ButtonLink } from '@openai/apps-sdk-ui/components/Button';
import { EmptyMessage } from '@openai/apps-sdk-ui/components/EmptyMessage';
import { ChevronLeft, ChevronRight, Members, Plus } from '@openai/apps-sdk-ui/components/Icon';
import { formatBytes } from '../shared/media.ts';
import type { Overview, PartyOverview } from '../shared/party.ts';
import { ConfirmDialog } from '../ui/Confirm.tsx';
import { Modal } from '../ui/Modal.tsx';
import { Presence, useListMotion } from '../ui/motion.tsx';
import { formatDate } from '../ui/party.tsx';
import { Toaster } from '../ui/Toast.tsx';
import { createParty, useOverview } from './api.ts';
import { CopyRow, GuestInvite, hostLink } from './Invite.tsx';
import { PartyDetails } from './PartyDetails.tsx';
import { ActivityList, Offline, StateBadge, Stats, Warnings, ago, count } from './parts.tsx';
import { PartyForm } from './PartyForm.tsx';
import { PosterEditor } from './poster/PosterEditor.tsx';

/** The party being looked at is in the address, so the back button works. */
const onHash = (listener: () => void) => { addEventListener('hashchange', listener); return () => removeEventListener('hashchange', listener); };
const useSelected = () => useSyncExternalStore(onHash, () => location.hash.slice(1));

/** Which way the last step went: deeper into a party, or back out. Nothing when the page opens. */
function useDirection(depth: number) {
  const last = useRef({ depth, nav: undefined as 'forward' | 'back' | undefined });
  if (depth !== last.current.depth) last.current = { depth, nav: depth > last.current.depth ? 'forward' : 'back' };
  return last.current.nav;
}

export function OrganizerPage() {
  const { overview, offline, refresh } = useOverview();
  const [selected, view] = useSelected().split('/');
  const party = overview?.parties.find(({ code }) => code === selected);
  const nav = useDirection(!party ? 0 : view === 'poster' ? 2 : 1);
  return (
    <div data-nav={nav} className="min-h-dvh bg-surface text-default overflow-x-clip">
      {overview && (party && view === 'poster'
        ? <PosterEditor key={party.code} party={party} others={overview.parties.filter((other) => other !== party)} />
        : party
        ? <PartyDetails key={party.code} party={party} activity={overview.activity.filter(({ code }) => code === party.code)} offline={offline} refresh={refresh} />
        : <Parties overview={overview} offline={offline} refresh={refresh} />)}
      {!overview && offline && <div className="p-5 max-w-lg mx-auto"><Offline /></div>}
      <ConfirmDialog />
      <Toaster />
    </div>
  );
}

function Parties({ overview, offline, refresh }: { overview: Overview; offline: boolean; refresh: () => Promise<void> }) {
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const { parties, activity } = overview;
  const open = parties.filter(({ state }) => state === 'open').length;
  const list = useRef<HTMLUListElement>(null);
  useListMotion(list, parties);
  const newParty = created && parties.find(({ code }) => code === created);
  return (
    <>
      <header className="sticky top-0 z-1 bg-surface border-b border-subtle">
        <div className="max-w-6xl mx-auto px-5 py-3.5 flex flex-wrap items-center gap-3">
          <ButtonLink href="/" color="secondary" variant="soft" size="2xl" className="w-11 !px-0" aria-label="Home"><ChevronLeft /></ButtonLink>
          <div className="flex-1 min-w-50">
            <h1 className="heading-md">Parties</h1>
            <p id="summary" className="text-sm text-secondary">{count(parties.length, 'party', 'parties')} · {open} open · {formatBytes(overview.usedBytes)} of {formatBytes(overview.maxBytes)} used</p>
          </div>
          <Button color="primary" size="2xl" onClick={() => setCreating(true)}><Plus />New party</Button>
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
          <ul id="parties" ref={list} className="grid gap-3">{parties.map((party) => <PartyRow key={party.code} party={party} />)}</ul>
        </div>
        {activity.length > 0 && <ActivityList title="Latest activity" activity={activity.slice(0, 15)} withParty />}
      </main>
      <Presence>{creating && <PartyForm onClose={() => setCreating(false)} onSave={async (settings, now) => {
        const result = await createParty(settings, now);
        await refresh();
        setCreating(false);
        setCreated(result.code);
      }} />}</Presence>
      <Presence>{created && newParty && (
        <Modal title={`${newParty.name} is ready`}>
          <div className="grid gap-5">
            <GuestInvite party={newParty} />
            <CopyRow label="Host link" text={hostLink(created)} what="Host link" />
            <Button color="primary" size="2xl" block onClick={() => { location.hash = created; setCreated(null); }}>Done</Button>
          </div>
        </Modal>
      )}</Presence>
    </>
  );
}

const PartyRow = ({ party }: { party: PartyOverview }) => (
  <li data-id={party.code}>
    <a href={`#${party.code}`} className="press flex items-center gap-4 rounded-2xl border border-default p-4 hover:bg-surface-secondary">
      <div className="flex-1 min-w-0 grid gap-3">
        <div className="flex items-start gap-3 justify-between">
          <div className="min-w-0">
            <h2 className="font-semibold break-words">{party.name}</h2>
            <p className="text-sm text-secondary">{[`Code ${party.code}`, formatDate(party.date), party.lastAt ? `Last photo: ${ago(party.lastAt)}` : 'No photos yet'].filter(Boolean).join(' · ')}</p>
          </div>
          <StateBadge state={party.state} />
        </div>
        <Stats party={party} />
      </div>
      <ChevronRight className="text-tertiary" width={20} height={20} />
    </a>
  </li>
);
