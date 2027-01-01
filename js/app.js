import { Camera } from './camera.js';
import { Renderer } from './renderer.js';
import { canRecord, record } from './recorder.js';
import { addPhoto, listPhotos } from './store.js';
import { createGallery, download } from './gallery.js';
import { clamp, cropRect, digitalZoom, formatDuration, formatZoom, lensFor, nativeZoom, planZoom, videoSize } from './logic.js';
import { $, toast } from './ui.js';

const video = $('#video'), preview = $('#preview'), frame = $('#frame'), shutter = $('#shutter');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const photos = [];
const state = { ev: 0, flash: false, multiple: false, view: 'camera', wanted: false, busy: false, mode: 'photo', recording: null };
// value: 1 is the main lens; native: what the camera itself is currently zoomed to.
const zoom = { value: 1, native: null, plan: null, lens: null };
const options = { timer: readOptions().timer ?? 0 };
const camera = new Camera(video, () => showProblem({ name: 'Ended' }));
const gallery = createGallery({ photos, changed: photosChanged });
let previewRenderer, photoRenderer, cancelTimer;

function readOptions() {
  try { return JSON.parse(localStorage.getItem('party-cam-options')) ?? {}; } catch { return {}; }
}

/* ---------- Opening cameras ---------- */

const PROBLEMS = {
  NotAllowedError: ['Camera access is off', 'Allow camera access for this site in your browser settings, then try again.'],
  NotFoundError: ['No camera found', 'Connect a camera or open this page on your phone.'],
  NotReadableError: ['The camera is busy', 'Another app may be using it. Close that app and try again.'],
  NotSupportedError: ['This browser can’t run the camera', 'Open this page over HTTPS in an up-to-date Safari or Chrome.'],
  Ended: ['The camera stopped', 'Start it again to keep taking photos.'],
};

function setCamera(status) {
  document.body.dataset.camera = status;
  showControls();
}

function showControls() {
  const live = document.body.dataset.camera === 'live', recording = !!state.recording;
  document.body.toggleAttribute('data-recording', recording);
  shutter.disabled = !live;
  $('#timer').disabled = $('#flash').disabled = $('#flip').disabled = !live || recording;
  $('#last').disabled = recording;
  document.querySelectorAll('#modes button').forEach((b) => { b.disabled = recording; });
  $('#clock').hidden = !recording;
  shutter.classList.toggle('counting', !!cancelTimer);
  shutter.setAttribute('aria-label', cancelTimer ? 'Cancel timer' : recording ? 'Stop recording'
    : state.mode === 'video' ? 'Start recording' : 'Take photo');
}

function showProblem(error) {
  const [title, text] = PROBLEMS[error.name] ?? ['The camera didn’t start', 'Please try again.'];
  if (!PROBLEMS[error.name]) console.error(error);
  finishRecording();
  camera.stop();
  cancelTimer?.();
  $('#notice h1').textContent = title;
  $('#notice p').textContent = text;
  $('#start').textContent = 'Try again';
  setCamera('error');
}

/** Runs a camera-opening step; `ready` runs only if it wasn't superseded. */
async function openWith(step, ready) {
  setCamera('starting');
  try {
    previewRenderer ??= new Renderer(preview);
    if (!(await step())) return;
    await ready();
    showFlash();
    showFlip();
    setCamera('live');
  } catch (error) {
    showProblem(error);
  }
}

async function openMain(step) {
  await openWith(step, async () => {
    const devices = await camera.devices();
    state.multiple = devices.length > 1;
    const plan = planZoom({ facing: camera.facing, zoom: camera.capabilities.zoom, devices });
    Object.assign(zoom, { value: 1, native: null, plan, lens: lensFor(plan, 1) });
    showZoom();
    resetFocus();
    await syncNativeZoom();
  });
}

function start() {
  state.wanted = true;
  return openMain(() => camera.open());
}

/* ---------- Zoom ---------- */

function showZoom() {
  const text = formatZoom(zoom.value);
  $('#zoom').textContent = text;
  $('#zoom').hidden = text === formatZoom(1);
}

let syncing = false;
/** Brings the camera's own zoom up to date, one request at a time; the crop covers the gap. */
async function syncNativeZoom() {
  if (syncing) return;
  syncing = true;
  try {
    while (camera.track) {
      const { track } = camera, { plan } = zoom;
      const wanted = nativeZoom(plan, zoom.lens, zoom.value);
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

const canZoom = () => document.body.dataset.camera === 'live' && !state.busy;

function zoomBy(factor) {
  if (!canZoom()) return;
  zoom.value = clamp(zoom.value * factor, zoom.plan.min, zoom.plan.max);
  showZoom();
  syncNativeZoom();
}

/** After a zoom gesture, moves to the physical lens that suits the new zoom best. */
async function settleZoom() {
  if (document.body.dataset.camera !== 'live') return;
  const lens = lensFor(zoom.plan, zoom.value);
  if (lens === zoom.lens) return;
  if (state.busy || state.recording) {
    // Can't switch during a photo or video, so stay within what this lens shows.
    if (!zoom.lens.deviceId && zoom.plan.range) return;
    zoom.value = Math.max(zoom.value, zoom.lens.base);
    return showZoom();
  }
  setCamera('starting');
  try {
    if (!(await camera.open({ deviceId: lens.deviceId ?? camera.mainId, lens: true }))) return;
  } catch {
    toast('That lens isn’t available right now.');
    return start();
  }
  Object.assign(zoom, { lens, native: null });
  await syncNativeZoom();
  showFlash();
  setCamera('live');
}

/* ---------- Gestures in the frame: tap to focus, slide for brightness, pinch for zoom ---------- */

const MAX_EV = 2;
const SLIDE_START = 8; // px, so taps and the start of a pinch don't change brightness

const fingers = new Map();
let slide = null; // the one-finger slide: { x, y, ev, active }
let focusIdle;

function showBrightness() {
  const box = $('#focus');
  box.classList.toggle('adjusted', !!slide?.active || state.ev !== 0);
  box.lastElementChild.style.setProperty('--sun', `${-state.ev / MAX_EV * 55}px`);
}

/** Puts the focus square where the frame was touched, and focuses there if the browser can. */
function placeFocus(clientX, clientY) {
  const box = $('#focus'), { clientWidth: w, clientHeight: h } = frame;
  const { left, top } = frame.getBoundingClientRect();
  const x = clientX - left, y = clientY - top;
  box.style.left = `${clamp(x, 42, w - 42)}px`;
  box.style.top = `${clamp(y, 74, h - 74)}px`;
  box.classList.toggle('left', x > w - 76);
  box.hidden = false;
  replay(box, 'placed');
  if (state.busy) return;
  const { aspect, zoom: digital } = look();
  const crop = cropRect(video.videoWidth, video.videoHeight, aspect, digital);
  const across = mirrored() ? 1 - x / w : x / w;
  camera.focus({ x: (crop.x + across * crop.w) / video.videoWidth, y: (crop.y + y / h * crop.h) / video.videoHeight });
}

/** The square goes away after a while, or stays dimmed while brightness is changed. */
function restFocus() {
  $('#focus').classList.remove('idle');
  clearTimeout(focusIdle);
  focusIdle = setTimeout(() => {
    if (state.busy) return restFocus();
    if (state.ev) $('#focus').classList.add('idle');
    else $('#focus').hidden = true;
    camera.focus(null);
  }, 3000);
}

function resetFocus() {
  clearTimeout(focusIdle);
  slide = null;
  state.ev = 0;
  $('#focus').hidden = true;
  showBrightness();
}

function slideTo(y) {
  if (document.body.dataset.camera !== 'live') return;
  if (!slide.active) {
    if (Math.abs(y - slide.y) < SLIDE_START) return;
    if ($('#focus').hidden) placeFocus(slide.x, slide.y);
    slide.active = true;
    slide.y += Math.sign(y - slide.y) * SLIDE_START;
  }
  // Sliding half the frame's height covers the way from normal to the limit.
  slide.ev = clamp(slide.ev + (slide.y - y) * 2 * MAX_EV / frame.clientHeight, -MAX_EV, MAX_EV);
  slide.y = y;
  state.ev = Math.abs(slide.ev) < 0.12 ? 0 : slide.ev; // easy to get back to normal
  showBrightness();
  restFocus();
}

function endSlide(tapped = false) {
  if (tapped && slide && !slide.active && document.body.dataset.camera === 'live') {
    state.ev = 0; // like the phone's camera, a new spot starts from normal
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
  if (fingers.size === 1) slide = { x: e.clientX, y: e.clientY, ev: state.ev, active: false };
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
for (const type of ['pointerup', 'pointercancel']) {
  addEventListener(type, (e) => {
    const pinching = fingers.size > 1;
    if (!fingers.delete(e.pointerId)) return;
    if (!pinching) endSlide(type === 'pointerup');
    else if (fingers.size < 2) settleZoom();
  });
}

// Trackpad pinches arrive as ctrl+wheel, except in Safari, which has its own gesture events.
let wheelEnd;
frame.addEventListener('wheel', (e) => {
  if (!e.ctrlKey || !canZoom()) return;
  e.preventDefault();
  zoomBy(Math.exp(-clamp(e.deltaY, -25, 25) * 0.01));
  clearTimeout(wheelEnd);
  wheelEnd = setTimeout(settleZoom, 200);
}, { passive: false });
let gestureScale = 1;
for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
  frame.addEventListener(type, (e) => {
    if (document.body.dataset.camera !== 'live') return;
    e.preventDefault();
    if (navigator.maxTouchPoints) return; // iPhone and iPad: the fingers are tracked above
    if (type === 'gesturechange') zoomBy(e.scale / gestureScale);
    gestureScale = type === 'gesturechange' ? e.scale : 1;
    if (type === 'gestureend') settleZoom();
  }, { passive: false });
}

/* ---------- Camera controls ---------- */

const flashAvailable = () => camera.facing === 'user' || !!camera.capabilities.torch;

function showFlash() {
  const available = flashAvailable();
  const on = state.flash && available;
  const button = $('#flash');
  button.classList.toggle('unavailable', !available);
  frame.classList.toggle('lit', on);
  button.setAttribute('aria-pressed', on);
  button.setAttribute('aria-label', on ? 'Flash on' : 'Flash off');
  button.querySelector('use').setAttribute('href', on ? '#i-bolt' : '#i-bolt-off');
}

function showFlip() {
  $('#flip').classList.toggle('unavailable', !state.multiple);
  $('#flip').setAttribute('aria-label', `Switch to ${camera.facing === 'user' ? 'back' : 'front'} camera`);
}

$('#start').onclick = start;
$('#flash').onclick = () => {
  if (!flashAvailable()) return toast('Flash isn’t available for this camera in this browser.');
  state.flash = !state.flash;
  showFlash();
};
$('#flip').onclick = () => {
  if (!state.multiple) return toast('This device has only one camera.');
  if (!state.busy) openMain(() => camera.flip());
};

function showTimer() {
  const { timer } = options;
  $('#timer').classList.toggle('on', timer > 0);
  $('#timer').setAttribute('aria-label', timer ? `Timer ${timer} seconds` : 'Timer off');
  $('#timer span').textContent = timer ? `${timer}s` : '';
}
const TIMERS = [0, 3, 10];
$('#timer').onclick = () => {
  options.timer = TIMERS[(TIMERS.indexOf(options.timer) + 1) % TIMERS.length];
  try { localStorage.setItem('party-cam-options', JSON.stringify(options)); } catch { /* private mode */ }
  showTimer();
};

/* ---------- Preview and capture ---------- */

const mirrored = () => camera.facing === 'user';
// The preview and the saved photo share this, so they always match.
const look = () => ({
  // A video keeps the shape it started with, even if the phone is turned.
  aspect: state.recording?.aspect ?? (frame.clientWidth > frame.clientHeight ? 4 / 3 : 3 / 4),
  zoom: digitalZoom(zoom.lens, zoom.native, zoom.value), ev: state.ev, mirror: mirrored(),
});

function tick() {
  if (document.body.dataset.camera === 'live' && state.view === 'camera') {
    const { recording } = state;
    previewRenderer.draw(video, look(), recording?.width ?? frame.clientWidth * Math.min(devicePixelRatio, 2));
    if (recording) showClock();
  }
  requestAnimationFrame(tick);
}

const toJpeg = (canvas, quality) => new Promise((resolve, reject) => {
  canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not encode the photo'))), 'image/jpeg', quality);
});

/** A small square JPEG for the gallery. */
function makeThumb(canvas) {
  const thumb = Object.assign(document.createElement('canvas'), { width: 360, height: 360 });
  const side = Math.min(canvas.width, canvas.height);
  thumb.getContext('2d').drawImage(canvas, (canvas.width - side) / 2, (canvas.height - side) / 2, side, side, 0, 0, 360, 360);
  return toJpeg(thumb, 0.8);
}

async function takePhoto() {
  photoRenderer ??= new Renderer(document.createElement('canvas'));
  const canvas = photoRenderer.canvas;
  if (!photoRenderer.draw(video, look())) throw new Error('No camera frame');
  const photo = { id: newId(), createdAt: Date.now(), facing: camera.facing, width: canvas.width, height: canvas.height };
  [photo.blob, photo.thumb] = await Promise.all([toJpeg(canvas, 0.92), makeThumb(canvas)]);
  return photo;
}
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

async function withScreenFlash(take) {
  $('#screen-flash').hidden = false;
  try {
    await wait(350); // let the camera adapt to the light
    return await take();
  } finally {
    $('#screen-flash').hidden = true;
  }
}

/** Resolves true when the countdown finishes, false when it is cancelled. */
function countdown(seconds) {
  return new Promise((resolve) => {
    let left = seconds;
    const finish = (done) => {
      clearInterval(interval);
      cancelTimer = null;
      $('#countdown').textContent = '';
      showControls();
      resolve(done);
    };
    const interval = setInterval(() => { if (--left) $('#countdown').textContent = left; else finish(true); }, 1000);
    cancelTimer = () => finish(false);
    $('#countdown').textContent = left;
    showControls();
  });
}

function replay(element, name) {
  element.classList.remove(name);
  void element.offsetWidth;
  element.classList.add(name);
}

/** Resolves true if it was saved; otherwise the person has been told. */
async function save(photo) {
  try {
    await addPhoto(photo);
  } catch (error) {
    const full = error?.name === 'QuotaExceededError';
    const kind = photo.duration === undefined ? 'photo' : 'video';
    toast(full ? `Phone storage is full. This ${kind} isn’t saved.` : `This ${kind} couldn’t be saved here.`, { label: 'Download', run: () => download([photo]) });
    return false;
  }
  photos.unshift(photo);
  photosChanged();
  replay($('#last'), 'pop');
  if (photos.length === 1) navigator.storage?.persist?.().catch(() => {});
  return true;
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
  const text = formatDuration(Date.now() - state.recording.startedAt);
  if ($('#clock').textContent !== text) $('#clock').textContent = text;
}

async function startRecording() {
  const mic = await openMic(); // first, so a permission question doesn't interrupt the countdown
  const ready = !options.timer || await countdown(options.timer);
  if (!ready || !camera.track || document.hidden || state.view !== 'camera') {
    mic?.getTracks().forEach((track) => track.stop());
    return;
  }
  const light = state.flash && camera.facing !== 'user' && flashAvailable();
  try {
    const { aspect } = look();
    const size = videoSize(video.videoWidth, video.videoHeight, aspect);
    if (!previewRenderer.draw(video, look(), size.width)) throw new Error('No camera frame');
    const thumb = makeThumb(preview);
    state.recording = { ...size, aspect, light, thumb, facing: camera.facing, ...record(preview, mic, () => finishRecording(true)) };
  } catch (error) {
    mic?.getTracks().forEach((track) => track.stop());
    throw error;
  }
  showClock();
  showControls();
  if (light) camera.torch(true);
}

/** Stops and saves the video, if one is being recorded. */
async function finishRecording(interrupted = false) {
  const { recording } = state;
  if (!recording) return;
  state.recording = null;
  state.busy = true;
  showControls();
  if (recording.light) camera.torch(false);
  try {
    const { blob, duration } = await recording.stop();
    if (!blob.size) throw new Error('Nothing was recorded');
    const { facing, width, height, startedAt } = recording;
    const saved = await save({ id: newId(), createdAt: startedAt, facing, width, height, duration, blob, thumb: await recording.thumb });
    if (saved && interrupted) toast('Recording stopped unexpectedly. The video so far is saved.');
  } catch (error) {
    console.error(error);
    toast('That video didn’t work. Please try again.');
  } finally {
    state.busy = false;
  }
}

function setMode(mode) {
  if (state.busy || state.recording || mode === state.mode) return;
  if (mode === 'video' && !canRecord()) return toast('This browser can’t record video.');
  state.mode = document.body.dataset.mode = mode;
  document.querySelectorAll('#modes button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.mode === mode));
  showControls();
}
$('#modes').onclick = (e) => { const { mode } = e.target.dataset; if (mode) setMode(mode); };

shutter.onclick = async () => {
  if (cancelTimer) return cancelTimer();
  if (state.recording) return finishRecording();
  if (state.busy) return;
  state.busy = true;
  try {
    if (state.mode === 'video') return await startRecording();
    if (options.timer && !(await countdown(options.timer))) return;
    if (!camera.track) return;
    const flash = state.flash && flashAvailable();
    const photo = !flash ? await takePhoto()
      : camera.facing === 'user' ? await withScreenFlash(takePhoto) : await camera.withTorch(takePhoto);
    replay($('#shade'), 'blink');
    await save(photo);
  } catch (error) {
    console.error(error);
    toast(`That ${state.mode} didn’t work. Please try again.`);
  } finally {
    state.busy = false;
  }
};

/* ---------- Screens and lifecycle ---------- */

function photosChanged() {
  document.body.dataset.photos = photos.length;
  $('#last').classList.toggle('filled', photos.length > 0);
  $('#last').style.backgroundImage = photos.length ? `url("${gallery.thumbUrl(photos[0])}")` : '';
  gallery.refresh(); // it may have been opened while this was still saving
}

$('#last').onclick = () => {
  cancelTimer?.();
  state.view = 'gallery';
  $('#camera').hidden = true;
  gallery.show();
};
$('#back').onclick = $('#to-camera').onclick = () => {
  state.view = 'camera';
  gallery.hide();
  $('#camera').hidden = false;
};

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    cancelTimer?.();
    finishRecording();
    if (!state.wanted || document.body.dataset.camera === 'error') return;
    camera.stop();
    setCamera('starting');
  } else if (state.wanted && !camera.track && document.body.dataset.camera !== 'error') {
    start();
  }
});

async function init() {
  showTimer();
  setCamera('idle');
  requestAnimationFrame(tick);
  try { photos.push(...await listPhotos()); } catch (error) { console.error(error); }
  photosChanged();
  // Skip the start button for people who already allowed the camera.
  const permission = await navigator.permissions?.query({ name: 'camera' }).catch(() => null);
  if (permission?.state === 'granted' && !state.wanted && !document.hidden) start();
}
init();
