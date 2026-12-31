// The turnable garden: the stepped garden as a model. It draws a
// state and some highlights, turns a side at a time, and says which space was
// pressed. It knows no rules.

import { getConfig, viewOf } from '../../engine/index.js';
import * as M from '../shared/marks.js';
import { artEntry } from '../art.js';
import {
  SLAB, BELVEDERE, PROMENADE_Z, direction, fit, inside, place, projector, rowPlaces, sideAngle, yawFor,
} from './layout.js';
import {
  SIZE, buildGround, buildGuest, buildSpace, createScene, el, guestPoint, setArtProperties,
} from './scene.js';

const TERRACE_NAMES = ['Lower', 'Middle', 'Upper'];
const SIDE_CODES = ['ORA', 'AVI', 'SCU', 'HAR'];
const TURN_MS = 600;
const DRAG_TAP = 8; // a pointer that moves less than this is a press
const DRAG_TURN = 60; // a drag of this much turns a quarter
const DRAG_DEG = 0.25; // degrees for each pixel dragged

const sheet = { node: null, users: 0 };

function useStyles() {
  if (!sheet.users) {
    sheet.node = document.createElement('link');
    sheet.node.rel = 'stylesheet';
    sheet.node.href = new URL('./garden.css', import.meta.url).href;
    document.head.append(sheet.node);
  }
  sheet.users += 1;
  return () => {
    sheet.users -= 1;
    if (!sheet.users) sheet.node.remove();
  };
}

/**
 * mountGarden(root, { state, config, seats, highlights, facing, onSpace, onFacing,
 *   compact, reducedMotion, mirror }) -> { update(options), face(side), destroy() }
 */
export function mountGarden(root, options = {}) {
  let opts = { highlights: [], mirror: true, compact: false, reducedMotion: false, ...options };
  const releaseStyles = useStyles();

  const node = el('div', 'ibg ibg-loading');
  node.tabIndex = 0;
  node.setAttribute('role', 'group');
  const backdrop = el('div', 'ibg-hills');
  const stage = el('div', 'ibg-stage');
  stage.setAttribute('aria-hidden', 'true');
  const hits = el('div', 'ibg-hits');
  const labels = el('div', 'ibg-labels');
  const sign = el('div', 'ib-panel ibg-sign');
  sign.setAttribute('aria-live', 'polite');
  const arrows = [-1, 1].map((step) => {
    const button = el('button', `ibg-turn ${step < 0 ? 'ibg-turn-left' : 'ibg-turn-right'}`, step < 0 ? '\u2039' : '\u203a');
    button.type = 'button';
    button.dataset.turn = step;
    return button;
  });
  const compass = el('div', 'ibg-compass');
  node.append(backdrop, stage, hits, labels, sign, ...arrows, compass);
  root.append(node);

  const scene = createScene(stage);
  const ground = scene.group();
  const spaces = new Map(); // id -> { group, key, item, side, x, up, z }
  const guests = new Map(); // seat -> { group, key }
  const walks = new Map(); // id -> flat ring on the promenade
  const walkGroup = scene.group();

  let facing = 0;
  let yaw = 0;
  let view = { width: 0, height: 0, scale: 1, ox: 0, oy: 0 };
  let frame = 0; // the running animation
  let fade = 0;
  let drag = null;
  let cfg = null;
  let built = null; // what the ground was built for
  let focusWanted = null;
  let dead = false;

  /* ---------- reading the options ---------- */

  const config = () => opts.config ?? getConfig(opts.state.players.length, opts.state.variants);
  const colourOf = (owner) => {
    if (owner == null) return null;
    if (owner === -1 || owner === 'count') return 'count';
    if (typeof owner === 'string') return owner;
    return opts.seats?.[owner]?.colour ?? Object.keys(M.PLAYERS)[owner];
  };
  const tileOf = (tile) => (tile == null ? null : typeof tile === 'object' ? tile : cfg.tiles[tile] ?? { name: tile, effect: null });
  const highlights = () => new Map((opts.highlights ?? []).map((h) => [h.space, h]));
  const still = () => opts.reducedMotion || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches || !!node.closest('.ib-still');

  /** The side a space id belongs to; the gate belongs to the Orangery. */
  const sideOfId = (id) => (id === 'WALK-GATE' ? 0 : SIDE_CODES.indexOf(String(id).split('-')[1]));
  const boardId = (id) => /^(GS|FS|WALK)-/.test(id);

  /** 9: the side of the chosen space, else the first with a mark, else where the player's guest stands. */
  function openingSide() {
    const marks = (opts.highlights ?? []).filter((h) => boardId(h.space));
    const chosen = marks.find((h) => h.kind === 'chosen');
    if (chosen) return sideOfId(chosen.space);
    const sides = marks.filter((h) => h.kind === 'legal').map((h) => sideOfId(h.space)).sort();
    if (sides.length) return sides[0];
    return opts.state.players[opts.state.turn?.seat ?? 0]?.guest ?? 0;
  }

  /* ---------- building ---------- */

  function spaceItem(entry, lit) {
    const { state } = opts;
    const { space, kind } = entry;
    const i = space.index;
    const owner = kind === 'plinth' ? state.plinthOwner[i] : state.featureOwner[i];
    const highlight = lit.get(space.id);
    const ghost = highlight?.ghost
      ? { ...highlight.ghost, owner: colourOf(highlight.ghost.owner), tile: tileOf(highlight.ghost.tile) }
      : null;
    return {
      kind,
      id: space.id,
      side: space.side,
      terrace: space.terrace,
      value: space.value,
      owner: colourOf(owner),
      statue: kind === 'plinth' && !!state.statue[i],
      tile: kind === 'feature' ? tileOf(state.featureTile[i]) : null,
      highlight: highlight ? { kind: highlight.kind, label: highlight.label, labelIcon: highlight.labelIcon, ghost } : null,
    };
  }

  const itemKey = (it) => [it.owner, it.statue, it.tile?.id ?? it.tile?.name, it.highlight?.kind,
    it.highlight?.ghost && [it.highlight.ghost.piece, it.highlight.ghost.owner, it.highlight.ghost.tile?.name]].join('|');

  /** Brings the model up to date, touching only what changed. */
  function draw() {
    cfg = config();
    const mirror = opts.mirror !== false;
    const want = `${mirror}|${cfg.rulesCode}|${cfg.players}`;
    if (built !== want) {
      ground.remove();
      spaces.forEach((s) => s.group.remove());
      spaces.clear();
      guests.forEach((g) => g.group.remove());
      guests.clear();
      buildGround(ground, { config: cfg, mirror });
      for (let side = 0; side < 4; side += 1) {
        for (let terrace = 0; terrace < 3; terrace += 1) {
          const of = (list) => list.filter((s) => s.side === side && s.terrace === terrace);
          for (const one of rowPlaces(terrace, of(cfg.plinths), of(cfg.features))) {
            spaces.set(one.space.id, { ...one, side, group: scene.group(), key: null });
          }
        }
      }
      built = want;
    }

    const lit = highlights();
    for (const entry of spaces.values()) {
      const item = spaceItem(entry, lit);
      entry.item = item;
      const key = itemKey(item);
      if (key === entry.key) continue;
      entry.key = key;
      buildSpace(entry.group, item, place(entry.side, entry.x, entry.up, entry.z, mirror), sideAngle(entry.side, mirror));
    }

    const taken = [0, 0, 0, 0];
    opts.state.players.forEach((player, seat) => {
      const side = player.guest % 4;
      const colour = colourOf(seat);
      const nth = taken[side];
      taken[side] += 1;
      const key = `${side}|${nth}|${colour}`;
      let held = guests.get(seat);
      if (!held) guests.set(seat, held = { group: scene.group(), key: null });
      if (held.key === key) return;
      held.group.remove();
      held.key = key;
      held.side = side;
      held.nth = nth;
      held.colour = colour;
      buildGuest(held.group, colour, guestPoint(side, nth, mirror)).dataset.seat = seat;
    });

    // rings for the places guests walk to
    walkGroup.remove();
    walks.clear();
    for (const [id, h] of lit) {
      if (!id.startsWith('WALK-')) continue;
      const side = sideOfId(id);
      if (side < 0) continue;
      const gate = id === 'WALK-GATE';
      const spot = { x: gate ? -250 : 0, up: 2, z: PROMENADE_Z, w: gate ? 90 : 330, d: 52 };
      const at_ = place(side, spot.x, spot.up, spot.z, mirror);
      const ring = walkGroup.unit({ floor: -1, at: at_, flat: true }).flat(`ibg-walk ibg-${h.kind}`, spot.w, spot.d, at_, sideAngle(side, mirror));
      ring.dataset.at = id;
      walks.set(id, { ...spot, side, id });
    }

    for (const holder of stage.querySelectorAll('[data-view]')) holder.textContent = viewOf(opts.state, Number(holder.dataset.view));
    words();
    scene.light(yaw);
    scene.render(view, yaw);
    overlay();
  }

  /* ---------- the sign, arrows and side buttons ---------- */

  const sideTitle = (i) => (i === 2 ? "Sculptors' Yard" : `The ${cfg.sides[i].name}`);

  function setHtml(target, html) {
    if (target.ibgHtml === html) return;
    target.ibgHtml = html;
    target.innerHTML = html;
  }

  function words() {
    const { state } = opts;
    const dir = direction(opts.mirror !== false);
    const downward = state.variants.look === 'down';
    const views = downward
      ? [2, 1, 0].map((t) => `${TERRACE_NAMES[t]} <b>${viewOf(state, facing, t)}</b>`).join(' \u00b7 ')
      : `View <b>${viewOf(state, facing)}</b>`;
    const more = downward || opts.compact ? '' : '<span class="ibg-more">: what is still uncovered here</span>';
    setHtml(sign, `<span class="ib-head">${sideTitle(facing)}</span><span class="ibg-signview">${views}${more}</span>`);
    node.setAttribute('aria-label', `The garden, seen from the ${cfg.sides[facing].name}`);

    arrows.forEach((button) => {
      const to = (facing + Number(button.dataset.turn) * dir + 4) % 4;
      button.setAttribute('aria-label', `Turn ${Number(button.dataset.turn) < 0 ? 'left' : 'right'}, to the ${cfg.sides[to].name}`);
    });

    compass.hidden = !!opts.compact;
    if (!compass.childElementCount) {
      for (let i = 0; i < 4; i += 1) {
        const button = el('button', 'ibg-side');
        button.type = 'button';
        button.dataset.side = i;
        compass.append(button);
      }
    }
    const marked = new Set((opts.highlights ?? []).filter((h) => boardId(h.space) && h.kind !== 'recent').map((h) => sideOfId(h.space)));
    for (const button of compass.children) {
      const i = Number(button.dataset.side);
      button.style.order = dir > 0 ? i : 3 - i;
      button.classList.toggle('ibg-on', i === facing);
      button.classList.toggle('ibg-marked', i !== facing && marked.has(i));
      button.setAttribute('aria-pressed', i === facing);
      const v = viewOf(state, i);
      button.setAttribute('aria-label', `${cfg.sides[i].name}, view ${v}${marked.has(i) ? ', has marked spaces' : ''}`);
      setHtml(button, `${M.sideMark(i, { label: '' })}<span class="ibg-sidename">${M.sideInfo(i).short}<small>view</small></span><b>${v}</b>`);
    }
  }

  /* ---------- where things are on the screen ---------- */

  /** Each space of the three sides that show: its floor, its piece and how near it is. */
  function targets() {
    const mirror = opts.mirror !== false;
    const to = projector({ yaw, ...view });
    const list = [];
    for (const entry of spaces.values()) {
      if (((entry.side - facing + 4) % 4) === 2) continue;
      const { item } = entry;
      const quad = [[-23, -23], [23, -23], [23, 23], [-23, 23]].map(([dx, dz]) => to(place(entry.side, entry.x + dx, entry.up, entry.z + dz, mirror)));
      const foot = to(place(entry.side, entry.x, entry.up, entry.z, mirror));
      let body = null;
      const piece = item.highlight?.ghost?.piece ?? (item.owner == null ? null : item.kind === 'feature' ? 'feature' : item.statue ? 'statue' : 'plinth');
      let top = foot;
      if (piece) {
        const size = SIZE[piece];
        const front = to(place(entry.side, entry.x, entry.up, entry.z + size.d / 2, mirror));
        top = to(place(entry.side, entry.x, entry.up + size.top, entry.z, mirror));
        const half = (size.wide / 2) * view.scale * foot.f;
        body = [{ x: foot.x - half, y: top.y }, { x: foot.x + half, y: top.y }, { x: front.x + half, y: front.y }, { x: front.x - half, y: front.y }];
      }
      // the aim point: the front of the block, or the middle of an empty tile
      const aim = piece
        ? to(place(entry.side, entry.x, entry.up + SIZE[piece].h / 2, entry.z + SIZE[piece].d / 2, mirror))
        : foot;
      list.push({ id: entry.space.id, side: entry.side, entry, quad, body, foot, top, aim, near: foot.near });
    }
    for (const walk of walks.values()) {
      if (((walk.side - facing + 4) % 4) === 2) continue;
      const quad = [[-walk.w / 2, -walk.d / 2], [walk.w / 2, -walk.d / 2], [walk.w / 2, walk.d / 2], [-walk.w / 2, walk.d / 2]]
        .map(([dx, dz]) => to(place(walk.side, walk.x + dx, walk.up, walk.z + dz, mirror)));
      const foot = to(place(walk.side, walk.x, walk.up, walk.z, mirror));
      list.push({ id: walk.id, side: walk.side, quad, body: null, foot, top: foot, aim: foot, near: foot.near });
    }
    return list.sort((a, b) => b.near - a.near);
  }

  /** What is under a point of the box: { space } on the facing side, or { side } to turn to, or null. */
  function at(point) {
    const list = targets();
    const answer = (t) => (t.side === facing ? { space: t.id } : { side: t.side });
    const under = list.find((t) => (t.body && inside(point, t.body)) || inside(point, t.quad));
    if (under) return answer(under);
    // a small miss still counts: 44 pixels across at the least
    let best = null;
    let far = 22;
    for (const t of list) {
      if (t.side !== facing) continue;
      const d = Math.hypot(point.x - t.aim.x, point.y - t.aim.y);
      if (d < far) { best = t; far = d; }
    }
    if (best) return answer(best);
    // the body of another side of the garden
    const mirror = opts.mirror !== false;
    const to = projector({ yaw, ...view });
    for (const side of [facing, (facing + 1) % 4, (facing + 3) % 4]) {
      const wedge = [
        place(side, -SLAB.width / 2, 0, SLAB.width / 2, mirror), place(side, SLAB.width / 2, 0, SLAB.width / 2, mirror),
        place(side, BELVEDERE.width / 2, BELVEDERE.base + BELVEDERE.height, BELVEDERE.width / 2, mirror),
        place(side, -BELVEDERE.width / 2, BELVEDERE.base + BELVEDERE.height, BELVEDERE.width / 2, mirror),
      ].map(to);
      if (inside(point, wedge)) return side === facing ? null : { side };
    }
    return null;
  }

  function describe(t) {
    const where = cfg.sides[t.side].name;
    if (!t.entry) return t.id === 'WALK-GATE' ? 'The gate' : `The Promenade at the ${where}`;
    const { item } = t.entry;
    const terrace = `${TERRACE_NAMES[item.terrace]} Terrace, ${where}`;
    const who = item.owner && (item.owner === 'count' ? "The Count's" : M.PLAYERS[item.owner].animal);
    let what;
    if (item.kind === 'plinth') what = item.owner ? `${who} ${item.statue ? 'statue' : 'bare plinth'}, ${terrace}` : `Empty plinth space, ${item.value}, ${terrace}`;
    else what = item.owner ? `${who} ${item.tile?.name ?? 'feature'}, ${terrace}` : `Empty feature space, ${terrace}`;
    const h = item.highlight;
    const state = h?.kind === 'legal' ? ', can choose' : h?.kind === 'chosen' ? ', chosen' : h?.kind === 'recent' ? ', just changed' : '';
    return `${what}${state}${h?.label ? `, ${h.labelIcon === 'favour' ? 'favour ' : ''}${h.label}` : ''}`;
  }

  /** The buttons over the facing side, and the score labels. Hidden while turning. */
  const buttons = new Map();
  function overlay() {
    const busy = !!frame || !!drag?.moved;
    hits.hidden = busy;
    labels.hidden = busy;
    if (busy || !view.width) return;
    const lit = highlights();
    const shown = targets().filter((t) => t.side === facing);
    const order = [...shown].sort((a, b) => a.foot.y - b.foot.y || a.foot.x - b.foot.x);
    const keep = new Set(shown.map((t) => t.id));
    for (const [id, button] of buttons) {
      if (!keep.has(id)) { button.remove(); buttons.delete(id); }
    }
    order.forEach((t, i) => {
      let button = buttons.get(t.id);
      if (!button) {
        button = el('button', 'ibg-hit');
        button.type = 'button';
        button.dataset.space = t.id;
        buttons.set(t.id, button);
      }
      const points = [...t.quad, ...(t.body ?? [])];
      const xs = points.map((p) => p.x);
      const ys = points.map((p) => p.y);
      const w = Math.max(44, Math.max(...xs) - Math.min(...xs));
      const h = Math.max(44, Math.max(...ys) - Math.min(...ys));
      const cx = (Math.max(...xs) + Math.min(...xs)) / 2;
      const cy = (Math.max(...ys) + Math.min(...ys)) / 2;
      button.style.cssText = `left:${cx - w / 2}px;top:${cy - h / 2}px;width:${w}px;height:${h}px;z-index:${shown.length - shown.indexOf(t)}`;
      button.dataset.x = t.aim.x.toFixed(1);
      button.dataset.y = t.aim.y.toFixed(1);
      const kind = lit.get(t.id)?.kind;
      button.tabIndex = kind === 'legal' || kind === 'chosen' ? 0 : -1;
      button.setAttribute('aria-label', describe(t));
      // Tab follows the order on the screen; a button that has focus is not moved
      if (hits.children[i] !== button && document.activeElement !== button) hits.insertBefore(button, hits.children[i] ?? null);
    });

    labels.textContent = '';
    const placed = [];
    for (const t of [...shown].sort((a, b) => a.top.x - b.top.x)) {
      const h = lit.get(t.id);
      if (!h?.label) continue;
      const tag = el('span', 'ibg-label', `${h.labelIcon === 'favour' ? M.picture('favour') : ''}<span></span>`);
      tag.lastElementChild.textContent = h.label;
      tag.dataset.for = t.id;
      labels.append(tag);
      const w = tag.offsetWidth;
      const tall = tag.offsetHeight;
      const x = Math.max(2, Math.min(view.width - w - 2, t.top.x - w / 2));
      let y = t.top.y - tall - 1;
      // if two would overlap, raise this one
      for (let again = true; again;) {
        again = false;
        for (const other of placed) {
          if (x < other.x + other.w + 2 && other.x < x + w + 2 && y < other.y + other.h + 1 && other.y < y + tall + 1) {
            y = other.y - tall - 2;
            again = true;
          }
        }
      }
      placed.push({ x, y, w, h: tall });
      tag.style.left = `${x}px`;
      tag.style.top = `${y}px`;
    }
    if (focusWanted) {
      buttons.get(focusWanted)?.focus();
      focusWanted = null;
    }
  }

  /* ---------- size and turning ---------- */

  function setYaw(value) {
    yaw = value;
    scene.render(view, yaw);
  }

  function measure() {
    const width = node.clientWidth;
    const height = node.clientHeight;
    if (!width || !height) return;
    const compact = !!opts.compact;
    const small = !compact && width < 620;
    node.classList.toggle('ibg-compact', compact);
    node.classList.toggle('ibg-small', small || width < 430);
    const margin = compact ? { side: 3, top: 30, bottom: 4 } : { side: small ? 8 : 62, top: small ? 46 : 14, bottom: 62 };
    view = { width, height, ...fit(width, height, margin) };
    scene.render(view, yaw);
    overlay();
  }

  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
  }

  /** Turns to a side by the shortest way. Resolves when it is there. */
  function turnTo(side, { quiet = false } = {}) {
    side = ((side % 4) + 4) % 4;
    const before = facing;
    const mirror = opts.mirror !== false;
    let goal = yawFor(side, mirror);
    goal += Math.round((yaw - goal) / 360) * 360;
    stop();
    facing = side;
    words();
    scene.light(goal);
    const done = () => {
      frame = 0;
      setYaw(goal);
      overlay();
      if (side !== before && !quiet) opts.onFacing?.(side);
    };
    if (Math.abs(goal - yaw) < 0.01) { done(); return Promise.resolve(); }
    if (still()) {
      clearTimeout(fade);
      stage.classList.remove('ibg-fading');
      stage.style.opacity = '0.15';
      done();
      void stage.offsetWidth;
      stage.classList.add('ibg-fading');
      stage.style.opacity = '';
      fade = setTimeout(() => stage.classList.remove('ibg-fading'), 200);
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const from = yaw;
      let began = null;
      const step = (now) => {
        began ??= now;
        const t = Math.min(1, (now - began) / TURN_MS);
        if (t >= 1) { done(); resolve(); return; }
        const eased = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
        setYaw(from + (goal - from) * eased);
        frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
      overlay();
    });
  }

  /** -1 brings the side on the left to the front, +1 the side on the right. */
  const turnBy = (step) => turnTo(facing + step * direction(opts.mirror !== false));

  /* ---------- input ---------- */

  const local = (event) => {
    const box = node.getBoundingClientRect();
    // the box may be scaled by whoever mounts it
    return { x: (event.clientX - box.left) * (node.offsetWidth / box.width || 1), y: (event.clientY - box.top) * (node.offsetHeight / box.height || 1) };
  };
  const control = (target) => target.closest?.('.ibg-turn, .ibg-side, .ibg-sign');

  function onDown(event) {
    if (event.button !== 0 || control(event.target) || drag) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, from: null, moved: false, side: facing };
  }

  function onMove(event) {
    if (!drag) {
      if (event.pointerType === 'mouse' && !frame) node.style.cursor = !control(event.target) && at(local(event)) ? 'pointer' : '';
      return;
    }
    if (event.pointerId !== drag.id) return;
    const dx = event.clientX - drag.x;
    if (!drag.moved) {
      if (Math.abs(dx) < DRAG_TAP && Math.abs(event.clientY - drag.y) < DRAG_TAP) return;
      drag.moved = true;
      stop();
      drag.from = yaw;
      node.setPointerCapture?.(drag.id);
      node.classList.add('ibg-dragging');
      overlay();
    }
    if (!still()) setYaw(drag.from + Math.max(-90, Math.min(90, dx * DRAG_DEG)));
  }

  function release() {
    const was = drag;
    drag = null;
    node.classList.remove('ibg-dragging');
    return was;
  }

  function onUp(event) {
    if (!drag || event.pointerId !== drag.id) return;
    const was = release();
    if (was.moved) {
      const dx = event.clientX - was.x;
      // dragging the garden to the right brings round the side on the left
      if (Math.abs(dx) >= DRAG_TURN) turnBy(dx > 0 ? -1 : 1);
      else turnTo(facing);
      return;
    }
    if (frame) return;
    press(at(local(event)));
  }

  function onCancel(event) {
    if (!drag || event.pointerId !== drag.id) return;
    if (release().moved) turnTo(facing);
  }

  function press(found) {
    if (!found) return;
    if (found.space) opts.onSpace?.(found.space);
    else turnTo(found.side);
  }

  function onClick(event) {
    const target = event.target.closest?.('button');
    if (!target) return;
    if (target.dataset.turn) turnBy(Number(target.dataset.turn));
    else if (target.classList.contains('ibg-side')) turnTo(Number(target.dataset.side));
    // a press with a pointer is read where it lands, in onUp; this is the keyboard
    else if (target.dataset.space && event.detail === 0 && !frame) opts.onSpace?.(target.dataset.space);
  }

  function onKey(event) {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (!step || event.altKey || event.ctrlKey || event.metaKey) return;
    const marked = [...hits.children].filter((b) => b.tabIndex === 0);
    const on = marked.indexOf(document.activeElement);
    const vertical = event.key === 'ArrowUp' || event.key === 'ArrowDown';
    if (marked.length && !frame) {
      // between marked spaces
      marked[on < 0 ? (step > 0 ? 0 : marked.length - 1) : (on + step + marked.length) % marked.length].focus();
    } else if (!vertical) {
      turnBy(step);
      node.focus({ preventScroll: true });
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }

  const listeners = { pointerdown: onDown, pointermove: onMove, pointerup: onUp, pointercancel: onCancel, click: onClick, keydown: onKey };
  for (const [type, fn] of Object.entries(listeners)) node.addEventListener(type, fn);
  // measured on the next frame, so that the observer is never fed by its own work
  const watcher = new ResizeObserver(() => requestAnimationFrame(() => { if (!dead) measure(); }));
  watcher.observe(node);

  /* ---------- start ---------- */

  function start() {
    setArtProperties(node);
    built = null;
    draw();
    measure();
  }

  facing = opts.facing ?? openingSide();
  yaw = yawFor(facing, opts.mirror !== false);
  start();
  if (!artEntry('guest')) M.loadArt().then(() => { if (!dead) start(); });

  const shown = () => {
    if (dead) return;
    node.classList.remove('ibg-loading');
    measure();
  };
  if (sheet.node.sheet) shown();
  else {
    sheet.node.addEventListener('load', shown, { once: true });
    sheet.node.addEventListener('error', shown, { once: true });
  }

  return {
    /** Takes any of the mount options. */
    update(next = {}) {
      if (dead) return;
      const changed = { ...next };
      for (const key of Object.keys(changed)) if (changed[key] === undefined && key !== 'facing') delete changed[key];
      const flipped = 'mirror' in changed && (changed.mirror !== false) !== (opts.mirror !== false);
      opts = { ...opts, ...changed };
      const active = hits.contains(document.activeElement) ? document.activeElement.dataset.space : null;
      if (flipped) {
        stop();
        yaw = yawFor(facing, opts.mirror !== false);
      }
      draw();
      if (flipped || 'compact' in changed) measure();
      if (active) buttons.get(active)?.focus();
      if (changed.facing != null && changed.facing !== facing) turnTo(changed.facing);
    },
    face(side) {
      return dead ? Promise.resolve() : turnTo(side);
    },
    destroy() {
      if (dead) return;
      dead = true;
      stop();
      clearTimeout(fade);
      watcher.disconnect();
      for (const [type, fn] of Object.entries(listeners)) node.removeEventListener(type, fn);
      node.remove();
      releaseStyles();
    },
  };
}
