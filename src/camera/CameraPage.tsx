import { useEffect, useRef, useState } from 'react';
import type { Item } from '../engine/store.ts';
import { isVideoType } from '../shared/media.ts';
import type { PartyInfo } from '../shared/party.ts';
import { ConfirmDialog } from '../ui/Confirm.tsx';
import { CodeForm, codeInAddress, useParty } from '../ui/party.tsx';
import { toast, Toaster } from '../ui/Toast.tsx';
import { CameraScreen } from './CameraScreen.tsx';
import { cameraState, createController, type Controller } from './controller.ts';
import { download } from './files.ts';
import { Gallery } from './Gallery.tsx';
import { hasAgreed } from './guest.ts';
import { nobody, standalone } from './standalone.ts';
import { add, foundFirstParty, itemsAt, library, loadLibrary } from './library.ts';

/** Resolves true if it was saved; otherwise the person has been told. */
async function save(item: Item) {
  try {
    await add(item);
  } catch (error) {
    const kind = isVideoType(item.blob.type) ? 'video' : 'photo';
    const full = (error as Error)?.name === 'QuotaExceededError';
    toast(full ? `Phone storage is full. This ${kind} isn’t saved.` : `This ${kind} couldn’t be saved here.`, { label: 'Download', run: () => download([item]) });
    return false;
  }
  if (library.get().length === 1) navigator.storage?.persist?.().catch(() => {});
  return true;
}

const code = codeInAddress();

export function CameraPage() {
  if (standalone) return <Party party={nobody} />;
  return code ? <PartyGate code={code} /> : <CodeForm page="camera" />;
}

function PartyGate({ code }: { code: string }) {
  const { party, problem } = useParty(code);
  if (party) return <Party party={party} />;
  if (problem === 'unknown') return <CodeForm page="camera" wrong />;
  return <main className="min-h-dvh grid place-content-center p-5 text-center text-secondary" role="status">{problem === 'offline' ? 'No connection. This page opens as soon as it’s back.' : 'Loading…'}</main>;
}

function Party({ party }: { party: PartyInfo }) {
  const [view, setView] = useState<'camera' | 'gallery'>('camera');
  const [controller, setController] = useState<Controller | null>(null);
  const video = useRef<HTMLVideoElement>(null), preview = useRef<HTMLCanvasElement>(null);
  const frame = useRef<HTMLDivElement>(null), focus = useRef<HTMLDivElement>(null);
  const { status, recording } = cameraState.use();
  const items = itemsAt(party, library.use()), { length } = items;
  const open = party.state === 'open';

  useEffect(() => {
    setController(createController({ video: video.current!, preview: preview.current!, frame: frame.current!, focus: focus.current! }, (item) => save(standalone ? item : { ...item, party: party.code })));
    loadLibrary().catch(console.error);
  }, []);
  useEffect(() => { if (party.first) foundFirstParty(party.code); }, [party.first, party.code]);
  useEffect(() => {
    if (!controller) return;
    if (!open) controller.stop();
    else if (hasAgreed(party.code)) controller.startIfAllowed();
  }, [controller, open, party.code]);
  useEffect(() => { if (!party.allowVideo) controller?.setMode('photo'); }, [controller, party.allowVideo]);
  useEffect(() => { controller?.setVisible(view === 'camera'); }, [controller, view]);
  // The current state, for styles and tests.
  useEffect(() => {
    document.body.dataset.camera = status;
    document.body.dataset.photos = String(length);
    document.body.toggleAttribute('data-recording', recording);
  }, [status, length, recording]);

  return (
    <>
      <CameraScreen party={party} newest={items.at(0)} refs={{ video, preview, frame, focus }} controller={controller} hidden={view !== 'camera'} openGallery={() => setView('gallery')} />
      {view === 'gallery' && <Gallery items={items} close={() => setView('camera')} />}
      <ConfirmDialog />
      <Toaster />
    </>
  );
}
