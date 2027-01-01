import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { ChevronLeft, ChevronRight, X } from '@openai/apps-sdk-ui/components/Icon';
import { VideoPlayer } from './VideoPlayer.tsx';

export interface Slide {
  id: string; label: string; video: boolean;
  /** Where the file is, or the file itself. */
  source: string | Blob;
  /** A small square from its middle. */
  thumb: string;
  /** Of a video, in ms. */
  duration?: number | null;
  /** Width divided by height, known before the file is loaded. */
  ratio: number;
}

interface ViewerProps {
  slides: readonly Slide[];
  /** Which one is shown, and what to do when people move to another. */
  index: number; onGo: (index: number) => void;
  /** For the one that's shown. */
  title?: ReactNode; actions: ReactNode;
  onClose: () => void;
}

const GAP = 20; // black between two photos while swiping

/** The photo that's shown, for growing out of the grid and back. Videos have a player around them, so they just fade. */
export const viewerPicture = () => document.querySelector('#viewer img[data-current]');

/** Photos and videos, full screen and side by side: swipe to get to the next. Rendered only while open. */
export function Viewer({ slides, index, onGo, title, actions, onClose }: ViewerProps) {
  const dialog = useRef<HTMLDialogElement>(null), strip = useRef<HTMLDivElement>(null), closeButton = useRef<HTMLButtonElement>(null);
  const { id, video } = slides[index], kind = video ? 'video' : 'photo', many = slides.length > 1;
  const opened = useRef(id);
  /** What the strip shows as far as we know; `width` tells its own movement from a turned phone. */
  const at = useRef({ index: -1, width: 0 });
  const show = (to: number) => {
    const { clientWidth: width } = strip.current!;
    at.current = { index: to, width };
    strip.current!.scrollLeft = to * (width + GAP);
  };

  useLayoutEffect(() => {
    dialog.current!.showModal();
    (dialog.current!.querySelector<HTMLElement>('[data-slide]:not([inert]) button') ?? closeButton.current!).focus({ preventScroll: true });
    const sized = new ResizeObserver(() => { if (strip.current!.clientWidth !== at.current.width) show(at.current.index); });
    sized.observe(strip.current!);
    return () => sized.disconnect();
  }, []);
  // Moved by a button, or by photos that came or went. A swipe is there already.
  useLayoutEffect(() => { if (index !== at.current.index) show(index); }, [index]);
  useEffect(() => {
    // The grid follows along behind, so closing ends at the right place.
    if (id !== opened.current) document.querySelector(`#grid [data-id="${id}"]`)?.scrollIntoView({ block: 'nearest' });
    // The last video's buttons went away with the keyboard's place on them.
    if (!dialog.current!.contains(document.activeElement) || document.activeElement?.closest('[inert]')) dialog.current!.focus({ preventScroll: true });
  }, [id]);

  const onScroll = () => {
    const { clientWidth: width, scrollLeft } = strip.current!;
    if (width !== at.current.width) return;
    const to = Math.min(slides.length - 1, Math.max(0, Math.round(scrollLeft / (width + GAP))));
    if (to !== at.current.index) { at.current.index = to; onGo(to); }
  };
  const go = (by: number) => { if (slides[index + by]) onGo(index + by); };

  return (
    <dialog ref={dialog} id="viewer" data-theme="dark" tabIndex={-1} aria-label={video ? 'Video' : 'Photo'}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onKeyDown={(e) => {
        if (e.target instanceof HTMLInputElement || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
        e.preventDefault(); // or the strip would scroll as well
        go(e.key === 'ArrowLeft' ? -1 : 1);
      }}
      className="fixed inset-0 m-0 w-screen h-dvh max-w-none max-h-none border-0 p-0 bg-black text-default outline-none">
      {/* The browser's own scrolling: it follows the finger exactly and can be caught halfway. */}
      <div ref={strip} id="strip" tabIndex={-1} onScroll={onScroll} style={{ gap: GAP }}
        className="absolute inset-0 flex overflow-x-auto overflow-y-hidden snap-x snap-mandatory overscroll-contain outline-none [scrollbar-width:none]">
        {slides.map((slide, i) => (
          <div key={slide.id} data-slide={slide.id} inert={i !== index} aria-hidden={i !== index} className="relative shrink-0 w-full h-full snap-start snap-always">
            {Math.abs(i - index) <= 1 && <SlideContent slide={slide} current={i === index} />}
          </div>
        ))}
      </div>
      <div className="absolute inset-x-5 flex items-center gap-4 pointer-events-none *:pointer-events-auto" style={{ top: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}>
        <Button ref={closeButton} color="secondary" variant="soft" size="2xl" uniform onClick={onClose} aria-label={`Close ${kind}`}><X /></Button>
        <div className="min-w-0 text-sm">{title}</div>
      </div>
      <div className="absolute inset-x-5 flex justify-center gap-3 pointer-events-none *:pointer-events-auto" style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 20px)' }}>
        {many && <Button color="secondary" variant="soft" size="2xl" uniform disabled={!index} onClick={() => go(-1)} aria-label="Newer"><ChevronLeft /></Button>}
        {actions}
        {many && <Button color="secondary" variant="soft" size="2xl" uniform disabled={index === slides.length - 1} onClick={() => go(1)} aria-label="Older"><ChevronRight /></Button>}
      </div>
    </dialog>
  );
}

/** Only for the one that's shown and its neighbours, so a long party doesn't fill the phone's memory. */
function SlideContent({ slide: { source, thumb, label, video, duration, ratio }, current }: { slide: Slide; current: boolean }) {
  const [src] = useState(() => (typeof source === 'string' ? source : URL.createObjectURL(source))); // a slide keeps its file
  useEffect(() => () => { if (src.startsWith('blob:')) URL.revokeObjectURL(src); }, [src]);
  if (video) return <VideoPlayer src={src} label={label} duration={duration} active={current} thumb={thumb} ratio={ratio} />;
  return (
    // The picture's box is exactly the picture, so it can grow out of the grid.
    <div className="absolute inset-x-0 grid place-items-center [container-type:size]" style={{ top: 'calc(env(safe-area-inset-top, 0px) + 68px)', bottom: 'calc(env(safe-area-inset-bottom, 0px) + 84px)' }}>
      <img src={src} alt={label} data-current={current || undefined} draggable={false} style={{ width: `min(100cqw, ${100 * ratio}cqh)`, aspectRatio: ratio }} />
    </div>
  );
}
