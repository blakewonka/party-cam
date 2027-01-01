// Runs the camera screen: opening cameras, gestures, photos and videos. It draws into the
// elements it is given and reports everything React shows as one snapshot.
import { Camera } from '../engine/camera.ts';
import { clamp, cropRect, digitalZoom, formatZoom, lensFor, nativeZoom, planZoom, videoSize, type Lens, type ZoomPlan } from '../engine/logic.ts';
import { canRecord, record, type Recording } from '../engine/recorder.ts';
import { Renderer, type Look } from '../engine/renderer.ts';
import type { Item } from '../engine/store.ts';
import { formatDuration, type Facing } from '../shared/media.ts';
import { createState } from '../ui/state.ts';
import { toast } from '../ui/Toast.tsx';
import { newId } from './guest.ts';

export type Mode = 'photo' | 'video';
export interface Snapshot {
  status: 'idle' | 'starting' | 'live' | 'error';
  problem: [title: string, text: string] | null;
  facing: Facing;
  /** More than one camera to switch between. */
  multiple: boolean;
  flash: boolean;
  flashAvailable: boolean;
  /** Seconds to wait before a photo or video. */
  timer: number;
  /** Seconds left, while counting down. */
  counting: number | null;
  mode: Mode;
  recording: boolean;
  /** Time recorded so far. */
  clock: string;
  /** Shown while zoomed, like "2×". */
  zoom: string | null;
  /** The whole screen is lit for a front photo. */
  screenFlash: boolean;
  /** Counts photos, to replay the shutter effect. */
  shots: number;
}

const PROBLEMS: Record<string, [string, string]> = {
  NotAllowedError: ['Camera access is off', 'Allow camera access for this site in your browser settings, then try again.'],
  NotFoundError: ['No camera found', 'Connect a camera or open this page on your phone.'],
  NotReadableError: ['The camera is busy', 'Another app may be using it. Close that app and try again.'],
  NotSupportedError: ['This browser can’t run the camera', 'Open this page over HTTPS in an up-to-date Safari or Chrome.'],
  Ended: ['The camera stopped', 'Start it again to keep taking photos.'],
};
const TIMERS = [0, 3, 10];
const OPTIONS = 'party-cam-options';
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function savedTimer() {
  try { const { timer } = JSON.parse(localStorage.getItem(OPTIONS)!); return TIMERS.includes(timer) ? timer as number : 0; } catch { return 0; }
}

const toJpeg = (canvas: HTMLCanvasElement, quality: number) => new Promise<Blob>((resolve, reject) => {
  canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not encode the photo'))), 'image/jpeg', quality);
});

/** A small square JPEG for galleries. */
function makeThumb(canvas: HTMLCanvasElement) {
  const thumb = Object.assign(document.createElement('canvas'), { width: 360, height: 360 });
  const side = Math.min(canvas.width, canvas.height);
  thumb.getContext('2d')!.drawImage(canvas, (canvas.width - side) / 2, (canvas.height - side) / 2, side, side, 0, 0, 360, 360);
  return toJpeg(thumb, 0.8);
}

interface Elements { video: HTMLVideoElement; preview: HTMLCanvasElement; frame: HTMLElement; focus: HTMLElement }
export type Controller = ReturnType<typeof createController>;
export const cameraState = createState<Snapshot>({
  status: 'idle', problem: null, facing: 'environment', multiple: true, flash: false, flashAvailable: true, timer: savedTimer(),
  counting: null, mode: 'photo', recording: false, clock: '0:00', zoom: null, screenFlash: false, shots: 0,
});

/** `save` keeps a finished photo or video and resolves true if that worked. */
export function createController({ video, preview, frame, focus: box }: Elements, save: (item: Item) => Promise<boolean>) {
  const get = cameraState.get;
  const set = (patch: Partial<Snapshot>) => cameraState.set({ ...get(), ...patch });
  const isLive = () => get().status === 'live';

  // value: 1 is the main lens; native: what the camera itself is currently zoomed to.
  const zoom: { value: number; native: number | null; plan: ZoomPlan | null; lens: Lens | null } = { value: 1, native: null, plan: null, lens: null };
  const camera = new Camera(video, () => showProblem({ name: 'Ended' }));
  let ev = 0;
  let flashWanted = false, wanted = false, busy = false, visible = true;
  let recording: (Recording & { width: number; height: number; aspect: number; light: boolean; thumb: Promise<Blob>; facing: Facing }) | null = null;
  let previewRenderer: Renderer | undefined, photoRenderer: Renderer | undefined;
  let cancelTimer: (() => void) | null = null;

  /* ---------- Opening cameras ---------- */

  function showProblem(error: unknown) {
    const { name } = error as Error;
    if (!PROBLEMS[name]) console.error(error);
    finishRecording();
    camera.stop();
    cancelTimer?.();
    set({ status: 'error', problem: PROBLEMS[name] ?? ['The camera didn’t start', 'Please try again.'] });
  }

  function showFlash() {
    const flashAvailable = camera.facing === 'user' || !!camera.capabilities.torch;
    set({ flashAvailable, flash: flashWanted && flashAvailable });
  }

  /** Opens a camera with `step`; nothing else happens if that was superseded. */
  async function openMain(step: () => Promise<boolean>) {
    set({ status: 'starting', problem: null });
    try {
      previewRenderer ??= new Renderer(preview);
      if (!(await step())) return;
      const devices = await camera.devices();
      const plan = planZoom({ facing: camera.facing, zoom: camera.capabilities.zoom, devices });
      Object.assign(zoom, { value: 1, native: null, plan, lens: lensFor(plan, 1) });
      showZoom();
      resetFocus();
      await syncNativeZoom();
      showFlash();
      set({ multiple: devices.length > 1, facing: camera.facing, status: 'live' });
    } catch (error) {
      showProblem(error);
    }
  }

  function start() {
    wanted = true;
    return openMain(() => camera.open());
  }

  /* ---------- Zoom ---------- */

  function showZoom() {
    const text = formatZoom(zoom.value);
    set({ zoom: text === formatZoom(1) ? null : text });
  }

  let syncing = false;
  /** Brings the camera's own zoom up to date, one request at a time; the crop covers the gap. */
  async function syncNativeZoom() {
    if (syncing) return;
    syncing = true;
    try {
      while (camera.track) {
        const { track } = camera, plan = zoom.plan!;
        const wanted = nativeZoom(plan, zoom.lens!, zoom.value);
        if (wanted === null || wanted === zoom.native) return;
        const accepted = await camera.zoom(wanted);
        if (camera.track !== track || zoom.plan !== plan) continue;
        if (accepted) {
          zoom.native = wanted;
        } else {
          // The browser refused, so only crop from now on.
          plan.range = null;
          plan.min = plan.lenses[0].base;
          zoom.value = Math.max(zoom.value, plan.min);
          showZoom();
        }
      }
    } finally {
      syncing = false;
    }
  }

  const canZoom = () => isLive() && !busy;

  function zoomBy(factor: number) {
    if (!canZoom()) return;
    zoom.value = clamp(zoom.value * factor, zoom.plan!.min, zoom.plan!.max);
    showZoom();
    syncNativeZoom();
  }

  /** After a zoom gesture, moves to the physical lens that suits the new zoom best. */
  async function settleZoom() {
    if (!isLive()) return;
    const lens = lensFor(zoom.plan!, zoom.value);
    if (lens === zoom.lens) return;
    if (busy || recording) {
      // Can't switch during a photo or video, so stay within what this lens shows.
      if (!zoom.lens!.deviceId && zoom.plan!.range) return;
      zoom.value = Math.max(zoom.value, zoom.lens!.base);
      showZoom();
      return;
    }
    set({ status: 'starting' });
    try {
      if (!(await camera.open({ deviceId: lens.deviceId ?? camera.mainId, lens: true }))) return;
    } catch {
      toast('That lens isn’t available right now.');
      return start();
    }
    Object.assign(zoom, { lens, native: null });
    await syncNativeZoom();
    showFlash();
    set({ status: 'live' });
  }

  /* ---------- Gestures in the frame: tap to focus, slide for brightness, pinch for zoom ---------- */

  const MAX_EV = 2;
  const SLIDE_START = 8; // px, so taps and the start of a pinch don't change brightness

  const fingers = new Map<number, PointerEvent>();
  let slide: { x: number; y: number; ev: number; active: boolean } | null = null; // the one-finger slide
  let focusIdle: ReturnType<typeof setTimeout>;

  function showBrightness() {
    box.classList.toggle('adjusted', !!slide?.active || ev !== 0);
    (box.lastElementChild as HTMLElement).style.setProperty('--sun', `${-ev / MAX_EV * 55}px`);
  }

  /** Puts the focus square where the frame was touched, and focuses there if the browser can. */
  function placeFocus(clientX: number, clientY: number) {
    const { clientWidth: w, clientHeight: h } = frame;
    const { left, top } = frame.getBoundingClientRect();
    const x = clientX - left, y = clientY - top;
    box.style.left = `${clamp(x, 42, w - 42)}px`;
    box.style.top = `${clamp(y, 74, h - 74)}px`;
    box.classList.toggle('left', x > w - 76);
    box.hidden = false;
    box.classList.remove('placed');
    void box.offsetWidth; // restart the animation
    box.classList.add('placed');
    if (busy) return;
    const { aspect, zoom: digital } = look();
    const crop = cropRect(video.videoWidth, video.videoHeight, aspect, digital);
    const across = mirrored() ? 1 - x / w : x / w;
    camera.focus({ x: (crop.x + across * crop.w) / video.videoWidth, y: (crop.y + y / h * crop.h) / video.videoHeight });
  }

  /** The square goes away after a while, or stays dimmed while brightness is changed. */
  function restFocus() {
    box.classList.remove('idle');
    clearTimeout(focusIdle);
    focusIdle = setTimeout(() => {
      if (busy) { restFocus(); return; }
      if (ev) box.classList.add('idle');
      else box.hidden = true;
      camera.focus(null);
    }, 3000);
  }

  function resetFocus() {
    clearTimeout(focusIdle);
    slide = null;
    ev = 0;
    box.hidden = true;
    showBrightness();
  }

  function slideTo(y: number) {
    if (!isLive()) return;
    if (!slide) return;
    if (!slide.active) {
      if (Math.abs(y - slide.y) < SLIDE_START) return;
      if (box.hidden) placeFocus(slide.x, slide.y);
      slide.active = true;
      slide.y += Math.sign(y - slide.y) * SLIDE_START;
    }
    // Sliding half the frame's height covers the way from normal to the limit.
    slide.ev = clamp(slide.ev + (slide.y - y) * 2 * MAX_EV / frame.clientHeight, -MAX_EV, MAX_EV);
    slide.y = y;
    ev = Math.abs(slide.ev) < 0.12 ? 0 : slide.ev; // easy to get back to normal
    showBrightness();
    restFocus();
  }

  function endSlide(tapped = false) {
    if (tapped && slide && !slide.active && isLive()) {
      ev = 0; // like the phone's camera, a new spot starts from normal
      placeFocus(slide.x, slide.y);
      restFocus();
    }
    slide = null;
    showBrightness();
  }

  /** Distance between the first two fingers. */
  function spread() {
    const [a, b] = fingers.values();
    return Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY));
  }
  frame.addEventListener('pointerdown', (e) => {
    if (e.target !== preview || e.button !== 0) return;
    if (e.pointerType === 'mouse') preview.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, e);
    if (fingers.size === 1) slide = { x: e.clientX, y: e.clientY, ev: ev, active: false };
    else endSlide();
  });
  frame.addEventListener('pointermove', (e) => {
    if (!fingers.has(e.pointerId)) return;
    if (fingers.size < 2) {
      fingers.set(e.pointerId, e);
      if (slide) slideTo(e.clientY);
      return;
    }
    const before = spread();
    fingers.set(e.pointerId, e);
    zoomBy(spread() / before);
  });
  for (const type of ['pointerup', 'pointercancel'] as const) {
    addEventListener(type, (e) => {
      const pinching = fingers.size > 1;
      if (!fingers.delete(e.pointerId)) return;
      if (!pinching) endSlide(type === 'pointerup');
      else if (fingers.size < 2) settleZoom();
    });
  }

  // Trackpad pinches arrive as ctrl+wheel, except in Safari, which has its own gesture events.
  let wheelEnd: ReturnType<typeof setTimeout>;
  frame.addEventListener('wheel', (e) => {
    if (!e.ctrlKey || !canZoom()) return;
    e.preventDefault();
    zoomBy(Math.exp(-clamp(e.deltaY, -25, 25) * 0.01));
    clearTimeout(wheelEnd);
    wheelEnd = setTimeout(settleZoom, 200);
  }, { passive: false });
  let gestureScale = 1;
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    frame.addEventListener(type, (event) => {
      if (!isLive()) return;
      const e = event as Event & { scale: number };
      e.preventDefault();
      if (navigator.maxTouchPoints) return; // iPhone and iPad: the fingers are tracked above
      if (type === 'gesturechange') zoomBy(e.scale / gestureScale);
      gestureScale = type === 'gesturechange' ? e.scale : 1;
      if (type === 'gestureend') settleZoom();
    }, { passive: false });
  }

  /* ---------- Preview and capture ---------- */

  const mirrored = () => camera.facing === 'user';
  // The preview and what is saved share this, so they always match.
  const look = (): Look => ({
    // A video keeps the shape it started with, even if the phone is turned.
    aspect: recording?.aspect ?? (frame.clientWidth > frame.clientHeight ? 4 / 3 : 3 / 4),
    zoom: digitalZoom(zoom.lens!, zoom.native, zoom.value), ev, mirror: mirrored(),
  });

  function tick() {
    if (isLive() && visible) {
      previewRenderer!.draw(video, look(), recording?.width ?? frame.clientWidth * Math.min(devicePixelRatio, 2));
      if (recording) showClock();
    }
    requestAnimationFrame(tick);
  }

  async function takePhoto(): Promise<Item> {
    photoRenderer ??= new Renderer(document.createElement('canvas'));
    const { canvas } = photoRenderer;
    if (!photoRenderer.draw(video, look())) throw new Error('No camera frame');
    const details = { id: newId(), createdAt: Date.now(), facing: camera.facing, width: canvas.width, height: canvas.height };
    const [blob, thumb] = await Promise.all([toJpeg(canvas, 0.92), makeThumb(canvas)]);
    return { ...details, blob, thumb };
  }

  async function withScreenFlash<T>(take: () => Promise<T>) {
    set({ screenFlash: true });
    try {
      await wait(350); // let the camera adapt to the light
      return await take();
    } finally {
      set({ screenFlash: false });
    }
  }

  /** Resolves true when the countdown finishes, false when it is cancelled. */
  function countdown(seconds: number) {
    return new Promise<boolean>((resolve) => {
      let left = seconds;
      const finish = (done: boolean) => {
        clearInterval(interval);
        cancelTimer = null;
        set({ counting: null });
        resolve(done);
      };
      const interval = setInterval(() => { if (--left) set({ counting: left }); else finish(true); }, 1000);
      cancelTimer = () => finish(false);
      set({ counting: left });
    });
  }

  /* ---------- Video ---------- */

  let warnedSilent = false;
  /** The microphone, or null to record without sound. It's only on while recording. */
  async function openMic() {
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      if (!warnedSilent) toast('Recording without sound. Allow the microphone in your browser settings to add it.');
      warnedSilent = true;
      return null;
    }
  }

  function showClock() {
    const clock = formatDuration(Date.now() - recording!.startedAt);
    if (clock !== get().clock) set({ clock });
  }

  async function startRecording() {
    const mic = await openMic(); // first, so a permission question doesn't interrupt the countdown
    const { timer } = get();
    const ready = !timer || await countdown(timer);
    if (!ready || !camera.track || document.hidden || !visible) {
      mic?.getTracks().forEach((track) => track.stop());
      return;
    }
    const light = get().flash && camera.facing !== 'user';
    try {
      const { aspect } = look();
      const size = videoSize(video.videoWidth, video.videoHeight, aspect);
      if (!previewRenderer!.draw(video, look(), size.width)) throw new Error('No camera frame');
      const thumb = makeThumb(preview);
      recording = { ...size, aspect, light, thumb, facing: camera.facing, ...record(preview, mic, () => finishRecording(true)) };
    } catch (error) {
      mic?.getTracks().forEach((track) => track.stop());
      throw error;
    }
    set({ recording: true, clock: '0:00' });
    if (light) camera.torch(true);
  }

  /** Stops and saves the video, if one is being recorded. */
  async function finishRecording(interrupted = false) {
    if (!recording) return;
    const { light, stop, facing, width, height, startedAt, thumb } = recording;
    recording = null;
    busy = true;
    set({ recording: false });
    if (light) camera.torch(false);
    try {
      const { blob, duration } = await stop();
      if (!blob.size) throw new Error('Nothing was recorded');
      const saved = await save({ id: newId(), createdAt: startedAt, facing, width, height, duration, blob, thumb: await thumb });
      if (saved && interrupted) toast('Recording stopped unexpectedly. The video so far is saved.');
    } catch (error) {
      console.error(error);
      toast('That video didn’t work. Please try again.');
    } finally {
      busy = false;
    }
  }

  async function pressShutter() {
    if (cancelTimer) { cancelTimer(); return; }
    if (recording) { await finishRecording(); return; }
    if (busy) return;
    busy = true;
    const { mode, timer } = get();
    try {
      if (mode === 'video') { await startRecording(); return; }
      if (timer && !(await countdown(timer))) return;
      if (!camera.track) return;
      const photo = !get().flash ? await takePhoto()
        : camera.facing === 'user' ? await withScreenFlash(takePhoto) : await camera.withTorch(takePhoto);
      set({ shots: get().shots + 1 });
      await save(photo);
    } catch (error) {
      console.error(error);
      toast(`That ${mode} didn’t work. Please try again.`);
    } finally {
      busy = false;
    }
  }

  /* ---------- Lifecycle ---------- */

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      cancelTimer?.();
      finishRecording();
      if (!wanted || get().status === 'error') return;
      camera.stop();
      set({ status: 'starting' });
    } else if (wanted && !camera.track && get().status !== 'error') {
      start();
    }
  });
  requestAnimationFrame(tick);

  return {
    start, pressShutter,
    /** Skips the start button for people who already allowed the camera. */
    async startIfAllowed() {
      const permission = await navigator.permissions?.query({ name: 'camera' as PermissionName }).catch(() => null);
      if (permission?.state === 'granted' && !wanted && !document.hidden) start();
    },
    /** When the party ends; a video being recorded is kept. */
    stop() {
      wanted = false;
      cancelTimer?.();
      finishRecording();
      camera.stop();
      set({ status: 'idle', problem: null });
    },
    flip() {
      if (!get().multiple) toast('This device has only one camera.');
      else if (!busy) openMain(() => camera.flip());
    },
    toggleFlash() {
      if (!get().flashAvailable) { toast('Flash isn’t available for this camera in this browser.'); return; }
      flashWanted = !flashWanted;
      showFlash();
    },
    nextTimer() {
      const timer = TIMERS[(TIMERS.indexOf(get().timer) + 1) % TIMERS.length];
      try { localStorage.setItem(OPTIONS, JSON.stringify({ timer })); } catch { /* private mode */ }
      set({ timer });
    },
    setMode(mode: Mode) {
      if (busy || recording) return;
      if (mode === 'video' && !canRecord()) { toast('This browser can’t record video.'); return; }
      set({ mode });
    },
    /** False while the gallery covers the camera. */
    setVisible(now: boolean) { visible = now; if (!now) cancelTimer?.(); },
  };
}
