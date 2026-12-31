// The Playtest rules panel: one row for each switch, made from the VARIANTS
// table with its own words. Closed until asked for.

import { VARIANTS } from '../../engine/index.js';
import { button, el } from './dom.js';
import { applies, setVariant, variantsFor } from './model.js';

/**
 * options: { setup, open, onToggle(open), onChange() }.
 * Returns { node, redraw() }. The node is kept, so that scrolling stays put.
 */
export function rulesPanel({ setup, open: start = false, onToggle, onChange }) {
  let open = start;
  const toggle = el('button', {
    type: 'button', class: 'sh-rules-toggle', 'aria-controls': 'sh-rules-list',
    onclick: () => { open = !open; draw(); onToggle?.(open); },
  });
  const summary = el('span', { class: 'sh-rules-summary' });
  const reset = button('Back to standard', () => {
    setup.variants = {};
    draw();
    onChange?.();
    toggle.focus();
  }, { class: 'ib-sm', 'data-action': 'standard-rules' });
  const listBox = el('div', { class: 'sh-rules-list', id: 'sh-rules-list', tabindex: '-1', onscroll: () => more() });
  const strip = el('p', { class: 'sh-rules-more', 'aria-hidden': 'true' });
  const node = el('section', { class: 'sh-rules ib-panel', 'aria-label': 'Playtest rules' },
    el('div', { class: 'sh-rules-head' }, toggle, summary, reset), listBox, strip);

  /** Says which switches are still below the bottom of the box. */
  function more() {
    if (!open) return;
    const bottom = listBox.getBoundingClientRect().bottom;
    const below = [...listBox.children].filter((row) => row.getBoundingClientRect().top > bottom - 30);
    strip.hidden = !below.length;
    const names = below.map((row) => row.dataset.label.replace(/^./, (c) => c.toLowerCase()).replace(/yard admirers/i, 'Yard admirers').replace(/sundial/i, 'Sundial'));
    strip.textContent = `${below.length} more below: ${names.join(', ')}`;
  }

  function row(variant) {
    const usable = applies(variant, setup.players);
    const value = usable ? setup.variants[variant.code] ?? variant.default : variant.default;
    const changed = value !== variant.default;
    const chosen = variant.values.find((one) => one.value === value);
    const id = `sh-rule-${variant.code}`;
    const choices = el('div', { class: 'ib-seg sh-rule-values', role: 'group', 'aria-labelledby': id }, variant.values.map((one) => el('button', {
      type: 'button',
      'data-rule': `${variant.code}:${one.value}`,
      'aria-pressed': String(one.value === value),
      disabled: !usable,
      onclick: () => {
        setVariant(setup, variant.code, one.value);
        draw();
        onChange?.();
        listBox.querySelector(`[data-rule="${variant.code}:${one.value}"]`)?.focus({ preventScroll: true });
      },
    }, one.label)));
    return el('div', { class: `sh-rule${changed ? ' sh-changed' : ''}${usable ? '' : ' sh-unusable'}`, 'data-label': variant.label, 'data-code': variant.code },
      el('b', { id }, variant.label),
      choices,
      el('p', {},
        el('span', { class: 'sh-rule-lead' }, changed ? 'Changed. ' : 'If changed: '),
        changed ? chosen.text ?? variant.text : variant.text,
        !usable ? ` Only with ${variant.players.join(' or ')} players.` : ''),
      changed && variant.details ? el('p', { class: 'ib-small' }, variant.details) : null);
  }

  function draw() {
    const count = Object.keys(variantsFor(setup)).length;
    toggle.textContent = `${open ? '▾' : '▸'} Playtest rules`;
    toggle.setAttribute('aria-expanded', String(open));
    summary.textContent = count ? `${count} changed` : 'Standard rules';
    summary.classList.toggle('sh-some', count > 0);
    reset.hidden = !open || !count;
    listBox.hidden = !open;
    strip.hidden = true;
    const at = listBox.scrollTop;
    listBox.replaceChildren(...(open ? VARIANTS.map(row) : []));
    listBox.scrollTop = at;
    if (open) requestAnimationFrame(more);
  }
  draw();

  return { node, redraw: draw, more, isOpen: () => open };
}
