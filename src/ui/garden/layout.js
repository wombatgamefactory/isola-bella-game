// The garden model's measurements and its projection to the screen. Pure numbers,
// no DOM. Model axes are those of CSS: x to the right, y downwards, z towards the
// viewer of side 0. A "side-local" point is seen from the front of its own side,
// with its first space on the left; place() turns it into a model point.

export const TILT = -33;
export const PERSPECTIVE = 1500;
export const ORIGIN_Y = 0.2; // the perspective origin, as a part of the box height
export const PEEK = 11; // degrees past a side, so that the next one shows
export const STRETCH = 1.14; // standing pictures are stretched to make up for the tilt

export const SLAB = { width: 600, height: 10 };
export const TERRACE = [
  { width: 480, base: 0, height: 48 },
  { width: 356, base: 48, height: 48 },
  { width: 232, base: 96, height: 48 },
];
export const BELVEDERE = { width: 104, base: 144, height: 34 };

/** Where the spaces of each terrace lie: the height of its floor, its distance from the middle, and the gap between places. */
export const ROW = [
  { floor: 48, z: 211, pitch: 55 },
  { floor: 96, z: 148, pitch: 58 },
  { floor: 144, z: 87, pitch: 50 },
];

export const PROMENADE_Z = 270;
export const GUEST_X = -268;
export const GUEST_GAP = 29;

const RAD = Math.PI / 180;

/** +1 when sides and spaces run left to right in walking order, -1 for the printed board. */
export const direction = (mirror) => (mirror ? 1 : -1);

/** The angle in the model of a side's front, in degrees. */
export const sideAngle = (side, mirror) => direction(mirror) * side * 90;

/** The turn of the whole model that brings a side to the front. */
export const yawFor = (side, mirror) => -sideAngle(side, mirror) - direction(mirror) * PEEK;

/** A side-local point as a model point. `up` is the height above the promenade. */
export function place(side, x, up, z, mirror) {
  const a = sideAngle(side, mirror) * RAD;
  const lx = direction(mirror) * x;
  return { x: lx * Math.cos(a) + z * Math.sin(a), y: -up, z: -lx * Math.sin(a) + z * Math.cos(a) };
}

/**
 * The places along one terrace, in walking order: plinth and feature in turn,
 * as on the board. `plinths` and `features` are that side's spaces of the terrace.
 */
export function rowPlaces(terrace, plinths, features) {
  const inOrder = [];
  const p = [...plinths].sort((a, b) => a.number - b.number);
  const f = [...features].sort((a, b) => a.number - b.number);
  for (let i = 0; i < Math.max(p.length, f.length); i += 1) {
    if (p[i]) inOrder.push({ kind: 'plinth', space: p[i] });
    if (f[i]) inOrder.push({ kind: 'feature', space: f[i] });
  }
  const { floor, z, pitch } = ROW[terrace];
  return inOrder.map((one, i) => ({ ...one, x: (i - (inOrder.length - 1) / 2) * pitch, up: floor, z }));
}

/** A function that gives the screen position of a model point. `near` grows towards the viewer. */
export function projector({ yaw, scale, ox, oy, width, height }) {
  const cy = Math.cos(yaw * RAD);
  const sy = Math.sin(yaw * RAD);
  const ct = Math.cos(TILT * RAD);
  const st = Math.sin(TILT * RAD);
  const px = width / 2;
  const py = height * ORIGIN_Y;
  return (p) => {
    const x = p.x * cy + p.z * sy;
    const z1 = -p.x * sy + p.z * cy;
    const y = p.y * ct - z1 * st;
    const z = p.y * st + z1 * ct;
    const f = PERSPECTIVE / (PERSPECTIVE - z * scale);
    return { x: px + (ox + x * scale - px) * f, y: py + (oy + y * scale - py) * f, near: z, f };
  };
}

/**
 * The scale and the height of the model's middle that fit it in a box, the same
 * for every side. `margin`: room to keep for the sign, arrows and buttons.
 */
export function fit(width, height, margin) {
  const points = [];
  const add = (x, up, z) => points.push(place(0, x, up, z, true));
  // the facing side: every space with its tallest piece, its guests, its promenade
  for (const x of [-190, 190]) add(x, ROW[0].floor, ROW[0].z + 22);
  for (const x of [-108, 108]) add(x, ROW[1].floor + 92, ROW[1].z);
  for (const x of [GUEST_X - 14, 250]) add(x, 0, PROMENADE_Z + 22);
  add(GUEST_X, 58, PROMENADE_Z);
  add(0, 0, 302);
  // the far side: its statues stand highest on the screen
  for (const x of [-80, 80]) add(x, ROW[2].floor + 92, -ROW[2].z);
  for (const x of [-190, 190]) add(x, ROW[0].floor + 90, -ROW[0].z);

  const yaw = yawFor(0, true);
  const wide = width / 2 - margin.side;
  const tall = height - margin.top - margin.bottom;
  let scale = 0.8;
  let oy = height / 2;
  for (let i = 0; i < 12; i += 1) {
    const to = projector({ yaw, scale, ox: width / 2, oy, width, height });
    const seen = points.map(to);
    const half = Math.max(...seen.map((s) => Math.abs(s.x - width / 2)));
    const top = Math.min(...seen.map((s) => s.y));
    const bottom = Math.max(...seen.map((s) => s.y));
    oy += margin.top + tall / 2 - (top + bottom) / 2;
    scale *= Math.min(wide / half, tall / (bottom - top)) ** 0.8;
    scale = Math.max(0.2, Math.min(1.45, scale));
  }
  return { scale, ox: width / 2, oy };
}

/** True when a point is inside a convex or simple polygon. */
export function inside(point, polygon) {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[i];
    const b = polygon[j];
    if ((a.y > point.y) !== (b.y > point.y) && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}
