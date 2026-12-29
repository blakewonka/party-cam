import { Camera } from './camera.js';
import { Renderer } from './renderer.js';
import { addPhoto, listPhotos } from './store.js';
import { createGallery, download } from './gallery.js';
import { formatSigned, planLenses } from './logic.js';
import { $, toast } from './ui.js';

const video = $('#video'), preview = $('#preview'), frame = $('#frame'), shutter = $('#shutter');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const photos = [];
const state = { warmth: 0, ev: 0, flash: false, lenses: [], lens: null, multiple: false, view: 'camera', wanted: false, busy: false };
const options = { grid: false, mirror: false, timer: 0, ...readOptions() };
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
  const live = status === 'live';
  shutter.disabled = $('#flash').disabled = !live;
  $('#flip').disabled = !live || !state.multiple;
  $('#lenses').querySelectorAll('button').forEach((b) => { b.disabled = !live; });
}

function showProblem(error) {
  const [title, text] = PROBLEMS[error.name] ?? ['The camera didn’t start', 'Please try again.'];
  if (!PROBLEMS[error.name]) console.error(error);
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
    state.lenses = planLenses({ facing: camera.facing, zoom: camera.capabilities.zoom, devices });
    state.lens = state.lenses.find((l) => l.mm === 24);
    await applyZoom();
    showLenses();
  });
}

function start() {
  state.wanted = true;
  return openMain(() => camera.open());
}

async function applyZoom() {
  const { lens } = state;
  if (lens.native && !(await camera.zoom(lens.native))) {
    // The browser refused, so crop instead.
    state.lens = { ...lens, native: null, digital: Math.max(1, lens.native * lens.digital) };
  }
}

async function chooseLens(lens) {
  if (lens.mm === state.lens.mm || state.busy) return;
  const target = lens.deviceId ?? camera.mainId;
  const current = state.lens.deviceId ?? camera.mainId;
  if (target !== current) {
    setCamera('starting');
    try {
      if (!(await camera.open({ deviceId: target, lens: true }))) return;
    } catch {
      toast('That lens isn’t available right now.');
      return start();
    }
  }
  state.lens = lens;
  await applyZoom();
  showLenses();
  showFlash();
  setCamera('live');
}

/* ---------- Camera controls ---------- */

function showLenses() {
  const focused = document.activeElement?.dataset?.mm;
  $('#lenses').replaceChildren(...state.lenses.map((lens) => {
    const button = Object.assign(document.createElement('button'), { textContent: lens.mm });
    button.dataset.mm = lens.mm;
    button.setAttribute('aria-label', `${lens.mm} mm`);
    button.setAttribute('aria-pressed', lens.mm === state.lens.mm);
    if (lens.sub) button.append(Object.assign(document.createElement('small'), { textContent: lens.sub }));
    button.onclick = () => chooseLens(lens);
    return button;
  }));
  if (focused) $(`#lenses [data-mm="${focused}"]`)?.focus();
}

const flashAvailable = () => camera.facing === 'user' || !!camera.capabilities.torch;

function showFlash() {
  const available = flashAvailable();
  const on = state.flash && available;
  const button = $('#flash');
  button.classList.toggle('unavailable', !available);
  button.setAttribute('aria-pressed', on);
  button.setAttribute('aria-label', on ? 'Flash on' : 'Flash off');
  button.querySelector('use').setAttribute('href', on ? '#i-bolt' : '#i-bolt-off');
}

function showFlip() {
  $('#flip').hidden = !state.multiple;
  $('#flip').setAttribute('aria-label', `Switch to ${camera.facing === 'user' ? 'back' : 'front'} camera`);
}

$('#start').onclick = start;
$('#flash').onclick = () => {
  if (!flashAvailable()) return toast('Flash isn’t available for this camera in this browser.');
  state.flash = !state.flash;
  showFlash();
};
$('#flip').onclick = () => { if (!state.busy) openMain(() => camera.flip()); };

const ADJUST = {
  warmth: { label: 'Color temperature', limit: 1 },
  ev: { label: 'Brightness', limit: 2 },
};
const slider = $('#slider input');
let adjusting = null;

function showAdjust() {
  $('#slider').hidden = !adjusting;
  for (const key of Object.keys(ADJUST)) $(`#${key}`).setAttribute('aria-expanded', key === adjusting);
  $('#ev span').textContent = formatSigned(state.ev);
  $('#ev').setAttribute('aria-label', `Brightness ${formatSigned(state.ev)}`);
  if (!adjusting) return;
  const { label, limit } = ADJUST[adjusting];
  Object.assign(slider, { min: -limit, max: limit, value: state[adjusting] });
  slider.setAttribute('aria-label', label);
  $('#reset').textContent = formatSigned(state[adjusting]);
}
for (const key of Object.keys(ADJUST)) {
  $(`#${key}`).onclick = () => { adjusting = adjusting === key ? null : key; showAdjust(); };
}
slider.oninput = () => { state[adjusting] = Number(slider.value); showAdjust(); };
$('#reset').onclick = () => { state[adjusting] = 0; showAdjust(); };
$('#collapse').onclick = () => {
  const hide = !$('#warmth').hidden;
  $('#warmth').hidden = $('#ev').hidden = hide;
  $('#collapse').setAttribute('aria-expanded', !hide);
  $('#collapse').setAttribute('aria-label', hide ? 'Show adjustments' : 'Hide adjustments');
  adjusting = null;
  showAdjust();
};

function toggleOptions(open) {
  $('#options').hidden = !open;
  $('#more').setAttribute('aria-expanded', open);
}
function showOptions() {
  $('#gridlines').hidden = !options.grid;
  $('#opt-grid').checked = options.grid;
  $('#opt-mirror').checked = options.mirror;
  const timer = document.querySelector(`[name="timer"][value="${options.timer}"]`);
  if (timer) timer.checked = true;
}
$('#more').onclick = () => toggleOptions($('#options').hidden);
$('#options').onchange = () => {
  options.grid = $('#opt-grid').checked;
  options.mirror = $('#opt-mirror').checked;
  options.timer = Number(document.querySelector('[name="timer"]:checked').value);
  try { localStorage.setItem('party-cam-options', JSON.stringify(options)); } catch { /* private mode */ }
  showOptions();
};
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#options, #more')) toggleOptions(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') toggleOptions(false); });

/* ---------- Preview and capture ---------- */

const look = (mirror) => ({
  aspect: frame.clientWidth > frame.clientHeight ? 4 / 3 : 3 / 4,
  zoom: state.lens.digital, warmth: state.warmth, ev: state.ev, mirror,
});

function tick() {
  if (document.body.dataset.camera === 'live' && state.view === 'camera') {
    previewRenderer.draw(video, look(camera.facing === 'user'), frame.clientWidth * Math.min(devicePixelRatio, 2));
  }
  requestAnimationFrame(tick);
}

const toJpeg = (canvas, quality) => new Promise((resolve, reject) => {
  canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not encode the photo'))), 'image/jpeg', quality);
});

async function takePhoto() {
  photoRenderer ??= new Renderer(document.createElement('canvas'));
  const canvas = photoRenderer.canvas;
  if (!photoRenderer.draw(video, look(camera.facing === 'user' && options.mirror))) throw new Error('No camera frame');
  const thumb = Object.assign(document.createElement('canvas'), { width: 360, height: 360 });
  const side = Math.min(canvas.width, canvas.height);
  thumb.getContext('2d').drawImage(canvas, (canvas.width - side) / 2, (canvas.height - side) / 2, side, side, 0, 0, 360, 360);
  const photo = { id: newId(), createdAt: Date.now(), facing: camera.facing, width: canvas.width, height: canvas.height };
  [photo.blob, photo.thumb] = await Promise.all([toJpeg(canvas, 0.92), toJpeg(thumb, 0.8)]);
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
      shutter.classList.remove('counting');
      shutter.setAttribute('aria-label', 'Take photo');
      resolve(done);
    };
    const interval = setInterval(() => { if (--left) $('#countdown').textContent = left; else finish(true); }, 1000);
    cancelTimer = () => finish(false);
    $('#countdown').textContent = left;
    shutter.classList.add('counting');
    shutter.setAttribute('aria-label', 'Cancel timer');
  });
}

function replay(element, name) {
  element.classList.remove(name);
  void element.offsetWidth;
  element.classList.add(name);
}

async function save(photo) {
  try {
    await addPhoto(photo);
  } catch (error) {
    const full = error?.name === 'QuotaExceededError';
    toast(full ? 'Phone storage is full. This photo isn’t saved.' : 'This photo couldn’t be saved here.', { label: 'Download', run: () => download([photo]) });
    return;
  }
  photos.unshift(photo);
  photosChanged();
  replay($('#last'), 'pop');
  if (photos.length === 1) navigator.storage?.persist?.().catch(() => {});
}

shutter.onclick = async () => {
  if (cancelTimer) return cancelTimer();
  if (state.busy) return;
  state.busy = true;
  try {
    if (options.timer && !(await countdown(options.timer))) return;
    if (!camera.track) return;
    const flash = state.flash && flashAvailable();
    const photo = !flash ? await takePhoto()
      : camera.facing === 'user' ? await withScreenFlash(takePhoto) : await camera.withTorch(takePhoto);
    replay($('#shade'), 'blink');
    await save(photo);
  } catch (error) {
    console.error(error);
    toast('That photo didn’t work. Please try again.');
  } finally {
    state.busy = false;
  }
};

/* ---------- Screens and lifecycle ---------- */

function photosChanged() {
  document.body.dataset.photos = photos.length;
  $('#last').classList.toggle('filled', photos.length > 0);
  $('#last').style.backgroundImage = photos.length ? `url("${gallery.thumbUrl(photos[0])}")` : '';
}

$('#last').onclick = () => {
  cancelTimer?.();
  state.view = 'gallery';
  $('#camera').hidden = true;
  gallery.show();
};
$('#to-camera').onclick = () => {
  state.view = 'camera';
  gallery.hide();
  $('#camera').hidden = false;
};

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    cancelTimer?.();
    if (!state.wanted || document.body.dataset.camera === 'error') return;
    camera.stop();
    setCamera('starting');
  } else if (state.wanted && !camera.track && document.body.dataset.camera !== 'error') {
    start();
  }
});

async function init() {
  showOptions();
  showAdjust();
  state.lenses = planLenses({ facing: 'environment', zoom: null, devices: [] });
  state.lens = state.lenses[0];
  showLenses();
  setCamera('idle');
  requestAnimationFrame(tick);
  try { photos.push(...await listPhotos()); } catch (error) { console.error(error); }
  photosChanged();
  // Skip the start button for people who already allowed the camera.
  const permission = await navigator.permissions?.query({ name: 'camera' }).catch(() => null);
  if (permission?.state === 'granted' && !state.wanted && !document.hidden) start();
}
init();
