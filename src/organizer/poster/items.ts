// Small operations on posters and the things on them.
import { MAX_IMAGE_BYTES, MIN_QR, type Poster, type PosterItem } from '../../shared/poster.ts';
import { fillIn, type Content } from '../../poster/layout.ts';

export const limit = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const round = (value: number) => Math.round(value * 100) / 100;

export const withItem = (poster: Poster, item: PosterItem): Poster => ({ ...poster, items: poster.items.map((old) => (old.id === item.id ? item : old)) });
export const withoutItem = (poster: Poster, id: string): Poster => ({ ...poster, items: poster.items.filter((item) => item.id !== id || item.kind === 'qr') });
export const addItem = (poster: Poster, item: PosterItem): Poster => ({ ...poster, items: [...poster.items, item] });
export function reorder(poster: Poster, id: string, by: 1 | -1): Poster {
  const items = [...poster.items], from = items.findIndex((item) => item.id === id), to = from + by;
  if (!items[to]) return poster;
  [items[from], items[to]] = [items[to], items[from]];
  return { ...poster, items };
}
export const moveTo = <T extends PosterItem>(item: T, x: number, y: number): T => ({ ...item, x: round(limit(x, 0, 100)), y: round(limit(y, 0, 100)) });

/** Bigger or smaller, keeping its proportions and within what the server accepts. */
export function scaled(item: PosterItem, by: number): PosterItem {
  const at = (value: number, min: number, max: number) => round(limit(value * by, min, max));
  switch (item.kind) {
    case 'text': { const size = at(item.size, 1, 60); return { ...item, size, w: round(limit(item.w * size / item.size, 5, 200)) }; }
    case 'code': return { ...item, size: at(item.size, 1.5, 16) };
    case 'qr': return { ...item, w: at(item.w, MIN_QR, 200) };
    case 'image': return { ...item, w: at(item.w, 2, 300) };
    case 'shape': return { ...item, w: at(item.w, 0.2, 300), h: at(item.h, 0.2, 300) };
  }
}

export function nameOf(item: PosterItem, content: Content) {
  switch (item.kind) {
    case 'text': return fillIn(item.text, content).replaceAll('\n', ' ') || 'Empty text';
    case 'code': return 'Party code';
    case 'qr': return 'QR code';
    case 'image': return 'Image';
    case 'shape': return item.shape === 'circle' ? 'Circle' : 'Box';
  }
}
export const newItemId = () => crypto.randomUUID();

const MAX_SIDE = 2400; // sharp on A4, and quick to load
/** Makes a chosen file small enough and a format every browser shows. */
export async function prepareImage(file: File) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => { throw new Error('This image can’t be opened. Try a JPEG or PNG.'); });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(bitmap.width * scale)), height: Math.max(1, Math.round(bitmap.height * scale)) });
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const type = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png'; // PNG keeps see-through logos see-through
  const encode = (as: string) => new Promise<Blob | null>((resolve) => { canvas.toBlob(resolve, as, 0.88); });
  let blob = await encode(type);
  if (blob && blob.size > MAX_IMAGE_BYTES) blob = await encode('image/jpeg');
  if (!blob) throw new Error('This image can’t be used. Try another one.');
  return { blob, ratio: limit(canvas.height / canvas.width, 0.05, 20) };
}
