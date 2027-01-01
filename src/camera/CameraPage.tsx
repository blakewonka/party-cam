import { useEffect, useRef, useState } from 'react';
import type { Item } from '../engine/store.ts';
import { isVideoType } from '../shared/media.ts';
import { ConfirmDialog } from '../ui/Confirm.tsx';
import { toast, Toaster } from '../ui/Toast.tsx';
import { CameraScreen } from './CameraScreen.tsx';
import { cameraState, createController, type Controller } from './controller.ts';
import { download } from './files.ts';
import { Gallery } from './Gallery.tsx';
import { add, library, loadLibrary } from './library.ts';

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

export function CameraPage() {
  const [view, setView] = useState<'camera' | 'gallery'>('camera');
  const [controller, setController] = useState<Controller | null>(null);
  const video = useRef<HTMLVideoElement>(null), preview = useRef<HTMLCanvasElement>(null);
  const frame = useRef<HTMLDivElement>(null), focus = useRef<HTMLDivElement>(null);
  const { status, recording } = cameraState.use();
  const { length } = library.use();

  useEffect(() => {
    setController(createController({ video: video.current!, preview: preview.current!, frame: frame.current!, focus: focus.current! }, save));
    loadLibrary().catch(console.error);
  }, []);
  useEffect(() => { controller?.setVisible(view === 'camera'); }, [controller, view]);
  // The current state, for styles and tests.
  useEffect(() => {
    document.body.dataset.camera = status;
    document.body.dataset.photos = String(length);
    document.body.toggleAttribute('data-recording', recording);
  }, [status, length, recording]);

  return (
    <>
      <CameraScreen refs={{ video, preview, frame, focus }} controller={controller} hidden={view !== 'camera'} openGallery={() => setView('gallery')} />
      {view === 'gallery' && <Gallery close={() => setView('camera')} />}
      <ConfirmDialog />
      <Toaster />
    </>
  );
}
