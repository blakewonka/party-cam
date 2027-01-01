import { useRef, useState, type ReactNode } from 'react';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Camera, CameraPhoto, Check, ChevronLeft, Clock, DownloadSimple, Lock, Share, SquareCheckCheckboxChecked, Trash, Warning, X } from '@openai/apps-sdk-ui/components/Icon';
import { EmptyMessage } from '@openai/apps-sdk-ui/components/EmptyMessage';
import type { Item } from '../engine/store.ts';
import { formatDuration, isVideoType } from '../shared/media.ts';
import { confirmDelete } from '../ui/Confirm.tsx';
import { Presence, morph, useLeaving, useListMotion } from '../ui/motion.tsx';
import { toast } from '../ui/Toast.tsx';
import { Viewer, viewerPicture } from '../ui/Viewer.tsx';
import { canShare, download, shareFiles, thumbUrl } from './files.ts';
import { remove } from './library.ts';
import { standalone } from './standalone.ts';

const isVideo = (item: Item) => isVideoType(item.blob.type);
const noun = (item: Item) => (isVideo(item) ? 'video' : 'photo');

const SHARING = {
  waiting: { icon: Clock, text: 'waiting to be shared' },
  refused: { icon: Warning, text: 'not shared' },
  private: { icon: Lock, text: 'only on this phone' },
  shared: null,
};
const sharing = (item: Item) => (standalone ? null : SHARING[item.upload ?? 'private']);

async function askAndRemove(items: Item[]) {
  const what = items.length === 1 ? `this ${noun(items[0])}` : `${items.length} ${items.every(isVideo) ? 'videos' : items.some(isVideo) ? 'items' : 'photos'}`;
  const seen = items.some((item) => item.upload === 'shared' || item.upload === 'waiting');
  if (!(await confirmDelete(`Delete ${what}?`, `${seen ? 'The host won’t be able to see it anymore either. ' : ''}This can’t be undone.`))) return false;
  try {
    await remove(new Set(items.map((item) => item.id)));
    return true;
  } catch {
    toast('Couldn’t delete. Please try again.');
    return false;
  }
}

export function Gallery({ items, close }: { items: readonly Item[]; close: () => void }) {
  const [selected, setSelected] = useState<ReadonlySet<string> | null>(null);
  const [viewing, setViewing] = useState<string | null>(null), grid = useRef<HTMLDivElement>(null);
  useListMotion(grid, items);
  const shown = items.findIndex(({ id }) => id === viewing);
  const chosen = items.filter((item) => selected?.has(item.id));
  const toggle = (id: string) => setSelected((old) => { const next = new Set(old); if (!next.delete(id)) next.add(id); return next; });
  const icon = { color: 'secondary', variant: 'soft', size: '2xl', uniform: true } as const;

  return (
    <section id="gallery" aria-label="Gallery" className="enter-up h-dvh overflow-y-auto text-default" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 130px)' }}>
      <header className="sticky top-0 z-1 flex justify-between items-center bg-surface px-5 pb-3" style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}>
        <Button {...icon} onClick={close} aria-label="Back"><ChevronLeft /></Button>
        <Button color={selected ? 'primary' : 'secondary'} variant={selected ? 'solid' : 'soft'} size="2xl" disabled={!items.length} onClick={() => setSelected(selected ? null : new Set())}>
          {selected ? <><X />Cancel</> : <><SquareCheckCheckboxChecked />Select photos</>}
        </Button>
      </header>
      {items.length > 0 && <SharingStatus items={items} />}
      <div id="grid" ref={grid} className="grid grid-cols-3 gap-px max-w-[900px] mx-auto">
        {items.map((item) => <Tile key={item.id} item={item} pressed={selected?.has(item.id)} onClick={() => (selected ? toggle(item.id) : morph(() => pictureOf(item), viewerPicture, () => setViewing(item.id)))} />)}
      </div>
      {!items.length && (
        <div className="mt-[25vh]">
          <EmptyMessage fill="none">
            <EmptyMessage.Icon><CameraPhoto /></EmptyMessage.Icon>
            <EmptyMessage.Title>No photos yet</EmptyMessage.Title>
            <EmptyMessage.Description>Photos and videos you take appear here.</EmptyMessage.Description>
          </EmptyMessage>
        </div>
      )}
      {!selected && (
        <div className="fixed left-1/2 -translate-x-1/2" style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 30px)' }}>
          <Button color="primary" size="3xl" iconSize="2xl" uniform className="scale-125" onClick={close} aria-label="Back to camera"><Camera /></Button>
        </div>
      )}
      <Presence>{selected && <SelectionBar>
          <span aria-live="polite" className="flex-1">{chosen.length} selected</span>
          {canShare && <Button {...icon} disabled={!chosen.length} onClick={() => shareFiles(chosen)} aria-label="Share selected"><Share /></Button>}
          <Button {...icon} disabled={!chosen.length} onClick={() => download(chosen)} aria-label="Download selected"><DownloadSimple /></Button>
          <Button {...icon} color="danger" disabled={!chosen.length} onClick={async () => { if (await askAndRemove(chosen)) setSelected(null); }} aria-label="Delete selected"><Trash /></Button>
      </SelectionBar>}</Presence>
      {shown >= 0 && <ItemViewer items={items} index={shown} go={(to) => setViewing(items[to].id)} close={() => morph(viewerPicture, () => pictureOf(items[shown]), () => setViewing(null))} />}
    </section>
  );
}

const SelectionBar = ({ children }: { children: ReactNode }) => (
  <div id="selection" data-leaving={useLeaving() || undefined} className="from-bottom fixed inset-x-0 bottom-0 flex items-center gap-3 bg-surface border-t border-subtle px-5 pt-3.5" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 20px)' }}>{children}</div>
);

/** Where opening a photo starts. Videos have a player around them, so they just fade. */
const pictureOf = (item: Item | null) => (item && !isVideo(item) ? document.querySelector(`#grid [data-id="${item.id}"] img`) : null);

/** One line on what the host can see. */
function SharingStatus({ items }: { items: readonly Item[] }) {
  if (standalone) return <p id="sharing" className="text-sm text-secondary text-center text-balance px-5 pb-3">Only on this phone. Save the ones you want to keep.</p>;
  const count = (upload: Item['upload']) => items.filter((item) => item.upload === upload).length;
  const waiting = count('waiting'), refused = count('refused'), hidden = count(undefined);
  const parts = [waiting && `${waiting} waiting to be shared`, refused && `${refused} couldn’t be shared`, hidden && `${hidden} only on this phone`].filter(Boolean);
  return (
    <p id="sharing" role="status" className="flex items-center justify-center gap-1.5 text-sm text-secondary px-5 pb-3">
      {parts.length ? parts.join(' · ') : <><Check width={16} height={16} />All shared with the host</>}
    </p>
  );
}

function Tile({ item, pressed, onClick }: { item: Item; pressed?: boolean; onClick: () => void }) {
  const state = sharing(item), label = `${item.facing === 'user' ? 'Front' : 'Back'} camera ${noun(item)}, ${new Date(item.createdAt).toLocaleString()}`;
  return (
    <button data-id={item.id} onClick={onClick} aria-pressed={pressed} aria-label={state ? `${label}, ${state.text}` : label}
      className="press zoom-image relative aspect-square overflow-hidden bg-surface-secondary focus-visible:-outline-offset-3">
      <img src={thumbUrl(item)} alt="" className={`size-full object-cover ${pressed ? 'opacity-50' : ''}`} />
      {isVideo(item) && <span className="absolute left-2 bottom-1.5 text-xs font-semibold tabular-nums text-white [text-shadow:0_0_4px_#000,0_0_2px_#000]">{formatDuration(item.duration!)}</span>}
      {state && <span className="absolute left-1.5 top-1.5 grid place-items-center size-6 rounded-full bg-black/60 text-white"><state.icon width={14} height={14} /></span>}
      {pressed !== undefined && (
        <span className={`appear absolute right-2 bottom-2 grid place-items-center size-6 rounded-full border-2 border-white ${pressed ? 'bg-white text-black' : 'bg-black/35'}`}>{pressed && <Check width={14} height={14} className="check" />}</span>
      )}
    </button>
  );
}

function ItemViewer({ items, index, go, close }: { items: readonly Item[]; index: number; go: (index: number) => void; close: () => void }) {
  const item = items[index];
  const slides = items.map((i) => ({
    id: i.id, source: i.blob, thumb: thumbUrl(i), video: isVideo(i), duration: i.duration, ratio: i.width / i.height,
    label: `${isVideo(i) ? 'Video' : 'Photo'} taken ${new Date(i.createdAt).toLocaleString()}`,
  }));
  const kind = noun(item), state = sharing(item);
  const icon = { color: 'secondary', variant: 'soft', size: '2xl', uniform: true } as const;
  return (
    <Viewer slides={slides} index={index} onGo={go} onClose={close}
      title={state && <span className="text-secondary">{item.reason ?? `${state.text[0].toUpperCase()}${state.text.slice(1)}`}</span>}
      actions={<>
        {canShare && <Button {...icon} onClick={() => shareFiles([item])} aria-label={`Share ${kind}`}><Share /></Button>}
        <Button {...icon} onClick={() => download([item])} aria-label={`Download ${kind}`}><DownloadSimple /></Button>
        <Button {...icon} color="danger" onClick={async () => { if (await askAndRemove([item])) close(); }} aria-label={`Delete ${kind}`}><Trash /></Button>
      </>} />
  );
}
