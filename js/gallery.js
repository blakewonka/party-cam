import { deletePhotos } from './store.js';
import { formatBytes, photoName } from './logic.js';
import { $, confirmDelete, toast } from './ui.js';

const files = (photos) => photos.map((p) => new File([p.blob], photoName(p), { type: 'image/jpeg' }));

export function download(photos) {
  for (const file of files(photos)) {
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  }
}

async function share(photos) {
  const data = { files: files(photos) };
  if (!navigator.canShare(data)) return toast('These photos can’t be shared together. Try fewer, or download them.');
  try {
    await navigator.share(data);
  } catch (error) {
    if (error.name !== 'AbortError') toast('Sharing didn’t work. Try downloading instead.');
  }
}

/** Gallery screen. `photos` is the shared newest-first list; `changed` runs after deletions. */
export function createGallery({ photos, changed }) {
  const grid = $('#grid'), viewer = $('#viewer'), settings = $('#settings'), filter = $('#filter select');
  const thumbs = new Map();
  let selected = null; // a Set of ids while selecting
  let viewing = null;

  const canShare = !!navigator.canShare?.({ files: [new File(['x'], 'x.jpg', { type: 'image/jpeg' })] });
  document.querySelectorAll('[data-act="share"]').forEach((b) => { b.hidden = !canShare; });

  function thumbUrl(photo) {
    if (!thumbs.has(photo.id)) thumbs.set(photo.id, URL.createObjectURL(photo.thumb));
    return thumbs.get(photo.id);
  }

  function tile(photo) {
    const button = document.createElement('button');
    const side = photo.facing === 'user' ? 'Front' : 'Back';
    button.setAttribute('aria-label', `${side} camera photo, ${new Date(photo.createdAt).toLocaleString()}`);
    if (selected) button.setAttribute('aria-pressed', selected.has(photo.id));
    button.append(Object.assign(new Image(), { src: thumbUrl(photo), alt: '' }));
    button.onclick = () => {
      if (!selected) return view(photo);
      if (!selected.delete(photo.id)) selected.add(photo.id);
      button.setAttribute('aria-pressed', selected.has(photo.id));
      showSelection();
    };
    return button;
  }

  function showSelection() {
    const on = !!selected;
    $('#select').setAttribute('aria-pressed', on);
    $('#select').setAttribute('aria-label', on ? 'Cancel selection' : 'Select photos');
    $('#selection').hidden = !on;
    $('#to-camera').hidden = on;
    if (!on) return;
    $('#selection span').textContent = `${selected.size} selected`;
    $('#selection').querySelectorAll('button').forEach((b) => { b.disabled = !selected.size; });
  }

  function render() {
    const shown = photos.filter((p) => filter.value === 'all' || p.facing === filter.value);
    grid.replaceChildren(...shown.map(tile));
    $('#empty').hidden = shown.length > 0;
    $('#empty').textContent = photos.length ? 'No photos from this camera' : 'No photos yet';
    $('#select').disabled = !shown.length;
    showSelection();
  }

  function view(photo) {
    viewing = photo;
    const img = viewer.querySelector('img');
    img.src = URL.createObjectURL(photo.blob);
    img.alt = `Photo taken ${new Date(photo.createdAt).toLocaleString()}`;
    viewer.showModal();
  }
  viewer.addEventListener('close', () => {
    const img = viewer.querySelector('img');
    URL.revokeObjectURL(img.src);
    img.removeAttribute('src');
    viewing = null;
  });

  async function remove(targets) {
    const label = targets.length === 1 ? 'Delete this photo?' : `Delete ${targets.length} photos?`;
    if (!targets.length || !(await confirmDelete(`${label} This can’t be undone.`))) return false;
    const ids = new Set(targets.map((p) => p.id));
    try {
      await deletePhotos([...ids]);
    } catch {
      toast('Couldn’t delete. Please try again.');
      return false;
    }
    for (const id of ids) {
      URL.revokeObjectURL(thumbs.get(id));
      thumbs.delete(id);
    }
    photos.splice(0, photos.length, ...photos.filter((p) => !ids.has(p.id)));
    selected = null;
    changed();
    render();
    return true;
  }

  const actions = { share, download, delete: remove };
  viewer.onclick = async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'close') viewer.close();
    else if (act && (await actions[act]([viewing])) === true) viewer.close();
  };
  $('#selection').onclick = (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act) actions[act](photos.filter((p) => selected.has(p.id)));
  };
  $('#select').onclick = () => { selected = selected ? null : new Set(); render(); };
  filter.onchange = () => { selected = null; render(); };

  $('#settings-open').onclick = () => {
    const bytes = photos.reduce((sum, p) => sum + p.blob.size + p.thumb.size, 0);
    $('#usage').textContent = `${photos.length} ${photos.length === 1 ? 'photo' : 'photos'}, ${formatBytes(bytes)}`;
    $('#delete-all').disabled = !photos.length;
    settings.showModal();
  };
  $('#delete-all').onclick = async () => { if (await remove([...photos])) settings.close(); };

  return {
    thumbUrl,
    show() { $('#gallery').hidden = false; $('#gallery').scrollTop = 0; render(); },
    hide() { selected = null; $('#gallery').hidden = true; },
  };
}
