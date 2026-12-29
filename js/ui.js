export const $ = (selector) => document.querySelector(selector);

let toastTimer;
/** Short message; with an action it stays until the action is used or replaced. */
export function toast(text, action) {
  const box = $('#toast');
  clearTimeout(toastTimer);
  box.replaceChildren(Object.assign(document.createElement('span'), { textContent: text }));
  if (action) {
    const button = Object.assign(document.createElement('button'), { textContent: action.label });
    button.onclick = () => { box.replaceChildren(); action.run(); };
    box.append(button);
  } else {
    toastTimer = setTimeout(() => box.replaceChildren(), 4000);
  }
}

export function confirmDelete(text) {
  const dialog = $('#confirm');
  $('#confirm-text').textContent = text;
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'yes'), { once: true });
  });
}
