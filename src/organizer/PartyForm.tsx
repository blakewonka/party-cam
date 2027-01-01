import { useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import { Switch } from '@openai/apps-sdk-ui/components/Switch';
import { Textarea } from '@openai/apps-sdk-ui/components/Textarea';
import { MAX_PARTY_NAME, MAX_WELCOME, MIN_PARTY_BYTES, type PartySettings } from '../shared/party.ts';
import { Modal } from '../ui/Modal.tsx';

const DEFAULTS: PartySettings = { name: '', date: '', welcome: '', allowVideo: true, maxBytes: 5e9, endsAt: null };

/** For <input type="datetime-local">, which wants local time. */
function toLocal(at: number | null) {
  if (at === null) return '';
  const date = new Date(at);
  return new Date(at - date.getTimezoneOffset() * 60e3).toISOString().slice(0, 16);
}

interface Props {
  /** Leave out to create a party. */
  party?: PartySettings;
  onSave: (settings: PartySettings, open: boolean) => Promise<void>;
  onClose: () => void;
}

export function PartyForm({ party, onSave, onClose }: Props) {
  const start = party ?? DEFAULTS;
  const [name, setName] = useState(start.name), [date, setDate] = useState(start.date), [welcome, setWelcome] = useState(start.welcome);
  const [allowVideo, setAllowVideo] = useState(start.allowVideo), [gigabytes, setGigabytes] = useState(String(start.maxBytes / 1e9));
  const [ends, setEnds] = useState(toLocal(start.endsAt)), [open, setOpen] = useState(true);
  const [problem, setProblem] = useState<string | null>(null), [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    // An untouched end time keeps its seconds, which the field doesn't show.
    const endsAt = ends === toLocal(start.endsAt) ? start.endsAt : ends ? new Date(ends).getTime() : null;
    setBusy(true);
    try {
      await onSave({ name: name.trim(), date, welcome: welcome.trim(), allowVideo, maxBytes: Math.round(Number(gigabytes) * 1e9), endsAt }, open);
    } catch (error) {
      setProblem((error as Error).message);
      setBusy(false);
    }
  };

  return (
    <Modal title={party ? 'Edit party' : 'New party'} onClose={onClose}>
      <form onSubmit={submit} className="grid gap-4">
        <Field id="party-name" label="Name">
          <Input id="party-name" size="2xl" required maxLength={MAX_PARTY_NAME} autoFocus autoComplete="off" placeholder="Anna’s birthday" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field id="party-welcome" label="Welcome message" hint="Guests see this before they open the camera. Optional.">
          <Textarea id="party-welcome" size="2xl" rows={2} maxLength={MAX_WELCOME} value={welcome} onChange={(e) => setWelcome(e.target.value)} />
        </Field>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field id="party-date" label="Date" hint="Optional."><Input id="party-date" type="date" size="2xl" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field id="party-ends" label="Closes by itself at" hint="Optional. You can also close it by hand.">
            <Input id="party-ends" type="datetime-local" size="2xl" value={ends} onChange={(e) => setEnds(e.target.value)} />
          </Field>
        </div>
        <Field id="party-storage" label="Storage limit in GB" hint="1 GB is about 1,000 photos, or 15 minutes of video.">
          <Input id="party-storage" type="number" inputMode="decimal" size="2xl" required min={MIN_PARTY_BYTES / 1e9} step="any" value={gigabytes} onChange={(e) => setGigabytes(e.target.value)} />
        </Field>
        <Switch label="Guests can record videos" checked={allowVideo} onCheckedChange={setAllowVideo} />
        {!party && <Switch label="Open for guests right away" checked={open} onCheckedChange={setOpen} />}
        {problem && <p role="alert" className="text-sm text-danger">{problem}</p>}
        <div className="grid grid-cols-2 gap-3 mt-1">
          <Button type="button" color="secondary" variant="soft" size="2xl" block onClick={onClose}>Cancel</Button>
          <Button type="submit" color="primary" size="2xl" block loading={busy}>{party ? 'Save' : 'Create party'}</Button>
        </div>
      </form>
    </Modal>
  );
}

const Field = ({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) => (
  <div>
    <label htmlFor={id} className="block text-sm font-medium mb-1.5">{label}</label>
    {children}
    {hint && <p className="text-xs text-secondary mt-1.5">{hint}</p>}
  </div>
);
