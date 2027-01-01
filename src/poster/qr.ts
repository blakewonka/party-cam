import qrcode from 'qrcode-generator';
import type { QrItem } from '../shared/poster.ts';

const QUIET = 4; // modules of white around it, which scanners need
const LOGO = 9; // modules across the middle that make room for a picture

const n = (value: number) => Math.round(value * 1000) / 1000;
const DOTS: Record<QrItem['dots'], (x: number, y: number) => string> = {
  round: (x, y) => `M${n(x + 0.04)} ${y + 0.5}a.46.46 0 1 0 .92 0a.46.46 0 1 0-.92 0`,
  // A hair larger than its square, so no lines show between neighbours.
  square: (x, y) => `M${n(x - 0.01)} ${n(y - 0.01)}h1.02v1.02h-1.02z`,
  soft: (x, y) => `M${n(x + 0.32)} ${n(y + 0.02)}h.36a.3.3 0 0 1 .3.3v.36a.3.3 0 0 1-.3.3h-.36a.3.3 0 0 1-.3-.3v-.36a.3.3 0 0 1 .3-.3z`,
};

/**
 * A QR code as shapes: the dots as one path, three corner eyes and, if wanted, a gap in the
 * middle. It uses the strongest error correction, so it still scans with the middle covered.
 */
export function qrShapes(text: string, style: QrItem['dots'] = 'round', gap = true) {
  const code = qrcode(0, 'H');
  code.addData(text);
  code.make();
  const count = code.getModuleCount(), from = (count - LOGO) / 2, to = from + LOGO;
  const inEye = (x: number, y: number) => (x < 7 && y < 7) || (x >= count - 7 && y < 7) || (x < 7 && y >= count - 7);
  const inGap = (x: number, y: number) => gap && x >= from && x < to && y >= from && y < to;
  let dots = '';
  for (let y = 0; y < count; y++) for (let x = 0; x < count; x++) if (code.isDark(y, x) && !inEye(x, y) && !inGap(x, y)) dots += DOTS[style](x + QUIET, y + QUIET);
  return { size: count + 2 * QUIET, dots, eyes: [[0, 0], [count - 7, 0], [0, count - 7]].map(([x, y]) => [x + QUIET, y + QUIET]), middle: count / 2 + QUIET };
}
