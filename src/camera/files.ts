import type { Item } from '../engine/store.ts';
import { mediaName } from '../shared/media.ts';
import { toast } from '../ui/Toast.tsx';

const files = (items: Item[]) => items.map((item) => new File([item.blob], mediaName({ ...item, type: item.blob.type }), { type: item.blob.type }));

export const canShare = !!navigator.canShare?.({ files: [new File(['x'], 'x.jpg', { type: 'image/jpeg' })] });

export function download(items: Item[]) {
  for (const file of files(items)) {
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  }
}

export async function shareFiles(items: Item[]) {
  const data = { files: files(items) };
  if (!navigator.canShare(data)) { toast('These can’t be shared together. Try fewer, or download them.'); return; }
  try {
    await navigator.share(data);
  } catch (error) {
    if ((error as Error).name !== 'AbortError') toast('Sharing didn’t work. Try downloading instead.');
  }
}

const urls = new WeakMap<Blob, string>();
/** An address for a thumbnail, kept as long as the page is open. */
export function thumbUrl(item: Item) {
  let url = urls.get(item.thumb);
  if (!url) urls.set(item.thumb, url = URL.createObjectURL(item.thumb));
  return url;
}
