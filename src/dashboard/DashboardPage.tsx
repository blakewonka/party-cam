import { useRef, useState } from 'react';
import { Alert } from '@openai/apps-sdk-ui/components/Alert';
import { Button, ButtonLink } from '@openai/apps-sdk-ui/components/Button';
import { EmptyMessage } from '@openai/apps-sdk-ui/components/EmptyMessage';
import { CameraPhoto, ChevronLeft, DownloadSimple, Trash } from '@openai/apps-sdk-ui/components/Icon';
import { formatBytes, formatDuration, isVideoType, type HostItem } from '../shared/media.ts';
import { ConfirmDialog, confirmDelete } from '../ui/Confirm.tsx';
import { morph, useListMotion } from '../ui/motion.tsx';
import { CodeForm, codeInAddress, formatDate } from '../ui/party.tsx';
import { toast, Toaster } from '../ui/Toast.tsx';
import { Viewer, viewerPicture } from '../ui/Viewer.tsx';
import { hostApi, useMedia } from './api.ts';

const isVideo = (item: HostItem) => isVideoType(item.type);
const noun = (item: HostItem) => (isVideo(item) ? 'video' : 'photo');
const guestName = (item: HostItem) => item.guest || 'Guest';
const count = (n: number, one: string) => `${n.toLocaleString()} ${one}${n === 1 ? '' : 's'}`;
/** The time for today, otherwise with the date. */
function taken({ createdAt }: HostItem) {
  const date = new Date(createdAt), today = date.toDateString() === new Date().toDateString();
  return date.toLocaleString(undefined, { hour: 'numeric', minute: '2-digit', ...(!today && { day: 'numeric', month: 'short' }) });
}

const code = codeInAddress();
export const DashboardPage = () => (code ? <PartyDashboard code={code} /> : <CodeForm page="host-dashboard" />);

/** Set by the organizer's link here, to offer the way back. */
const fromOrganizer = new URLSearchParams(location.search).has('organizer');

function PartyDashboard({ code }: { code: string }) {
  const media = useMedia(code);
  if (media.unknown) return <CodeForm page="host-dashboard" wrong />;
  return (
    <div className="min-h-dvh bg-surface text-default">
      <Dashboard {...media} />
      <ConfirmDialog />
      <Toaster />
    </div>
  );
}

const Offline = () => <Alert color="warning" variant="soft" title="Can’t reach the server" description="New photos will appear when the connection is back." />;

function Dashboard({ code, party, items, offline, remove }: ReturnType<typeof useMedia>) {
  const [viewing, setViewing] = useState<string | null>(null), grid = useRef<HTMLUListElement>(null);
  useListMotion(grid, items ?? []);
  const pictureOf = (id: string | null) => { const item = items?.find((i) => i.id === id); return item && !isVideo(item) ? document.querySelector(`#grid [data-id="${id}"] img`) : null; };
  const fileUrl = (id: string) => `${hostApi(code)}/media/${id}/file`, thumbUrl = (id: string) => `${hostApi(code)}/media/${id}/thumb`;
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
            <h1 className="heading-md break-words">{party?.name ?? 'Host dashboard'}</h1>
            <p id="summary" role="status" className="text-sm text-secondary">
              {!items ? 'Loading…' : items.length ? [party && formatDate(party.date), photos && count(photos, 'photo'), videos && count(videos, 'video'), formatBytes(bytes)].filter(Boolean).join(' · ') : 'Nothing shared yet'}
            </p>
          </div>
          {!!items?.length && <ButtonLink href={`${hostApi(code)}/download`} download color="primary" size="2xl"><DownloadSimple />Download all</ButtonLink>}
          {fromOrganizer && <ButtonLink href={`/organizer/#${code}`} color="secondary" variant="soft" size="2xl"><ChevronLeft />Organizer</ButtonLink>}
        </div>
      </header>
      <main className="max-w-6xl mx-auto px-5 py-5">
        {offline && <div className="appear mb-5"><Offline /></div>}
        {items?.length === 0 && (
          <div className="mt-[18vh]">
            <EmptyMessage fill="none">
              <EmptyMessage.Icon><CameraPhoto /></EmptyMessage.Icon>
              <EmptyMessage.Title>No photos yet</EmptyMessage.Title>
              <EmptyMessage.Description>Photos and videos appear here as guests take them.</EmptyMessage.Description>
            </EmptyMessage>
          </div>
        )}
        <ul id="grid" ref={grid} className="grid gap-x-3 gap-y-4 grid-cols-[repeat(auto-fill,minmax(min(150px,42vw),1fr))]">
          {items?.map((item) => (
            <li key={item.id} data-id={item.id}>
              <button onClick={() => morph(() => pictureOf(item.id), viewerPicture, () => setViewing(item.id))} aria-label={`${isVideo(item) ? 'Video' : 'Photo'} by ${guestName(item)}, ${taken(item)}`}
                className="press zoom-image block relative w-full aspect-square rounded-xl overflow-hidden bg-surface-secondary">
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
        <Viewer index={index} onGo={(to) => setViewing(items![to].id)}
          slides={items!.map((i) => ({ id: i.id, source: fileUrl(i.id), thumb: thumbUrl(i.id), video: isVideo(i), duration: i.duration, ratio: i.width / i.height, label: `${isVideo(i) ? 'Video' : 'Photo'} by ${guestName(i)}` }))}
          onClose={() => morph(viewerPicture, () => pictureOf(item.id), () => setViewing(null))}
          title={<><div className="font-medium truncate">{guestName(item)}</div><div className="text-secondary">{taken(item)} · {formatBytes(item.size)}</div></>}
          actions={<>
            <ButtonLink href={`${fileUrl(item.id)}?download`} download color="secondary" variant="soft" size="2xl" className="w-11 !px-0" aria-label={`Download ${noun(item)}`}><DownloadSimple /></ButtonLink>
            <Button color="danger" variant="soft" size="2xl" uniform onClick={() => askAndRemove(item)} aria-label={`Delete ${noun(item)}`}><Trash /></Button>
          </>} />
      ))(items![index])}
    </>
  );
}
