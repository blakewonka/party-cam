import { deletePhotos } from './store.js';
import { formatDuration, photoName } from './logic.js';
import { $, confirmDelete, toast } from './ui.js';

const isVideo = (p) => p.blob.type.startsWith('video/');
const noun = (p) => (isVideo(p) ? 'video' : 'photo');
const files = (photos) => photos.map((p) => new File([p.blob], photoName(p), { type: p.blob.type }));

export function download(photos) {
  for (const file of files(photos)) {
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  }
}

async function share(photos) {
  const data = { files: files(photos) };
  if (!navigator.canShare(data)) return toast('These can’t be shared together. Try fewer, or download them.');
  try {
    await navigator.share(data);
  } catch (error) {
    if (error.name !== 'AbortError') toast('Sharing didn’t work. Try downloading instead.');
  }
}

/** Gallery screen. `photos` is the shared newest-first list; `changed` runs after deletions and must call refresh(). */
export function createGallery({ photos, changed }) {
  const grid = $('#grid'), viewer = $('#viewer'), image = $('#viewer img'), player = $('#viewer video');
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
    button.setAttribute('aria-label', `${side} camera ${noun(photo)}, ${new Date(photo.createdAt).toLocaleString()}`);
    if (selected) button.setAttribute('aria-pressed', selected.has(photo.id));
    button.append(Object.assign(new Image(), { src: thumbUrl(photo), alt: '' }));
    if (isVideo(photo)) button.append(Object.assign(document.createElement('span'), { textContent: formatDuration(photo.duration) }));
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
    $('#select span').textContent = on ? 'Cancel' : 'Select photos';
    $('#select use').setAttribute('href', on ? '#i-close' : '#i-select');
    $('#selection').hidden = !on;
    $('#to-camera').hidden = on;
    if (!on) return;
    $('#selection span').textContent = `${selected.size} selected`;
    $('#selection').querySelectorAll('button').forEach((b) => { b.disabled = !selected.size; });
  }

  function render() {
    grid.replaceChildren(...photos.map(tile));
    $('#empty').hidden = photos.length > 0;
    $('#select').disabled = !photos.length;
    showSelection();
  }

  function view(photo) {
    viewing = photo;
    const film = isVideo(photo), kind = noun(photo);
    const name = `${film ? 'Video' : 'Photo'} taken ${new Date(photo.createdAt).toLocaleString()}`;
    image.hidden = film;
    player.hidden = !film;
    (film ? player : image).src = URL.createObjectURL(photo.blob);
    if (film) player.setAttribute('aria-label', name); else image.alt = name;
    viewer.setAttribute('aria-label', film ? 'Video' : 'Photo');
    viewer.querySelectorAll('[data-act]').forEach((b) => {
      b.setAttribute('aria-label', `${b.dataset.act[0].toUpperCase()}${b.dataset.act.slice(1)} ${kind}`);
    });
    viewer.showModal();
    if (film) player.play().catch(() => {});
  }
  viewer.addEventListener('close', () => {
    const shown = isVideo(viewing) ? player : image;
    URL.revokeObjectURL(shown.src);
    shown.removeAttribute('src');
    if (shown === player) player.load(); // stops it and frees the file
    viewing = null;
  });

  async function remove(targets) {
    if (!targets.length) return false;
    const many = targets.every(isVideo) ? 'videos' : targets.some(isVideo) ? 'items' : 'photos';
    const label = targets.length === 1 ? `Delete this ${noun(targets[0])}?` : `Delete ${targets.length} ${many}?`;
    if (!(await confirmDelete(`${label} This can’t be undone.`))) return false;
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

  return {
    thumbUrl,
    show() { $('#gallery').hidden = false; $('#gallery').scrollTop = 0; render(); },
    refresh() { if (!$('#gallery').hidden) render(); },
    hide() { selected = null; $('#gallery').hidden = true; },
  };
}
