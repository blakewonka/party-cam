// Pure helpers: no DOM, so they can be tested directly.

const MAIN_MM = 24;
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
 * Lens buttons for the open camera. Each uses, in order of preference, the camera's
 * own zoom, a separate physical lens (deviceId), then digital zoom.
 * Focal lengths are nominal: browsers don't report the real ones.
 */
export function planLenses({ facing, zoom, devices }) {
  const range = zoom && zoom.min <= 1 && zoom.max > zoom.min ? zoom : null;
  const back = devices.filter((d) => !FRONT.test(d.label));
  const make = (mm, sub) => {
    const factor = mm / MAIN_MM;
    const native = range ? Math.min(Math.max(factor, range.min), range.max) : null;
    return { mm, sub, native, digital: Math.max(1, factor / (native ?? 1)) };
  };
  const onDevice = (mm, sub, device) => ({ mm, sub, native: null, digital: 1, deviceId: device.deviceId });

  const lenses = [make(24, '1x'), make(35), make(50)];
  if (facing === 'user') return lenses;

  const zoomsOut = range && range.min <= 0.7;
  const ultra = back.find((d) => ULTRA_WIDE.test(d.label));
  const tele = back.find((d) => TELEPHOTO.test(d.label));
  if (zoomsOut) lenses.unshift(make(13, '.5x'));
  else if (ultra) lenses.unshift(onDevice(13, '.5x', ultra));
  lenses.push(tele && !zoomsOut ? onDevice(77, '3x', tele) : make(77, '3x'));
  return lenses;
}

export function formatSigned(value) {
  const text = Math.abs(value).toFixed(1);
  if (text === '0.0') return '0';
  return (value > 0 ? '+' : '−') + text;
}

export function formatBytes(bytes) {
  return bytes < 1e6 ? `${Math.ceil(bytes / 1000)} KB` : `${(bytes / 1e6).toFixed(1)} MB`;
}

export function photoName({ createdAt, id }) {
  const d = new Date(createdAt);
  const p = (n) => String(n).padStart(2, '0');
  return `party-cam-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${id.slice(0, 4)}.jpg`;
}
