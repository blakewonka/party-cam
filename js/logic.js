// Pure helpers: no DOM, so they can be tested directly.

// Zoom of the separate ultra-wide and telephoto lenses relative to the main one.
// Nominal: browsers don't report real focal lengths.
const ULTRA_ZOOM = 13 / 24;
const TELE_ZOOM = 77 / 24;
const MAX_ZOOM = 5; // cropping further than this looks poor
const MAX_ZOOM_OPTICAL = 10;
const FRONT = /front|ön |фронт|передн/i;
const ULTRA_WIDE = /ultra|сверхшир|ультрашир/i;
const TELEPHOTO = /tele|теле/i;

/** Centred crop of a w×h source to the given aspect ratio, tightened by digital zoom. */
export function cropRect(w, h, aspect, zoom) {
  const cw = Math.round(Math.min(w, h * aspect) / zoom);
  const ch = Math.round(Math.min(h, w / aspect) / zoom);
  return { x: Math.round((w - cw) / 2), y: Math.round((h - ch) / 2), w: cw, h: ch };
}

/**
 * What the open camera can zoom to, where 1 is the main lens. `range` is the camera's
 * own zoom; `lenses` are the physical lenses, widest first (the main one has no deviceId).
 */
export function planZoom({ facing, zoom, devices }) {
  const range = zoom && zoom.min <= 1 && zoom.max > zoom.min ? { min: zoom.min, max: zoom.max } : null;
  const lenses = [{ base: 1 }];
  // A camera that zooms out by itself already switches between its lenses.
  if (facing !== 'user' && !(range && range.min <= 0.7)) {
    const back = devices.filter((d) => !FRONT.test(d.label));
    const ultra = back.find((d) => ULTRA_WIDE.test(d.label));
    const tele = back.find((d) => TELEPHOTO.test(d.label));
    if (ultra) lenses.unshift({ base: ULTRA_ZOOM, deviceId: ultra.deviceId });
    if (tele) lenses.push({ base: TELE_ZOOM, deviceId: tele.deviceId });
  }
  const optical = Math.max(range?.max ?? 1, lenses.at(-1).base > 1 ? MAX_ZOOM_OPTICAL : 1);
  return {
    range, lenses,
    min: Math.min(range?.min ?? 1, lenses[0].base),
    max: Math.min(Math.max(optical, MAX_ZOOM), MAX_ZOOM_OPTICAL),
  };
}

export const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

/** The longest lens that still covers the view at this zoom. */
export const lensFor = ({ lenses }, zoom) => lenses.findLast((l) => l.base <= zoom + 0.001) ?? lenses[0];

/** The zoom to ask the camera itself for, or null if it can't zoom. */
export const nativeZoom = ({ range }, lens, zoom) => (range && !lens.deviceId ? clamp(zoom, range.min, range.max) : null);

/** The crop that makes up whatever the lens and the camera's own zoom don't cover. */
export const digitalZoom = (lens, native, zoom) => Math.max(1, zoom / (lens.base * (native ?? 1)));

export const formatZoom = (zoom) => `${Number(zoom.toFixed(1))}×`;

/** Size of a recording: the uncropped view, at most 1080 on the short side, with even sides as encoders need. */
export function videoSize(w, h, aspect) {
  const view = cropRect(w, h, aspect, 1);
  const unit = 2 * Math.floor(Math.min(view.w, view.h, 1080) / 6);
  return aspect < 1 ? { width: 3 * unit, height: 4 * unit } : { width: 4 * unit, height: 3 * unit };
}

export function formatDuration(ms) {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function photoName({ createdAt, id, blob }) {
  const extension = /mp4|webm/.exec(blob?.type)?.[0] ?? 'jpg';
  const d = new Date(createdAt);
  const p = (n) => String(n).padStart(2, '0');
  return `party-cam-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${id.slice(0, 4)}.${extension}`;
}
