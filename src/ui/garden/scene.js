// Builds the pieces of the model as flat elements, each put into perspective with
// its own matrix3d. The paint order is worked out here from the stepped shape of
// the garden, not left to the browser's 3D sorting, which differs between them.

import * as M from '../shared/marks.js';
import { ART, artUrl } from '../art.js';
import {
  BELVEDERE, GUEST_GAP, GUEST_X, PROMENADE_Z, SLAB, STRETCH, TERRACE, direction, place, projector, sideAngle,
} from './layout.js';

const RAD = Math.PI / 180;

export function el(tag, className, html) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (html != null) node.innerHTML = html;
  return node;
}

// Levels: -1 the promenade slab, 0 to 2 the terraces, 3 the Belvedere.
/** Half the width of the block that stands on each floor: what can hide a thing on that floor. */
const ABOVE = [...TERRACE.map((t) => t.width / 2), BELVEDERE.width / 2];
const QUADRANTS = [0, 1, 2, 3].map((q) => ({ x: Math.round(Math.sin(q * 90 * RAD)), z: Math.round(Math.cos(q * 90 * RAD)) }));
const quadrant = (angle) => (((Math.round(angle / 90) % 4) + 4) % 4);

const shift = (p, v, n) => ({ x: p.x + v.x * n, y: p.y + v.y * n, z: p.z + v.z * n });
const across = (angle) => ({ x: Math.cos(angle * RAD), y: 0, z: -Math.sin(angle * RAD) });
const out = (angle) => ({ x: Math.sin(angle * RAD), y: 0, z: Math.cos(angle * RAD) });
const DOWN = { x: 0, y: 1, z: 0 };

/** The CSS transform that lays a w by h element on the plane at o, spanned by u and v. */
function matrix(to, part) {
  const a = to(part.o);
  const b = to(shift(part.o, part.u, part.w));
  const c = to(shift(part.o, part.v, part.h));
  // a back face turns its corners the other way round
  if ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) <= 0.5) return null;
  const wa = 1 / a.f;
  const wb = 1 / b.f;
  const wc = 1 / c.f;
  const n = (value) => +value.toFixed(8);
  return `matrix3d(${n((b.x * wb - a.x * wa) / part.w / wa)},${n((b.y * wb - a.y * wa) / part.w / wa)},0,${n((wb - wa) / part.w / wa)},`
    + `${n((c.x * wc - a.x * wa) / part.h / wa)},${n((c.y * wc - a.y * wa) / part.h / wa)},0,${n((wc - wa) / part.h / wa)},`
    + `0,0,1,0,${n(a.x)},${n(a.y)},0,1)`;
}

/**
 * The model's elements. A group holds units that are built and removed together.
 * A unit is one thing as far as the paint order goes: the stonework of a level,
 * or something standing or lying on a floor.
 */
export function createScene(stage) {
  const units = new Set();
  const shaded = new Set();

  function group() {
    const nodes = [];
    const own = [];
    const lit = [];

    /** `what`: { structure: level } or { floor: level, at: point, flat }. */
    function unit(what) {
      const made = { ...what, parts: [] };
      units.add(made);
      own.push(made);

      const part = (className, w, h, spec, html) => {
        const node = el('div', `ibg-q ${className}`, html);
        node.style.width = `${w}px`;
        node.style.height = `${h}px`;
        stage.append(node);
        nodes.push(node);
        made.parts.push({ node, w, h, ...spec });
        return node;
      };
      /** A flat element lying on a floor, centred on `point`. */
      const flat = (className, w, d, point, angle, html) =>
        part(className, w, d, { u: across(angle), v: out(angle), o: shift(shift(point, across(angle), -w / 2), out(angle), -d / 2) }, html);

      return {
        flat,
        /** A block: four walls and a top. `point` is the middle of its foot. */
        box(className, { w, d = w, h, point, angle, lip = 0, face = '', top = '' }) {
          for (let k = 0; k < 4; k += 1) {
            const turn = angle + k * 90;
            const wide = k % 2 ? d : w;
            const middle = shift({ ...point, y: point.y - h / 2 }, out(turn), (k % 2 ? w : d) / 2);
            const node = part(`ibg-wall ${className}`, wide, h,
              { u: across(turn), v: DOWN, o: shift(shift(middle, across(turn), -wide / 2), DOWN, -h / 2), quadrant: quadrant(turn) },
              `${face}<i class="ibg-shade"></i>`);
            const one = { shade: node.lastElementChild, angle: turn };
            shaded.add(one);
            lit.push(one);
          }
          flat(`ibg-top ${className}`, w + lip, d + lip, { ...point, y: point.y - h }, angle, top);
        },
        /** A picture that stands on a floor and turns to face the viewer. */
        stand(className, w, h, point, html) {
          return part(`ibg-stand ${className}`, w, h, { point, standing: true }, html);
        },
      };
    }

    return {
      nodes,
      unit,
      remove() {
        nodes.splice(0).forEach((n) => n.remove());
        own.splice(0).forEach((u) => units.delete(u));
        lit.splice(0).forEach((f) => shaded.delete(f));
      },
    };
  }

  /** Puts every element where it shows from this angle, in the right order. */
  function render(view, yaw) {
    if (!view.width) return;
    const to = projector({ ...view, yaw });
    const facing = { x: Math.cos(yaw * RAD), y: 0, z: Math.sin(yaw * RAD) };

    for (const one of units) {
      for (const part of one.parts) {
        if (part.standing) {
          part.u = facing;
          part.v = { x: 0, y: STRETCH, z: 0 };
          part.o = shift(shift(part.point, facing, -part.w / 2), part.v, -part.h);
        }
        part.css = matrix(to, part);
      }
      if (one.at) one.depth = to(one.at).near;
    }

    const structure = [];
    const standing = [];
    for (const one of units) {
      if (one.structure != null) (structure[one.structure + 1] ??= []).push(one);
      else standing.push(one);
    }
    // which walls of each block show: a thing beyond one of them is in front of the block
    const seen = [0, 1, 2, 3].map((level) => {
      const shown = new Set();
      for (const one of structure[level + 1] ?? []) {
        for (const part of one.parts) if (part.quadrant != null && part.css) shown.add(part.quadrant);
      }
      return shown;
    });
    const inFront = (one) => {
      const half = ABOVE[one.floor + 1];
      return QUADRANTS.some((n, q) => one.at.x * n.x + one.at.z * n.z > half && seen[one.floor + 1].has(q));
    };
    const layers = standing.map((one) => ({ one, near: inFront(one) }))
      .sort((a, b) => Number(b.one.flat ?? false) - Number(a.one.flat ?? false) || a.one.depth - b.one.depth);

    let order = 0;
    const paint = (one) => {
      for (const part of one.parts) {
        const { style } = part.node;
        // a hidden face keeps its place in the count, so the others' numbers change less
        order += 1;
        if (!part.css) { style.display = 'none'; continue; }
        style.display = '';
        style.transform = part.css;
        if (part.z !== order) { part.z = order; style.zIndex = order; }
      }
    };
    // the stonework of a level, the things behind the next block, that block, then the things in front
    const level = (n) => {
      (structure[n + 1] ?? []).forEach(paint);
      if (n > 2) return;
      layers.filter((l) => !l.near && l.one.floor === n).forEach((l) => paint(l.one));
      level(n + 1);
      layers.filter((l) => l.near && l.one.floor === n).forEach((l) => paint(l.one));
    };
    level(-1);
  }

  return {
    group,
    render,
    /** Lights the walls: the one that faces the viewer is lightest, the far one darkest. */
    light(yaw) {
      for (const one of shaded) {
        const a = (one.angle + yaw) * RAD;
        one.shade.style.opacity = Math.max(0, Math.min(0.42, 0.17 * (1 - Math.cos(a)) + 0.07 * Math.sin(a))).toFixed(3);
      }
    },
  };
}

/* ---------- the stonework that never changes ---------- */

export function buildGround(group, { config, mirror }) {
  const origin = { x: 0, y: 0, z: 0 };
  const slab = group.unit({ structure: -1 });
  slab.flat('ibg-water-shadow', 760, 760, { x: 0, y: SLAB.height + 3, z: 0 }, 0);
  slab.box('ibg-slab', { w: SLAB.width, h: SLAB.height, point: { x: 0, y: SLAB.height, z: 0 }, angle: 0 });

  // the promenade of each side, mitred at the corners, with its name lying on it
  config.sides.forEach((side, i) => {
    const name = side.name === "Sculptors' Yard" ? side.name : `The ${side.name}`;
    const arrows = `<span class="ibg-chev">${direction(mirror) > 0 ? '\u203a\u203a\u203a' : '\u2039\u2039\u2039'}</span>`;
    const words = `<span class="ibg-name">${name}</span><b class="ibg-pview" data-view="${i}"></b>`;
    const node = slab.flat(`ibg-prom ${M.sideInfo(i).cls}`, SLAB.width, 62, place(i, 0, 1, PROMENADE_Z - 1, mirror), sideAngle(i, mirror),
      direction(mirror) > 0 ? words + arrows : arrows + words);
    node.dataset.side = i;
    node.classList.add(direction(mirror) > 0 ? 'ibg-from-left' : 'ibg-from-right');
  });
  // the gate: an arch behind the guests who have not set out
  const gate = place(0, GUEST_X + GUEST_GAP * 0.9, 0, PROMENADE_Z - 26, mirror);
  group.unit({ floor: -1, at: gate }).stand('ibg-gate', 68, 68, gate, '<span>Gate</span>');

  TERRACE.forEach((t, level) => {
    const stone = group.unit({ structure: level });
    stone.box('ibg-terrace', { w: t.width, h: t.height, point: { ...origin, y: -t.base }, angle: 0, lip: 8 });
    const floor = t.base + t.height;
    // the shade at the foot of the block above
    const next = TERRACE[level + 1]?.width ?? BELVEDERE.width;
    stone.flat('ibg-foot', next, next, { x: 0, y: -(floor + 0.6), z: 0 }, 0);
    // a rose bed, a clipped tree or an urn at each corner
    const c = t.width / 2 - [26, 26, 18][level];
    for (const [x, z] of [[c, c], [-c, c], [c, -c], [-c, -c]]) {
      const at_ = { x, y: -floor, z };
      if (level === 1) group.unit({ floor: level, at: at_ }).stand('ibg-decor', 30, 40, at_, M.picture('plant-box'));
      else {
        const size = level ? 30 : 40;
        group.unit({ floor: level, at: at_, flat: true }).flat('ibg-bed', size, size, at_, 0, M.picture(level ? 'garden-top-urn' : 'garden-top-roses'));
      }
    }
  });
  group.unit({ structure: 3 }).box('ibg-belvedere', { w: BELVEDERE.width, h: BELVEDERE.height, point: { x: 0, y: -BELVEDERE.base, z: 0 }, angle: 0, lip: 8 });
}

/* ---------- spaces and what stands on them ---------- */

const hatFace = () => `<span class="ibg-emblemface">${M.picture('favour')}</span>`;
const shapeFace = (colour) => `<span class="ibg-emblemface">${M.shape(colour, { label: '' })}</span>`;

/** Block sizes. `top` is the height a piece reaches above the floor, for hit areas and labels. */
export const SIZE = {
  statue: { w: 36, d: 30, h: 27, top: 88, wide: 48 },
  plinth: { w: 45, d: 34, h: 24, top: 56, wide: 45 },
  feature: { w: 44, d: 26, h: 18, top: 64, wide: 46 },
};

/** Draws a plinth or statue. `owner`: a colour, or 'count'. */
function drawPlinth(unit, where, angle, owner, statue, cls) {
  const info = M.playerInfo(owner === 'count' ? null : owner);
  const size = statue ? SIZE.statue : SIZE.plinth;
  const face = info.id === 'count' ? hatFace() : shapeFace(info.id);
  unit.box(`ibg-block ${info.cls} ${cls}`, { w: size.w, d: size.d, h: size.h, point: where, angle, face });
  const cap = { ...where, y: where.y - size.h };
  if (statue) {
    unit.stand(`ibg-statue ${cls}`, 50, 50, cap, M.picture(ART.statue(info.id)));
  } else {
    unit.stand(`ibg-bare ${cls}`, 34, 28, cap, M.picture(info.id === 'count' ? 'favour' : 'plinth'));
  }
}

/** Draws a feature: its picture on a low base that shows what it gives, with its owner's pennant. */
function drawFeature(unit, where, angle, tile, owner, cls) {
  const info = owner === undefined ? null : M.playerInfo(owner === 'count' ? null : owner);
  const paid = tile ? M.reward(tile.effect, tile.amount, { label: '' }) : '';
  unit.box(`ibg-fbase ${info?.cls ?? ''} ${cls}`, {
    w: SIZE.feature.w, d: SIZE.feature.d, h: SIZE.feature.h, point: where, angle, face: `<span class="ibg-rw">${paid}</span>`,
  });
  const art = M.picture(tile ? ART.feature(tile.name) : 'feature-fountain');
  const mark = !info ? '' : info.id === 'count'
    ? `<span class="ibg-hat">${M.picture('favour')}</span>`
    : `<span class="ibg-pennant">${M.flag(info.id, { label: '' })}</span>`;
  unit.stand(`ibg-feature ${cls}`, 46, 42, { ...where, y: where.y - SIZE.feature.h }, art + mark);
}

/**
 * One plinth or feature space. `it`: { kind, id, owner, statue, tile, highlight,
 * value, side, terrace }. Owners are colours, 'count' or null.
 */
export function buildSpace(group, it, point, angle) {
  group.remove();
  const kind = it.highlight?.kind ?? '';
  const ghost = it.highlight?.ghost ?? null;
  const occupied = it.owner != null || ghost;
  const mark = kind ? `ibg-${kind}` : '';

  const floor = { ...point, y: point.y - 1.2 };
  const on = { floor: it.terrace, at: point };
  const slot = group.unit({ ...on, flat: true }).flat(`ibg-slot ibg-slot-${it.kind} ${occupied ? 'ibg-full' : ''} ${mark}`, 44, 44, floor, angle,
    occupied ? '' : it.kind === 'plinth' ? `<b>${it.value}</b>` : M.picture('feature-fountain'));
  slot.dataset.at = it.id;

  const unit = group.unit(on);
  const ghostCls = ghost ? `ibg-ghost ${kind === 'chosen' ? 'ibg-ghost-chosen' : ''}` : '';
  const colour = ghost ? ghost.owner : it.owner;
  const cls = `${ghostCls} ${mark}`;
  if (ghost?.piece === 'feature') {
    drawFeature(unit, point, angle, ghost.tile, colour, cls);
  } else if (ghost) {
    drawPlinth(unit, point, angle, colour, ghost.piece === 'statue', cls);
  } else if (it.owner != null) {
    if (it.kind === 'feature') drawFeature(unit, point, angle, it.tile, it.owner, cls);
    else drawPlinth(unit, point, angle, it.owner, it.statue, cls);
  }
  for (const node of group.nodes) node.dataset.at = it.id;
}

/** The guest of one seat, on the promenade at the start of the side it walks next. */
export function guestPoint(side, place_, mirror) {
  return place(side, GUEST_X + place_ * GUEST_GAP, 1, PROMENADE_Z + (place_ % 2 ? 12 : -6), mirror);
}

export function buildGuest(group, colour, point) {
  return group.unit({ floor: -1, at: point }).stand('ibg-guest', 28, 40, point, M.guest(colour, { label: '' }));
}

/** The pictures used as backgrounds, set as properties of the root. */
export function setArtProperties(node) {
  for (const [name, id] of [['wall', 'wall'], ['paving', 'paving'], ['belvedere', 'belvedere'], ['scene', 'scene-harbour']]) {
    const url = artUrl(id);
    if (url) node.style.setProperty(`--ibg-art-${name}`, `url("${url}")`);
  }
}
