// The little that touches the page: changing markup in place, so that focus, hover
// and running animations survive a redraw, and goods flying to their boats.

const keyOf = (node) => (node.nodeType === 1 ? node.getAttribute('data-key') ?? node.getAttribute('data-k') ?? node.getAttribute('data-do') ?? '' : '');
const same = (a, b) => a.nodeType === b.nodeType && a.nodeName === b.nodeName && keyOf(a) === keyOf(b);

function patch(node, next) {
  if (node.nodeType !== 1) {
    if (node.nodeValue !== next.nodeValue) node.nodeValue = next.nodeValue;
    return;
  }
  for (const { name } of [...node.attributes]) if (!next.hasAttribute(name)) node.removeAttribute(name);
  for (const { name, value } of [...next.attributes]) if (node.getAttribute(name) !== value) node.setAttribute(name, value);
  patchChildren(node, next);
}

function patchChildren(parent, next) {
  let at = parent.firstChild;
  for (const child of [...next.childNodes]) {
    if (at && same(at, child)) {
      patch(at, child);
      at = at.nextSibling;
      continue;
    }
    let found = null;
    if (keyOf(child)) for (let n = at; n; n = n.nextSibling) if (same(n, child)) { found = n; break; }
    if (found) {
      parent.insertBefore(found, at);
      patch(found, child);
    } else parent.insertBefore(child, at);
  }
  while (at) {
    const after = at.nextSibling;
    at.remove();
    at = after;
  }
}

/** Makes the children of `element` match the markup, keeping the nodes that stay. */
export function morph(element, html) {
  if (element.tbHtml === html) return;
  element.tbHtml = html;
  const template = element.ownerDocument.createElement('template');
  template.innerHTML = html;
  patchChildren(element, template.content);
}

const shown = (element) => element && element.getClientRects().length > 0;

/** A good leaves one place for another. Does nothing if either end is not on the screen. */
export function fly(root, from, to, url, { delay = 0, duration = 350 } = {}) {
  if (!url || !shown(from) || !shown(to)) return;
  const base = root.getBoundingClientRect();
  const a = from.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  const img = root.ownerDocument.createElement('img');
  img.src = url;
  img.alt = '';
  img.className = 'tb-flyer';
  img.style.left = `${a.left + a.width / 2 - 12 - base.left}px`;
  img.style.top = `${a.top + a.height / 2 - 12 - base.top}px`;
  root.append(img);
  const dx = b.left + b.width / 2 - (a.left + a.width / 2);
  const dy = b.top + b.height / 2 - (a.top + a.height / 2);
  const run = img.animate([{ transform: 'translate(0,0)' }, { transform: `translate(${dx}px,${dy}px)` }], { delay, duration, easing: 'ease-in-out', fill: 'both' });
  run.finished.then(() => img.remove(), () => img.remove());
}
