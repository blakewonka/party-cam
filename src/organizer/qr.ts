import qrcode from 'qrcode-generator';

const QUIET = 4; // modules of white around it, which scanners need
const LOGO = 9; // modules across the middle that make room for the camera

/**
 * A QR code as shapes: round dots, three corner eyes and a gap for a logo. It uses the
 * strongest error correction, so it still scans with the middle covered.
 */
export function qrShapes(text: string) {
  const code = qrcode(0, 'H');
  code.addData(text);
  code.make();
  const count = code.getModuleCount(), from = (count - LOGO) / 2, to = from + LOGO;
  const inEye = (x: number, y: number) => (x < 7 && y < 7) || (x >= count - 7 && y < 7) || (x < 7 && y >= count - 7);
  const inLogo = (x: number, y: number) => x >= from && x < to && y >= from && y < to;
  let dots = '';
  for (let y = 0; y < count; y++) {
    for (let x = 0; x < count; x++) {
      if (code.isDark(y, x) && !inEye(x, y) && !inLogo(x, y)) dots += `M${x + QUIET + 0.04} ${y + QUIET + 0.5}a.46.46 0 1 0 .92 0a.46.46 0 1 0-.92 0`;
    }
  }
  return { size: count + 2 * QUIET, dots, eyes: [[0, 0], [count - 7, 0], [0, count - 7]].map(([x, y]) => [x + QUIET, y + QUIET]), middle: count / 2 + QUIET };
}
