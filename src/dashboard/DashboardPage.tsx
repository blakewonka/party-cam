import { useState, type FormEvent } from 'react';
import { Alert } from '@openai/apps-sdk-ui/components/Alert';
import { Button, ButtonLink } from '@openai/apps-sdk-ui/components/Button';
import { EmptyMessage } from '@openai/apps-sdk-ui/components/EmptyMessage';
import { CameraPhoto, DownloadSimple, Logout, Trash } from '@openai/apps-sdk-ui/components/Icon';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import { formatBytes, formatDuration, isVideoType, type HostItem } from '../shared/media.ts';
import { ConfirmDialog, confirmDelete } from '../ui/Confirm.tsx';
import { toast, Toaster } from '../ui/Toast.tsx';
import { Viewer } from '../ui/Viewer.tsx';
import { fileUrl, login, logout, thumbUrl, useMedia } from './api.ts';

const isVideo = (item: HostItem) => isVideoType(item.type);
const noun = (item: HostItem) => (isVideo(item) ? 'video' : 'photo');
const guestName = (item: HostItem) => item.guest || 'Guest';
const count = (n: number, one: string) => `${n.toLocaleString()} ${one}${n === 1 ? '' : 's'}`;
/** The time for today, otherwise with the date. */
function taken({ createdAt }: HostItem) {
  const date = new Date(createdAt), today = date.toDateString() === new Date().toDateString();
  return date.toLocaleString(undefined, { hour: 'numeric', minute: '2-digit', ...(!today && { day: 'numeric', month: 'short' }) });
}

export function DashboardPage() {
  const media = useMedia();
  return (
    <div className="min-h-dvh bg-surface text-default">
      {media.access === 'out' && <Login onDone={media.refresh} />}
      {media.access === 'in' && <Dashboard {...media} />}
      {media.access === 'checking' && media.offline && <div className="p-5 max-w-lg mx-auto"><Offline /></div>}
      <ConfirmDialog />
      <Toaster />
    </div>
  );
}

const Offline = () => <Alert color="warning" variant="soft" title="Can’t reach the server" description="New photos will appear when the connection is back." />;

function Login({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const error = await login(password);
    setBusy(false);
    setProblem(error);
    if (!error) onDone();
  };
  return (
    <main className="min-h-dvh grid place-content-center justify-items-center px-5">
      <form onSubmit={submit} className="w-[min(100vw-40px,340px)] grid gap-4">
        <div>
          <h1 className="heading-lg">Host dashboard</h1>
          <p className="text-secondary mt-1">Log in to see the photos and videos from your party.</p>
        </div>
        <div>
          <label htmlFor="password" className="block text-sm font-medium mb-1.5">Password</label>
          <Input id="password" type="password" size="3xl" autoComplete="current-password" autoFocus required invalid={!!problem}
            aria-describedby={problem ? 'problem' : undefined} value={password} onChange={(e) => setPassword(e.target.value)} />
          {problem && <p id="problem" role="alert" className="text-sm text-danger mt-1.5">{problem}</p>}
        </div>
        <Button type="submit" color="primary" size="3xl" block loading={busy}>Log in</Button>
      </form>
    </main>
  );
}

function Dashboard({ items, offline, refresh, remove }: ReturnType<typeof useMedia>) {
  const [viewing, setViewing] = useState<string | null>(null);
  const index = items?.findIndex((item) => item.id === viewing) ?? -1;
  const videos = items?.filter(isVideo).length ?? 0, photos = (items?.length ?? 0) - videos;
  const bytes = items?.reduce((sum, item) => sum + item.size, 0) ?? 0;

  const askAndRemove = async (item: HostItem) => {
    if (!(await confirmDelete(`Delete this ${noun(item)}?`, `It disappears from the dashboard for good. ${item.guest || 'The guest'} keeps the copy on their own phone.`))) return;
    // Carry on with the neighbour, like a photo app does.
    const next = items![index + 1] ?? items![index - 1];
    if (await remove(item.id)) setViewing(next?.id ?? null);
    else toast('Couldn’t delete. Please try again.');
  };

  return (
    <>
      <header className="sticky top-0 z-1 bg-surface border-b border-subtle">
        <div className="max-w-6xl mx-auto px-5 py-3.5 flex flex-wrap items-center gap-x-3 gap-y-3">
          <div className="flex-1 min-w-50">
            <h1 className="heading-md">Host dashboard</h1>
            <p id="summary" role="status" className="text-sm text-secondary">
              {!items ? 'Loading…' : items.length ? [photos && count(photos, 'photo'), videos && count(videos, 'video'), formatBytes(bytes)].filter(Boolean).join(' · ') : 'Nothing shared yet'}
            </p>
          </div>
          {!!items?.length && <ButtonLink href="/api/host/download" download color="primary" size="2xl"><DownloadSimple />Download all</ButtonLink>}
          <Button color="secondary" variant="soft" size="2xl" onClick={async () => { await logout().catch(() => {}); refresh(); }}><Logout />Log out</Button>
        </div>
      </header>
      <main className="max-w-6xl mx-auto px-5 py-5">
        {offline && <div className="mb-5"><Offline /></div>}
        {items?.length === 0 && (
          <div className="mt-[18vh]">
            <EmptyMessage fill="none">
              <EmptyMessage.Icon><CameraPhoto /></EmptyMessage.Icon>
              <EmptyMessage.Title>No photos yet</EmptyMessage.Title>
              <EmptyMessage.Description>Photos and videos appear here as guests take them.</EmptyMessage.Description>
            </EmptyMessage>
          </div>
        )}
        <ul id="grid" className="grid gap-x-3 gap-y-4 grid-cols-[repeat(auto-fill,minmax(min(150px,42vw),1fr))]">
          {items?.map((item) => (
            <li key={item.id}>
              <button onClick={() => setViewing(item.id)} aria-label={`${isVideo(item) ? 'Video' : 'Photo'} by ${guestName(item)}, ${taken(item)}`}
                className="block relative w-full aspect-square rounded-xl overflow-hidden bg-surface-secondary">
                <img src={thumbUrl(item.id)} alt="" loading="lazy" className="size-full object-cover" />
                {isVideo(item) && <span className="absolute left-2 bottom-2 rounded-md bg-black/65 px-1.5 py-0.5 text-xs font-medium tabular-nums text-white">{formatDuration(item.duration ?? 0)}</span>}
              </button>
              <div className="flex gap-2 justify-between mt-1.5 text-sm">
                <span className="truncate font-medium">{guestName(item)}</span>
                <span className="text-secondary whitespace-nowrap">{taken(item)}</span>
              </div>
            </li>
          ))}
        </ul>
      </main>
      {index >= 0 && ((item) => (
        <Viewer src={fileUrl(item.id)} video={isVideo(item)} label={`${isVideo(item) ? 'Video' : 'Photo'} by ${guestName(item)}`} onClose={() => setViewing(null)}
          onPrevious={index > 0 ? () => setViewing(items![index - 1].id) : undefined}
          onNext={index < items!.length - 1 ? () => setViewing(items![index + 1].id) : undefined}
          title={<><div className="font-medium truncate">{guestName(item)}</div><div className="text-secondary">{taken(item)} · {formatBytes(item.size)}</div></>}
          actions={<>
            <ButtonLink href={`${fileUrl(item.id)}?download`} download color="secondary" variant="soft" size="2xl" className="w-11 !px-0" aria-label={`Download ${noun(item)}`}><DownloadSimple /></ButtonLink>
            <Button color="danger" variant="soft" size="2xl" uniform onClick={() => askAndRemove(item)} aria-label={`Delete ${noun(item)}`}><Trash /></Button>
          </>} />
      ))(items![index])}
    </>
  );
}
