import { useEffect, useRef, type ReactNode } from 'react';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { ChevronLeft, ChevronRight, X } from '@openai/apps-sdk-ui/components/Icon';

interface ViewerProps {
  src: string; video: boolean; label: string;
  title?: ReactNode; actions: ReactNode; onClose: () => void;
  onPrevious?: () => void; onNext?: () => void;
}

/** One photo or video, full screen. Rendered only while open. */
export function Viewer({ src, video, label, title, actions, onClose, onPrevious, onNext }: ViewerProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const player = useRef<HTMLVideoElement>(null);
  const kind = video ? 'video' : 'photo';
  useEffect(() => { dialog.current!.showModal(); }, []);
  useEffect(() => {
    const element = player.current;
    element?.play().catch(() => {});
    return () => { element?.pause(); element?.removeAttribute('src'); element?.load(); }; // frees the file
  }, [src]);
  const media = 'absolute inset-0 w-full h-full object-contain pt-[calc(env(safe-area-inset-top,0px)+68px)] pb-[calc(env(safe-area-inset-bottom,0px)+84px)]';
  return (
    <dialog ref={dialog} id="viewer" data-theme="dark" aria-label={video ? 'Video' : 'Photo'}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onKeyDown={(e) => { if (e.target instanceof HTMLVideoElement) return; if (e.key === 'ArrowLeft') onPrevious?.(); if (e.key === 'ArrowRight') onNext?.(); }}
      className="fixed inset-0 m-0 w-screen h-dvh max-w-none max-h-none border-0 p-0 bg-black text-default">
      {video
        ? <video key={src} ref={player} src={src} aria-label={label} className={media} controls playsInline />
        : <img key={src} src={src} alt={label} className={media} />}
      <div className="absolute inset-x-5 flex items-center gap-4" style={{ top: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}>
        <Button color="secondary" variant="soft" size="2xl" uniform onClick={onClose} aria-label={`Close ${kind}`}><X /></Button>
        <div className="min-w-0 text-sm">{title}</div>
      </div>
      <div className="absolute inset-x-5 flex justify-center gap-4" style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 20px)' }}>
        {(onPrevious || onNext) && <Button color="secondary" variant="soft" size="2xl" uniform disabled={!onPrevious} onClick={onPrevious} aria-label="Newer"><ChevronLeft /></Button>}
        {actions}
        {(onPrevious || onNext) && <Button color="secondary" variant="soft" size="2xl" uniform disabled={!onNext} onClick={onNext} aria-label="Older"><ChevronRight /></Button>}
      </div>
    </dialog>
  );
}
