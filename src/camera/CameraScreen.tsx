import { useState, type RefObject } from 'react';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Flash, Images, Sun, Timer } from '@openai/apps-sdk-ui/components/Icon';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import { SegmentedControl } from '@openai/apps-sdk-ui/components/SegmentedControl';
import type { Item } from '../engine/store.ts';
import { MAX_NAME_LENGTH } from '../shared/media.ts';
import type { PartyInfo } from '../shared/party.ts';
import { FlashOff, FlipCamera } from '../ui/icons.tsx';
import './camera.css';
import { cameraState, type Controller, type Mode } from './controller.ts';
import { thumbUrl } from './files.ts';
import { agree, getGuest } from './guest.ts';
import { standalone } from './standalone.ts';

interface Props {
  party: PartyInfo;
  newest: Item | undefined;
  refs: { video: RefObject<HTMLVideoElement | null>; preview: RefObject<HTMLCanvasElement | null>; frame: RefObject<HTMLDivElement | null>; focus: RefObject<HTMLDivElement | null> };
  controller: Controller | null;
  hidden: boolean;
  openGallery: () => void;
}

export function CameraScreen({ party, newest, refs, controller, hidden, openGallery }: Props) {
  const s = cameraState.use(), [turns, setTurns] = useState(0);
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
          {live && s.zoom && <div id="zoom" className="appear">{s.zoom}</div>}
          {s.recording && <div id="clock" role="timer" className="appear">{s.clock}</div>}
          <div id="countdown" aria-live="assertive">{counting && <span key={s.counting}>{s.counting}</span>}</div>
          {party.state !== 'open' ? <Waiting party={party} openGallery={newest && openGallery} />
            : (s.status === 'idle' || s.status === 'error') && <Notice party={party} problem={s.problem} start={() => controller?.start()} />}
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
              {party.allowVideo && <SegmentedControl value={s.mode} onChange={(mode: Mode) => controller?.setMode(mode)} aria-label="Camera mode" size="3xl" gutterSize="lg" pill disabled={s.recording}>
                <SegmentedControl.Option value="video">VIDEO</SegmentedControl.Option>
                <SegmentedControl.Option value="photo">PHOTO</SegmentedControl.Option>
              </SegmentedControl>}
            </div>
            <Button id="flip" {...control} className={s.multiple ? '' : 'opacity-60'} disabled={locked}
              aria-label={`Switch to ${s.facing === 'user' ? 'back' : 'front'} camera`} onClick={() => { if (s.multiple) setTurns(turns + 1); controller?.flip(); }}>
              <FlipCamera className="turn" style={{ transform: `rotate(${turns * 180}deg)` }} />
            </Button>
          </div>
        </div>
      </main>
      {s.screenFlash && <div id="screen-flash" />}
    </>
  );
}

/** The welcome, or what went wrong. */
function Notice({ party, problem, start }: { party: PartyInfo; problem: [string, string] | null; start: () => void }) {
  const [name, setName] = useState(getGuest()?.name ?? '');
  return (
    <form id="notice" className="enter-up" onSubmit={(e) => { e.preventDefault(); agree(name, party.code); start(); }}>
      <h1 className="heading-lg text-balance">{problem ? problem[0] : party.name}</h1>
      {!problem && party.welcome && <p className="max-w-[36ch] text-pretty whitespace-pre-line">{party.welcome}</p>}
      <p className="text-secondary max-w-[32ch] text-pretty">
        {problem ? problem[1] : standalone ? 'Take photos and videos right from your browser. They stay on your phone.' : `Take photos${party.allowVideo ? ' and videos' : ''} for the party. Everyone with the party code can see what you take here.`}
      </p>
      {!problem && !standalone && (
        <div className="w-full max-w-65">
          <Input size="3xl" pill aria-label="Your name (optional)" placeholder="Your name (optional)" autoComplete="given-name" maxLength={MAX_NAME_LENGTH}
            value={name} onChange={(e) => setName(e.target.value)} />
        </div>
      )}
      <Button id="start" type="submit" color="primary" size="3xl">{problem ? 'Try again' : 'Start camera'}</Button>
    </form>
  );
}

/** Before the party starts and after it ends. */
function Waiting({ party, openGallery }: { party: PartyInfo; openGallery?: () => void }) {
  return (
    <div id="notice" role="status" className="enter-up">
      <h1 className="heading-lg text-balance">{party.name}</h1>
      <p className="text-secondary max-w-[32ch] text-pretty">
        {party.state === 'upcoming' ? 'The party hasn’t started yet. The camera opens here as soon as it does.' : 'The party is over. Thanks for taking photos!'}
      </p>
      {openGallery && <Button color="primary" size="3xl" onClick={openGallery}>See your photos</Button>}
    </div>
  );
}
