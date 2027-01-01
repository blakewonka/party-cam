import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { PauseSm, PlaySm, SoundOffSpeaker, SoundOnReadOutLoudSpeaker } from '@openai/apps-sdk-ui/components/Icon';
import { LoadingIndicator } from '@openai/apps-sdk-ui/components/Indicator';
import { formatDuration } from '../shared/media.ts';
import { createState } from './state.ts';

const sound = createState(true); // stays as chosen from one video to the next

interface VideoPlayerProps {
  src: string; label: string;
  /** In ms. Recordings often don't contain their own length, so the browser can't always tell. */
  duration?: number | null;
  /** Plays by itself while true, and pauses when it no longer is. */
  active: boolean;
  /** A square from its middle, until the video has a picture itself. */
  thumb: string;
  /** Width divided by height. */
  ratio: number;
}

/** A video with our own controls. It plays one file: give another one its own key. */
export function VideoPlayer({ src, label, duration, active: here, thumb, ratio }: VideoPlayerProps) {
  const video = useRef<HTMLVideoElement>(null);
  const toggleButton = useRef<HTMLButtonElement>(null);
  const scrub = useRef<{ resume: boolean } | null>(null);
  const nextSeek = useRef<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);
  const [waiting, setWaiting] = useState(true);
  const [failed, setFailed] = useState(false);
  const [time, setTime] = useState(0);
  const [ownLength, setOwnLength] = useState(NaN);
  const audible = sound.use();
  const total = Number.isFinite(ownLength) ? ownLength : (duration ?? 0) / 1000;
  const shown = Math.min(time, total), progress = total ? shown / total : 0;

  const play = () => { video.current!.play().catch(() => setWaiting(false)); }; // refused: offer the play button
  const toggle = () => { if (video.current!.paused) play(); else video.current!.pause(); };
  const follow = () => { const v = video.current; if (v && !scrub.current) setTime(v.ended ? Infinity : v.currentTime); };

  useEffect(() => {
    const element = video.current!;
    return () => { element.pause(); element.removeAttribute('src'); element.load(); }; // frees the file
  }, []);
  useEffect(() => { if (here) play(); else video.current!.pause(); }, [here]);
  // The browser reports the time only four times a second, too coarse for a smooth bar.
  useEffect(() => {
    if (!playing) return;
    let frame = requestAnimationFrame(function tick() { follow(); frame = requestAnimationFrame(tick); });
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  /** One seek at a time: while dragging, only the latest place counts. */
  const seek = (to: number) => {
    setTime(to);
    if (video.current!.seeking) nextSeek.current = to; else video.current!.currentTime = to;
  };
  const onSeeked = () => {
    if (nextSeek.current !== null) video.current!.currentTime = nextSeek.current;
    nextSeek.current = null;
    follow();
  };
  const seekToPointer = (e: PointerEvent<HTMLDivElement>) => {
    const { left, width } = e.currentTarget.getBoundingClientRect();
    seek(Math.min(1, Math.max(0, (e.clientX - left) / width)) * total);
  };
  const startScrub = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button || scrub.current || !total) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    scrub.current = { resume: !video.current!.paused };
    setScrubbing(true);
    video.current!.pause();
    seekToPointer(e);
  };
  const endScrub = () => {
    const resume = scrub.current?.resume;
    scrub.current = null;
    setScrubbing(false);
    // At the very end, playing would start over.
    if (resume && video.current && shown < total) play();
  };

  const active = playing || (scrubbing && !!scrub.current?.resume);
  const icon = { color: 'secondary', variant: 'ghost', size: '2xl', uniform: true } as const;
  return (
    <>
      <div className="absolute inset-x-0 grid place-items-center [container-type:size]" onClick={() => { if (!failed) { toggle(); toggleButton.current?.focus(); } }}
        style={{ top: 'calc(env(safe-area-inset-top, 0px) + 68px)', bottom: 'calc(env(safe-area-inset-bottom, 0px) + 132px)' }}>
        <img src={thumb} alt="" className="absolute aspect-square" style={{ width: `calc(min(100cqw, ${100 * ratio}cqh) * ${Math.min(1, 1 / ratio)})` }} />
        <video ref={video} src={src} aria-label={label} className="absolute inset-0 size-full object-contain" playsInline muted={!audible}
          onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => { setPlaying(false); follow(); }}
          onWaiting={() => setWaiting(true)} onPlaying={() => setWaiting(false)} onCanPlay={() => setWaiting(false)}
          onTimeUpdate={follow} onSeeked={onSeeked} onDurationChange={(e) => setOwnLength(e.currentTarget.duration)}
          onError={() => { setFailed(true); setPlaying(false); }} />
        {failed
          ? <p role="alert" className="relative px-5 text-center text-secondary">This video can’t be played here. Try downloading it.</p>
          : waiting && here
            ? <span className="relative text-white"><LoadingIndicator size={36} /></span>
            : <span aria-hidden="true" className={`relative grid place-items-center size-18 rounded-full bg-black/55 text-white pointer-events-none transition-[opacity,scale] duration-150 ease-out motion-reduce:transition-none ${active || scrubbing ? 'opacity-0 scale-90' : ''}`}><PlaySm width={40} height={40} /></span>}
      </div>
      {!failed && (
        <div className="absolute inset-x-5 mx-auto max-w-2xl flex items-center gap-1" style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 76px)' }}>
          <Button {...icon} iconSize="2xl" className="!text-white" ref={toggleButton} onClick={toggle} aria-label={active ? 'Pause' : 'Play'}>{active ? <PauseSm /> : <PlaySm />}</Button>
          <span className="min-w-9 text-center text-sm tabular-nums">{formatDuration(shown * 1000)}</span>
          <div data-scrubber className="relative flex-1 h-11 mx-2 flex items-center cursor-pointer touch-none select-none"
            onPointerDown={startScrub} onPointerMove={(e) => { if (scrub.current) seekToPointer(e); }} onLostPointerCapture={endScrub}>
            {/* For keyboards and screen readers; the bar below is what you see and drag. */}
            <input type="range" aria-label="Position" aria-valuetext={`${formatDuration(shown * 1000)} of ${formatDuration(total * 1000)}`} min={0} max={Math.max(1, Math.ceil(total))} step={1}
              value={Math.round(shown)} onChange={(e) => seek(Math.min(total, e.target.valueAsNumber))} className="peer absolute inset-0 opacity-0 pointer-events-none" />
            <div className="w-full h-1.5 rounded-full bg-white/25 overflow-hidden peer-focus-visible:outline-2 peer-focus-visible:outline-white peer-focus-visible:outline-offset-4">
              <div className="h-full bg-white origin-left" style={{ transform: `scaleX(${progress})` }} />
            </div>
            <div className={`absolute size-4 -ml-2 rounded-full bg-white shadow transition-[scale] duration-150 ease-out motion-reduce:transition-none ${scrubbing ? 'scale-125' : ''}`} style={{ left: `${progress * 100}%` }} />
          </div>
          <span className="min-w-9 text-center text-sm tabular-nums text-secondary">{formatDuration(total * 1000)}</span>
          <Button {...icon} onClick={() => sound.set(!audible)} aria-label={audible ? 'Mute' : 'Unmute'}>{audible ? <SoundOnReadOutLoudSpeaker /> : <SoundOffSpeaker />}</Button>
        </div>
      )}
    </>
  );
}
