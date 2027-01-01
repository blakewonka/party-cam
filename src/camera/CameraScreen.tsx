import { useState, type RefObject } from 'react';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Flash, Images, Sun, Timer } from '@openai/apps-sdk-ui/components/Icon';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import { SegmentedControl } from '@openai/apps-sdk-ui/components/SegmentedControl';
import { MAX_NAME_LENGTH } from '../shared/media.ts';
import { FlashOff, FlipCamera } from '../ui/icons.tsx';
import './camera.css';
import { cameraState, type Controller, type Mode } from './controller.ts';
import { thumbUrl } from './files.ts';
import { agree, getGuest } from './guest.ts';
import { library } from './library.ts';

interface Props {
  refs: { video: RefObject<HTMLVideoElement | null>; preview: RefObject<HTMLCanvasElement | null>; frame: RefObject<HTMLDivElement | null>; focus: RefObject<HTMLDivElement | null> };
  controller: Controller | null;
  hidden: boolean;
  openGallery: () => void;
}

export function CameraScreen({ refs, controller, hidden, openGallery }: Props) {
  const s = cameraState.use();
  const newest = library.use().at(0);
  const live = s.status === 'live', counting = s.counting !== null;
  const locked = !live || s.recording;
  const control = { color: 'secondary', variant: 'soft', size: '3xl', iconSize: '2xl', uniform: true } as const;
  const on = { ...control, color: 'primary', variant: 'solid' } as const;

  return (
    <>
      <main id="camera" aria-label="Camera" hidden={hidden}>
        <div id="frame" ref={refs.frame}>
          <video id="video" ref={refs.video} playsInline muted aria-hidden="true" tabIndex={-1} />
          <canvas id="preview" ref={refs.preview} role="img" aria-label="Live camera preview" />
          <div id="glow" className={s.flash ? 'on' : ''} />
          <div id="shade" key={s.shots} className={s.shots ? 'blink' : ''} />
          {/* Moved by the controller while a finger is down. */}
          <div id="focus" ref={refs.focus} hidden><i /><div><Sun /></div></div>
          {live && s.zoom && <div id="zoom">{s.zoom}</div>}
          {s.recording && <div id="clock" role="timer">{s.clock}</div>}
          <div id="countdown" aria-live="assertive">{s.counting}</div>
          {(s.status === 'idle' || s.status === 'error') && <Notice problem={s.problem} start={() => controller?.start()} />}
        </div>

        <div id="controls">
          <div id="bar">
            <Button id="flash" {...(s.flash ? on : control)} className={s.flashAvailable ? '' : 'opacity-60'} disabled={locked}
              aria-pressed={s.flash} aria-label={s.flash ? 'Flash on' : 'Flash off'} onClick={controller?.toggleFlash}>
              {s.flash ? <Flash /> : <FlashOff />}
            </Button>
            <button id="shutter" className={`${counting ? 'counting' : ''} ${s.mode}`} disabled={!live} onClick={controller?.pressShutter}
              aria-label={counting ? 'Cancel timer' : s.recording ? 'Stop recording' : s.mode === 'video' ? 'Start recording' : 'Take photo'} />
            <Button id="timer" {...(s.timer ? on : control)} disabled={locked} aria-label={s.timer ? `Timer ${s.timer} seconds` : 'Timer off'} onClick={controller?.nextTimer}>
              {s.timer ? `${s.timer}s` : <Timer />}
            </Button>
            <button id="last" key={newest?.id} className={newest ? 'pop' : ''} aria-label="Open gallery" disabled={s.recording} onClick={openGallery}
              style={newest && { backgroundImage: `url("${thumbUrl(newest)}")` }}>
              {!newest && <Images width={24} height={24} />}
            </button>
            <div id="modes">
              <SegmentedControl value={s.mode} onChange={(mode: Mode) => controller?.setMode(mode)} aria-label="Camera mode" size="3xl" gutterSize="lg" pill disabled={s.recording}>
                <SegmentedControl.Option value="video">VIDEO</SegmentedControl.Option>
                <SegmentedControl.Option value="photo">PHOTO</SegmentedControl.Option>
              </SegmentedControl>
            </div>
            <Button id="flip" {...control} className={s.multiple ? '' : 'opacity-60'} disabled={locked}
              aria-label={`Switch to ${s.facing === 'user' ? 'back' : 'front'} camera`} onClick={controller?.flip}>
              <FlipCamera />
            </Button>
          </div>
        </div>
      </main>
      {s.screenFlash && <div id="screen-flash" />}
    </>
  );
}

/** The welcome, or what went wrong. */
function Notice({ problem, start }: { problem: [string, string] | null; start: () => void }) {
  const [name, setName] = useState(getGuest()?.name ?? '');
  return (
    <form id="notice" onSubmit={(e) => { e.preventDefault(); agree(name); start(); }}>
      <h1 className="heading-lg text-balance">{problem ? problem[0] : 'Party Cam'}</h1>
      <p className="text-secondary max-w-[32ch] text-pretty">
        {problem ? problem[1] : 'Take photos and videos for the party. The host will see everything you take here.'}
      </p>
      {!problem && (
        <div className="w-full max-w-65">
          <Input size="3xl" pill aria-label="Your name (optional)" placeholder="Your name (optional)" autoComplete="given-name" maxLength={MAX_NAME_LENGTH}
            value={name} onChange={(e) => setName(e.target.value)} />
        </div>
      )}
      <Button id="start" type="submit" color="primary" size="3xl">{problem ? 'Try again' : 'Start camera'}</Button>
    </form>
  );
}
