// Small helpers for building the screens.

export function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === null || value === undefined || value === false) continue;
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else node.setAttribute(name, value === true ? '' : value);
  }
  node.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}

/** Nodes from the markup of shared/marks.js. */
export function marks(html) {
  const box = document.createElement('template');
  box.innerHTML = html;
  return box.content;
}

export const button = (label, onclick, attributes = {}) => el('button', {
  ...attributes,
  type: 'button',
  class: `ib-btn ${attributes.class ?? ''}`.trim(),
  onclick,
}, label);

/** A dialog over everything, whose key presses do not reach the screen behind. */
export function openDialog(className, title, build, { still = false } = {}) {
  const dialog = el('dialog', { class: `sh-dialog ib-root ib-panel ${className}${still ? ' ib-still' : ''}`, 'aria-label': title });
  const opener = document.activeElement;
  const close = () => dialog.close();
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (opener?.isConnected) opener.focus();
  });
  dialog.addEventListener('keydown', (event) => event.stopPropagation());
  dialog.append(
    el('header', { class: 'sh-dialog-head' }, el('h2', { class: 'ib-head' }, title),
      button('Close', close, { class: 'ib-main ib-sm', 'data-action': 'close' })),
    el('div', { class: 'sh-dialog-body' }, build(close)),
  );
  document.body.append(dialog);
  dialog.showModal();
  return { dialog, close };
}

export function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = el('a', { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
