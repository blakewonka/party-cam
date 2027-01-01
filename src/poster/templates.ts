import type { PartyInfo } from '../shared/party.ts';
import type { CodeItem, Poster, PosterItem, QrItem, ShapeItem, TextItem } from '../shared/poster.ts';

const text = (id: string, y: number, value: string, more: Partial<TextItem>): TextItem =>
  ({ id, kind: 'text', x: 50, y, text: value, font: 'system', bold: false, size: 3, color: '#000000', align: 'center', w: 66, lines: 0, ...more });
const qr = (y: number, more: Partial<QrItem>): QrItem => ({
  id: 'qr', kind: 'qr', x: 50, y, w: 56, dots: 'round', eyes: 'soft', color: '#000000', eyeColor: '#000000', background: '#ffffff',
  frame: 'none', frameColor: '#000000', middle: 'camera', accent: '#ffd60a', image: null, ...more,
});
const code = (y: number, more: Partial<CodeItem>): CodeItem => ({ id: 'code', kind: 'code', x: 50, y, style: 'tiles', font: 'system', size: 4.2, color: '#ffffff', background: '#000000', ...more });
const shape = (id: string, kind: ShapeItem['shape'], x: number, y: number, w: number, h: number, color: string): ShapeItem => ({ id, kind: 'shape', shape: kind, x, y, w, h, color, radius: 0 });
const page = (color: string, items: PosterItem[]): Poster => ({ version: 1, page: 'a4', landscape: false, background: { color, image: null, dim: 30 }, items });

interface Template { id: string; name: string; make: (what: string) => Poster }

/** Starting points. `what` is "photos" or "photos and videos". */
export const TEMPLATES: Template[] = [
  { id: 'sunny', name: 'Sunny', make: (what) => page('#ffd60a', [
    text('name', 12, '{name}', { bold: true, size: 13, w: 88, lines: 2 }),
    text('date', 20, '{date}', { size: 3.2 }),
    qr(44.5, { frame: 'finder' }),
    text('headline', 72.5, 'Scan. Snap. Share.', { bold: true, size: 7, w: 88 }),
    text('how', 78.5, `Point your phone’s camera here and take ${what} for the party.`, { w: 60 }),
    text('or', 85.5, 'Or go to {address} and type', { size: 2.6, w: 88 }),
    code(90.5, {}),
  ]) },
  { id: 'paper', name: 'Paper', make: (what) => page('#ffffff', [
    text('name', 12, '{name}', { bold: true, size: 12, w: 86, lines: 2 }),
    text('date', 20, '{date}', { size: 3.2, color: '#5d5d5d' }),
    qr(45, { frame: 'line', w: 58 }),
    text('headline', 73, 'Take a photo for the party', { bold: true, size: 5.5, w: 88 }),
    text('how', 78.5, `Scan the code with your phone to take ${what}.`, { color: '#5d5d5d', w: 70 }),
    text('or', 86, 'Or go to {address} and type', { size: 2.6, w: 88, color: '#5d5d5d' }),
    code(90.5, { style: 'plain', color: '#000000', size: 6 }),
  ]) },
  { id: 'midnight', name: 'Midnight', make: (what) => page('#101022', [
    text('name', 12.5, '{name}', { font: 'montserrat', bold: true, size: 11, w: 88, lines: 2, color: '#ffffff' }),
    text('date', 20.5, '{date}', { font: 'montserrat', size: 3, color: '#a9a9d6' }),
    qr(45, { frame: 'finder', frameColor: '#ff4fa3', color: '#101022', eyeColor: '#101022', accent: '#ff4fa3' }),
    text('headline', 73, 'Show us your night', { font: 'montserrat', bold: true, size: 6.5, w: 88, color: '#ff4fa3' }),
    text('how', 79, `Scan to take ${what}. They go straight to the host.`, { font: 'montserrat', size: 2.8, w: 62, color: '#ffffff' }),
    text('or', 86, 'Or go to {address} and type', { font: 'montserrat', size: 2.4, w: 90, color: '#a9a9d6' }),
    code(91, { font: 'montserrat', background: '#2a2a4d' }),
  ]) },
  { id: 'elegant', name: 'Elegant', make: (what) => page('#f7f1e6', [
    shape('line-1', 'box', 50, 23.5, 16, 0.3, '#9a7b3f'),
    text('intro', 6.5, 'Welcome to', { font: 'playfair', size: 3.4, color: '#9a7b3f' }),
    text('name', 14.500, '{name}', { font: 'playfair', bold: true, size: 10.5, w: 86, lines: 2, color: '#2c2418' }),
    text('date', 27, '{date}', { font: 'playfair', size: 3.2, color: '#2c2418' }),
    qr(50, { w: 52, frame: 'line', frameColor: '#9a7b3f', color: '#2c2418', eyeColor: '#2c2418', accent: '#d9b56a', background: '#fffdf8' }),
    text('headline', 74.5, 'Share the moments you see', { font: 'playfair', bold: true, size: 5, w: 88, color: '#2c2418' }),
    text('how', 80, `Please scan the code to take ${what} with us.`, { font: 'playfair', size: 2.9, w: 70, color: '#5b4d38' }),
    text('or', 87.500, 'Or visit {address} and enter', { font: 'playfair', size: 2.5, w: 88, color: '#5b4d38' }),
    code(91.500, { style: 'plain', font: 'playfair', color: '#2c2418', size: 5 }),
  ]) },
  { id: 'confetti', name: 'Confetti', make: (what) => page('#ffe1ec', [
    shape('dot-1', 'circle', 6, 4, 26, 26, '#ff7aa8'), shape('dot-2', 'circle', 99, 7, 18, 18, '#ffc53d'), shape('dot-3', 'circle', 4, 60, 14, 14, '#56c7b8'),
    shape('dot-4', 'circle', 97, 68, 24, 24, '#7c8cff'), shape('dot-5', 'circle', 12, 97, 22, 22, '#ffc53d'), shape('dot-6', 'circle', 88, 96, 12, 12, '#ff7aa8'),
    text('name', 14, '{name}', { font: 'lobster', size: 14, w: 76, lines: 2, color: '#3a1230' }),
    text('date', 22.500, '{date}', { font: 'comfortaa', bold: true, size: 3, color: '#3a1230' }),
    qr(46, { w: 54, color: '#3a1230', eyeColor: '#3a1230', accent: '#ff7aa8' }),
    text('headline', 71.500, 'Say cheese!', { font: 'lobster', size: 9, color: '#3a1230' }),
    text('how', 78.500, `Scan the code and take ${what}. The sillier, the better.`, { font: 'comfortaa', bold: true, size: 2.9, w: 60, color: '#3a1230' }),
    text('or', 85.500, 'Or go to {address} and type', { font: 'comfortaa', bold: true, size: 2.3, w: 76, color: '#3a1230' }),
    code(90.500, { font: 'comfortaa', background: '#3a1230', size: 3.8 }),
  ]) },
  { id: 'bold', name: 'Bold', make: (what) => page('#f4f1ea', [
    shape('top', 'box', 50, 18.5, 300, 53, '#e8442e'),
    text('name', 11, '{name}', { font: 'oswald', bold: true, size: 15, w: 88, lines: 2, color: '#ffffff' }),
    text('date', 20.500, '{date}', { font: 'oswald', size: 3.6, color: '#ffffff' }),
    qr(46, { w: 58, dots: 'square', eyes: 'square', color: '#1b1b1b', eyeColor: '#1b1b1b', accent: '#e8442e' }),
    text('headline', 73, 'SCAN ME', { font: 'oswald', bold: true, size: 10, w: 88, color: '#1b1b1b' }),
    text('how', 80, `Take ${what} for the party`, { font: 'oswald', size: 3.6, w: 80, color: '#1b1b1b' }),
    text('or', 86.500, 'Or go to {address} and type', { font: 'oswald', size: 2.7, w: 88, color: '#1b1b1b' }),
    code(91.500, { font: 'oswald', background: '#e8442e' }),
  ]) },
];

export const whatFor = (party: PartyInfo) => (party.allowVideo ? 'photos and videos' : 'photos');
/** What parties without their own design get. */
export const defaultPoster = (party: PartyInfo) => TEMPLATES[0].make(whatFor(party));
