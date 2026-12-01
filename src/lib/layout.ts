// Automatic layout: force-directed placement of entities and relationships, attributes fanned out around them.
import { type Model, type Entity, type Relationship, type Attribute, attributesOf } from './model';

// node sizes, shared with the canvas so the layout knows how much room each shape takes
const CH = 8.5;
export const entityHalf = (n: string) => ({ hw: Math.max(55, (n.length * CH) / 2 + 18), hh: 25 });
export const relHalf = (n: string) => ({ hw: Math.max(62, (n.length * CH) / 2 + 36), hh: 34 });
const half = (n: Entity | Relationship) => (n.kind === 'entity' ? entityHalf(n.name) : relHalf(n.name));

const EDGE = 170;        // ideal distance between connected nodes
const ITERATIONS = 300;
const GAP = 30;          // minimum free space between node boxes
const ATTR_ROOM = 55;    // extra room around nodes that carry attributes

/** New positions for every entity, relationship and attribute of `m`, keyed by item id. Deterministic. */
export function autoLayout(m: Model): Record<number, [number, number]> {
  const nodes = m.items.filter((i): i is Entity | Relationship => i.kind === 'entity' || i.kind === 'relationship');
  if (!nodes.length) return {};
  const index = new Map(nodes.map((n, i) => [n.id, i]));
  // start from the current positions; a small deterministic offset separates nodes that sit on the same spot
  const pos = nodes.map((n, i) => ({ x: n.x + ((i * 7) % 13) - 6, y: n.y + ((i * 11) % 13) - 6 }));
  const size = nodes.map(half);
  const room = nodes.map((n) => (attributesOf(m, n.id).length ? ATTR_ROOM : 0));

  const edges: [number, number][] = [];
  const genEdges: [number, number][] = []; // [parent, child]
  for (const i of m.items) {
    if (i.kind === 'participation') edges.push([index.get(i.relationship)!, index.get(i.entity)!]);
    if (i.kind === 'generalization') {
      for (const c of i.children) {
        edges.push([index.get(i.parent)!, index.get(c)!]);
        genEdges.push([index.get(i.parent)!, index.get(c)!]);
      }
    }
  }

  const old = centroid(nodes); // the diagram stays centred where it was
  let temp = EDGE / 3;
  for (let it = 0; it < ITERATIONS; it++) {
    const disp = pos.map(() => ({ x: 0, y: 0 }));
    const push = (i: number, dx: number, dy: number) => { disp[i].x += dx; disp[i].y += dy; };
    for (let i = 0; i < pos.length; i++) {
      for (let j = i + 1; j < pos.length; j++) {
        const dx = pos[i].x - pos[j].x, dy = pos[i].y - pos[j].y;
        const d = Math.max(Math.hypot(dx, dy), 1);
        const minD = Math.max(size[i].hw, size[i].hh) + Math.max(size[j].hw, size[j].hh) + room[i] + room[j] + GAP;
        const f = (EDGE * EDGE) / d + (d < minD ? (minD - d) * 2 : 0);
        push(i, (dx / d) * f, (dy / d) * f);
        push(j, (-dx / d) * f, (-dy / d) * f);
      }
    }
    for (const [a, b] of edges) {
      const dx = pos[a].x - pos[b].x, dy = pos[a].y - pos[b].y;
      const d = Math.max(Math.hypot(dx, dy), 1);
      const f = (d * d) / EDGE;
      push(a, (-dx / d) * f, (-dy / d) * f);
      push(b, (dx / d) * f, (dy / d) * f);
    }
    for (const [p, c] of genEdges) {
      // children below their parent
      const short = EDGE * 0.8 - (pos[c].y - pos[p].y);
      if (short > 0) { push(p, 0, -short); push(c, 0, short); }
    }
    const c = centroid(pos);
    for (let i = 0; i < pos.length; i++) {
      push(i, (c.x - pos[i].x) * 0.05, (c.y - pos[i].y) * 0.05); // mild gravity keeps disconnected parts together
      const len = Math.hypot(disp[i].x, disp[i].y);
      if (len > 0) {
        pos[i].x += (disp[i].x / len) * Math.min(len, temp);
        pos[i].y += (disp[i].y / len) * Math.min(len, temp);
      }
    }
    temp = Math.max(temp * 0.985, 1);
  }
  removeOverlaps(pos, size, room);

  const now = centroid(pos);
  const out: Record<number, [number, number]> = {};
  nodes.forEach((n, i) => {
    pos[i].x += old.x - now.x;
    pos[i].y += old.y - now.y;
    out[n.id] = [round(pos[i].x), round(pos[i].y)];
  });

  // attributes: fanned out in the widest free angle around their owner
  nodes.forEach((n, i) => {
    const attrs = attributesOf(m, n.id);
    if (!attrs.length) return;
    const neighbours = edges.flatMap(([a, b]) => (a === i ? [b] : b === i ? [a] : []))
      .map((j) => Math.atan2(pos[j].y - pos[i].y, pos[j].x - pos[i].x));
    const [center, width] = widestGap(neighbours);
    const step = Math.min(width / (attrs.length + 1), Math.PI / 5);
    attrs.forEach((a, k) => {
      const angle = center + (k - (attrs.length - 1) / 2) * step;
      // alternate two distances so neighbouring labels do not collide
      const r = extent(size[i], angle) + 45 + (k % 2) * 28;
      const ax = pos[i].x + Math.cos(angle) * r, ay = pos[i].y + Math.sin(angle) * r;
      out[a.id] = [round(ax), round(ay)];
      placeSubattributes(m, a, ax, ay, angle, out);
    });
  });
  return out;
}

function placeSubattributes(m: Model, a: Attribute, x: number, y: number, angle: number, out: Record<number, [number, number]>) {
  const subs = attributesOf(m, a.id);
  subs.forEach((s, k) => {
    const sa = angle + (k - (subs.length - 1) / 2) * (Math.PI / 4.5);
    out[s.id] = [round(x + Math.cos(sa) * 60), round(y + Math.sin(sa) * 60)];
  });
}

/** Middle and width of the largest angular gap between `angles`; straight up when there are none. */
function widestGap(angles: number[]): [number, number] {
  if (!angles.length) return [-Math.PI / 2, 2 * Math.PI];
  const a = [...angles].sort((x, y) => x - y);
  let best: [number, number] = [a[0], 0];
  a.forEach((v, k) => {
    const next = k === a.length - 1 ? a[0] + 2 * Math.PI : a[k + 1];
    if (next - v > best[1]) best = [v + (next - v) / 2, next - v];
  });
  return best;
}

/** Distance from the center to the edge of a w×h box in direction `angle`. */
function extent(s: { hw: number; hh: number }, angle: number) {
  const c = Math.abs(Math.cos(angle)), si = Math.abs(Math.sin(angle));
  return Math.min(c > 1e-6 ? s.hw / c : Infinity, si > 1e-6 ? s.hh / si : Infinity);
}

/** Pushes overlapping boxes apart along the axis where they overlap least. */
function removeOverlaps(pos: { x: number; y: number }[], size: { hw: number; hh: number }[], room: number[]) {
  for (let pass = 0; pass < 100; pass++) {
    let moved = false;
    for (let i = 0; i < pos.length; i++) {
      for (let j = i + 1; j < pos.length; j++) {
        const ox = size[i].hw + size[j].hw + GAP + room[i] + room[j] - Math.abs(pos[i].x - pos[j].x);
        const oy = size[i].hh + size[j].hh + GAP + room[i] + room[j] - Math.abs(pos[i].y - pos[j].y);
        if (ox <= 0 || oy <= 0) continue;
        moved = true;
        if (ox < oy) {
          const s = (pos[i].x <= pos[j].x ? -1 : 1) * (ox / 2 + 1);
          pos[i].x += s; pos[j].x -= s;
        } else {
          const s = (pos[i].y <= pos[j].y ? -1 : 1) * (oy / 2 + 1);
          pos[i].y += s; pos[j].y -= s;
        }
      }
    }
    if (!moved) return;
  }
}

const centroid = (pos: { x: number; y: number }[]) => ({
  x: pos.reduce((s, p) => s + p.x, 0) / pos.length,
  y: pos.reduce((s, p) => s + p.y, 0) / pos.length,
});
const round = (v: number) => Math.round(v);
