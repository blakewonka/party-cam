import { useState, type ReactNode } from 'react';
import { Button, ButtonLink } from '@openai/apps-sdk-ui/components/Button';
import { ChevronLeft, EditPencil, Images, Trash } from '@openai/apps-sdk-ui/components/Icon';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import { formatBytes } from '../shared/media.ts';
import { type Activity, type PartyOverview } from '../shared/party.ts';
import { Modal } from '../ui/Modal.tsx';
import { formatDate, partyPath } from '../ui/party.tsx';
import { toast } from '../ui/Toast.tsx';
import { deleteParty, editParty, resetPassword, setPartyOpen } from './api.ts';
import { CopyRow, GuestInvite, hostLink } from './Invite.tsx';
import { ActivityList, HostPassword, Offline, StateBadge, Stats } from './OrganizerPage.tsx';
import { PartyForm } from './PartyForm.tsx';

const WHAT = {
  upcoming: 'Guests see that the party hasn’t started. Open it to let them take photos.',
  open: 'Guests can take photos now.',
  closed: 'Guests can’t take new photos. Ones taken in time still arrive for 24 hours after closing.',
};
const moment = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

interface Props { party: PartyOverview; activity: Activity[]; offline: boolean; refresh: () => Promise<void> }

export function PartyDetails({ party, activity, offline, refresh }: Props) {
  const [dialog, setDialog] = useState<'edit' | 'close' | 'password' | 'delete' | null>(null);
  const [password, setPassword] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { code, state } = party, open = state === 'open';
  const closeDialog = () => setDialog(null);

  /** Runs one action, then shows the result of it. */
  const run = async (action: () => Promise<unknown>, message?: string) => {
    setBusy(true);
    try {
      await action();
      await refresh();
      setDialog(null);
      if (message) toast(message);
    } catch (error) { toast((error as Error).message); }
    setBusy(false);
  };

  return (
    <>
      <header className="sticky top-0 z-1 bg-surface border-b border-subtle">
        <div className="max-w-6xl mx-auto px-5 py-3.5 flex flex-wrap items-center gap-3">
          <ButtonLink href="#" color="secondary" variant="soft" size="2xl" className="w-11 !px-0" aria-label="All parties"><ChevronLeft /></ButtonLink>
          <div className="flex-1 min-w-50">
            <h1 className="heading-md break-words">{party.name}</h1>
            <p className="text-sm text-secondary">{formatDate(party.date) || `Created ${moment(party.createdAt)}`}</p>
          </div>
          <ButtonLink href={partyPath('host-dashboard', code)} color="primary" size="2xl"><Images />View photos</ButtonLink>
          <Button color="secondary" variant="soft" size="2xl" onClick={() => setDialog('edit')}><EditPencil />Edit</Button>
        </div>
      </header>
      <main className="max-w-6xl mx-auto px-5 py-5 grid gap-x-8 gap-y-6 lg:grid-cols-[1fr_320px] items-start">
        <div className="grid gap-4 min-w-0">
          {offline && <Offline />}
          <Card>
            <div className="flex flex-wrap items-center gap-3 justify-between">
              <div className="grid gap-1.5 flex-1 min-w-55">
                <div><StateBadge state={state} /></div>
                <p className="text-sm text-secondary text-pretty">{WHAT[state]}{open && party.endsAt && ` It closes by itself on ${moment(party.endsAt)}.`}{state === 'closed' && party.closedAt && ` Closed ${moment(party.closedAt)}.`}</p>
              </div>
              {open
                ? <Button color="secondary" variant="soft" size="2xl" onClick={() => setDialog('close')}>Close party</Button>
                : <Button color="primary" size="2xl" loading={busy && !dialog} onClick={() => run(() => setPartyOpen(code, true), 'The party is open')}>{state === 'closed' ? 'Reopen party' : 'Open party'}</Button>}
            </div>
          </Card>
          <Card>
            <Stats party={party} />
            <div>
              <div role="progressbar" aria-label="Storage used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(1, party.bytes / party.maxBytes) * 100)} className="h-1.5 rounded-full bg-surface-tertiary overflow-hidden">
                <div className="h-full rounded-full bg-primary-solid" style={{ width: `${Math.min(100, party.bytes / party.maxBytes * 100)}%` }} />
              </div>
              <p className="text-xs text-secondary mt-1.5">{formatBytes(party.bytes)} of {formatBytes(party.maxBytes)} used{!party.allowVideo && ' · Photos only'}</p>
            </div>
          </Card>
          <Card title="Invite guests"><GuestInvite party={party} /></Card>
          <Card title="Host access">
            <CopyRow label="Host link" text={hostLink(code)} what="Host link" />
            <div className="flex flex-wrap items-center gap-3 justify-between">
              <p className="text-sm text-secondary flex-1 min-w-55 text-pretty">The host logs in with this party’s password. If it’s lost, make a new one.</p>
              <Button color="secondary" variant="soft" size="xl" onClick={() => setDialog('password')}>New password</Button>
            </div>
          </Card>
          <Card title="Delete party">
            <div className="flex flex-wrap items-center gap-3 justify-between">
              <p className="text-sm text-secondary flex-1 min-w-55 text-pretty">Deletes the party and all its photos and videos here for good. Guests keep the copies on their phones.</p>
              <Button color="danger" variant="soft" size="xl" onClick={() => setDialog('delete')}><Trash />Delete party</Button>
            </div>
          </Card>
        </div>
        {activity.length > 0 && <ActivityList title="Activity" activity={activity} />}
      </main>

      {dialog === 'edit' && <PartyForm party={party} onClose={closeDialog} onSave={async (settings) => { await editParty(code, settings); await refresh(); closeDialog(); toast('Saved'); }} />}
      {dialog === 'close' && (
        <Question title={`Close ${party.name}?`} text="The camera stops for all guests. You can reopen the party at any time." action="Close party" busy={busy} onClose={closeDialog} onYes={() => run(() => setPartyOpen(code, false), 'The party is closed')} />
      )}
      {dialog === 'password' && !password && (
        <Question title="Make a new host password?" text="The old one stops working, and the host is logged out." action="New password" busy={busy} onClose={closeDialog}
          onYes={async () => {
            setBusy(true);
            try { setPassword((await resetPassword(code)).password); refresh(); } catch (error) { toast((error as Error).message); }
            setBusy(false);
          }} />
      )}
      {password && (
        <Modal title="New host password">
          <div className="grid gap-5"><HostPassword password={password} /><Button color="primary" size="2xl" block onClick={() => { setPassword(null); closeDialog(); }}>Done</Button></div>
        </Modal>
      )}
      {dialog === 'delete' && <DeleteParty party={party} busy={busy} onClose={closeDialog} onDelete={() => run(async () => { await deleteParty(code, party.name); location.hash = ''; }, `${party.name} was deleted`)} />}
    </>
  );
}

const Card = ({ title, children }: { title?: string; children: ReactNode }) => (
  <section className="rounded-2xl border border-default p-4 grid gap-4 min-w-0">{title && <h2 className="heading-sm">{title}</h2>}{children}</section>
);

interface QuestionProps { title: string; text: string; action: string; busy: boolean; onYes: () => void; onClose: () => void }
const Question = ({ title, text, action, busy, onYes, onClose }: QuestionProps) => (
  <Modal title={title} onClose={onClose}>
    <p className="text-secondary mb-5 text-pretty">{text}</p>
    <div className="grid grid-cols-2 gap-3">
      <Button color="secondary" variant="soft" size="2xl" block autoFocus onClick={onClose}>Cancel</Button>
      <Button color="primary" size="2xl" block loading={busy} onClick={onYes}>{action}</Button>
    </div>
  </Modal>
);

function DeleteParty({ party, busy, onDelete, onClose }: { party: PartyOverview; busy: boolean; onDelete: () => void; onClose: () => void }) {
  const [typed, setTyped] = useState('');
  const files = party.photos + party.videos;
  return (
    <Modal title={`Delete ${party.name}?`} onClose={onClose}>
      <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); if (typed.trim() === party.name) onDelete(); }}>
        <p className="text-secondary text-pretty">{files ? `Everything guests shared here (${files.toLocaleString()} ${files === 1 ? 'file' : 'files'}) is deleted for good. ` : ''}This can’t be undone.</p>
        <div>
          <label htmlFor="delete-name" className="block text-sm font-medium mb-1.5">Type “{party.name}” to confirm</label>
          <Input id="delete-name" size="2xl" autoComplete="off" autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Button type="button" color="secondary" variant="soft" size="2xl" block onClick={onClose}>Cancel</Button>
          <Button type="submit" color="danger" size="2xl" block loading={busy} disabled={typed.trim() !== party.name}>Delete party</Button>
        </div>
      </form>
    </Modal>
  );
}
