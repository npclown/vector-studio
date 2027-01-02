import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Frame, NodeV8, PathVerb } from '@vector-studio/model';
import type { BooleanOp, BPoint, BSegment } from '../../packages/editor-core/src/boolean/index.js';
import type { BooleanView, SourceLookup } from '../../packages/editor-core/src/boolean-result.js';
import { ExtensionRegistry } from '../../packages/editor-core/src/extensions.js';
import { starExtension } from '../../packages/editor-core/src/index.js';
import { lineRegions } from './v175-line-region.js';
import { closedSegments, distanceTo, inside, rowCrossings, rowWindings } from './boolean-oracle.js';

// V-129 (docs/plans/viz-v129-editable-booleans-contract.md, section 11): source sets as plain node
// data, and oracle (1), which tells from the sources alone where their combination is.

export type SourceNode = NodeV8 | BooleanView;
/** The nodes under a boolean, by ID, and the ID of the boolean. */
export type SourceSet = Readonly<{ root: string; nodes: Readonly<Record<string, SourceNode>> }>;

export const FIXTURES = JSON.parse(
  readFileSync(path.resolve(import.meta.dirname, '../fixtures/v129/sources.json'), 'utf8'),
) as Readonly<Record<string, SourceSet>>;

/** The custom geometry of an editor with the star extension. */
export const STARS = new ExtensionRegistry([starExtension]);

export const lookupIn =
  (set: SourceSet): SourceLookup =>
  (id) =>
    set.nodes[id];

export function rootOf(set: SourceSet): BooleanView {
  return set.nodes[set.root] as BooleanView;
}

/** `set` with the fields of `patch` written over node `id`. */
export function patched(set: SourceSet, id: string, patch: object): SourceSet {
  return {
    ...set,
    nodes: { ...set.nodes, [id]: { ...set.nodes[id]!, ...patch } },
  };
}

/** A boolean of `sources`, bottom first, whose nodes get the IDs `s0`, `s1`, … */
export function setOf(op: BooleanOp, sources: readonly Omit<SourceNode, 'id'>[]): SourceSet {
  const nodes: Record<string, SourceNode> = {};
  sources.forEach((node, i) => {
    nodes[`s${i}`] = { ...node, id: `s${i}` } as unknown as SourceNode;
  });
  const children = Object.keys(nodes);
  return { root: 'root', nodes: { ...nodes, root: booleanNode(op, children) } };
}

export const frame = (x: number, y: number, width: number, height: number): Frame => ({
  x,
  y,
  width,
  height,
});

export function booleanNode(
  op: BooleanOp,
  children: readonly string[],
  box: Frame = frame(0, 0, 100, 100),
  rotation = 0,
): BooleanView {
  return { type: 'boolean', op, children, visible: true, frame: box, rotation };
}

export const leaf = (type: string, box: Frame, rotation: number, more: object = {}): SourceNode =>
  ({ type, frame: box, rotation, visible: true, ...more }) as unknown as SourceNode;

// ---------- oracle (1) ----------

const HANDLE = 0.5522847498307936;

/** The closed outline of a source in its own space, from its fields and not by the editor's code. */
function ownOutline(node: NodeV8): { segs: BSegment[]; rule: 'nonzero' | 'evenodd' } | null {
  const { width: w, height: h } = node.frame;
  const p = (x: number, y: number): BPoint => ({ x, y });
  if (node.type === 'rectangle') {
    const [tl, tr, br, bl] = node.cornerRadii;
    const f = Math.min(
      1,
      ...[
        [w, tl + tr],
        [w, bl + br],
        [h, tl + bl],
        [h, tr + br],
      ].map(([size, sum]) => (sum! > 0 ? size! / sum! : 1)),
    );
    // Each corner as the point where its arc starts, the corner itself, and where the arc ends.
    const corners = [
      [p(0, tl * f), p(0, 0), p(tl * f, 0)],
      [p(w - tr * f, 0), p(w, 0), p(w, tr * f)],
      [p(w, h - br * f), p(w, h), p(w - br * f, h)],
      [p(bl * f, h), p(0, h), p(0, h - bl * f)],
    ] as const;
    const toward = (a: BPoint, b: BPoint) =>
      p(a.x + (b.x - a.x) * HANDLE, a.y + (b.y - a.y) * HANDLE);
    const segs = corners.flatMap(([from, corner, to], i): BSegment[] => [
      { kind: 'cubic', p0: from, c1: toward(from, corner), c2: toward(to, corner), p1: to },
      { kind: 'line', p0: to, p1: corners[(i + 1) % 4]![0] },
    ]);
    return { segs, rule: 'nonzero' };
  }
  if (node.type === 'ellipse') {
    const at = (x: number, y: number) => p((w / 2) * (1 + x), (h / 2) * (1 + y));
    const segs = [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ].map(([x, y]): BSegment => {
      // From (x, y) a quarter turn on to (−y, x), with handles along the tangents.
      const [a, b] = [x!, y!];
      return {
        kind: 'cubic',
        p0: at(a, b),
        c1: at(a - b * HANDLE, b + a * HANDLE),
        c2: at(-b + a * HANDLE, a + b * HANDLE),
        p1: at(-b, a),
      };
    });
    return { segs, rule: 'nonzero' };
  }
  const data =
    node.type === 'path'
      ? {
          ...node.path,
          points: node.path.points.map((value, i) => value * (i % 2 === 0 ? w : h)),
        }
      : node.type === 'custom'
        ? STARS.geometry(node)
        : null;
  if (data === null) return null;
  const contours: BSegment[][] = [];
  const read = [...data.points];
  const next = () => p(read.shift()!, read.shift()!);
  let at = p(0, 0);
  for (const verb of data.verbs) {
    if (verb === 'move') {
      at = next();
      contours.push([]);
    } else if (verb === 'line') {
      const p1 = next();
      contours.at(-1)!.push({ kind: 'line', p0: at, p1 });
      at = p1;
    } else if (verb === 'cubic') {
      const [c1, c2, p1] = [next(), next(), next()];
      contours.at(-1)!.push({ kind: 'cubic', p0: at, c1, c2, p1 });
      at = p1;
    }
  }
  return {
    segs: closedSegments({ contours, fillRule: data.fillRule }),
    rule: data.fillRule,
  };
}

/** What a point of a source's own space is in the space of its parent. */
function placed(node: SourceNode): (q: BPoint) => BPoint {
  const { x, y, width, height } = node.frame;
  const [cos, sin] = [Math.cos(node.rotation), Math.sin(node.rotation)];
  return (q) => {
    const [dx, dy] = [q.x - width / 2, q.y - height / 2];
    return {
      x: x + width / 2 + dx * cos - dy * sin,
      y: y + height / 2 + dx * sin + dy * cos,
    };
  };
}

function mapped(s: BSegment, f: (q: BPoint) => BPoint): BSegment {
  return s.kind === 'line'
    ? { kind: 'line', p0: f(s.p0), p1: f(s.p1) }
    : { kind: 'cubic', p0: f(s.p0), c1: f(s.c1), c2: f(s.c2), p1: f(s.p1) };
}

export type Region = Readonly<{ segs: BSegment[]; rule: 'nonzero' | 'evenodd' }> | Combined;
export type Combined = Readonly<{ op: BooleanOp; inputs: readonly Region[] }>;

/** A group gives the union of its visible children (V175-G3). */
type Holder = BooleanView | (Omit<BooleanView, 'type' | 'op'> & Readonly<{ type: 'group' }>);

/** The regions that R1 combines, every curve in the space of the outermost boolean. */
function regionsOf(set: SourceSet, node: Holder, f: (q: BPoint) => BPoint): Combined {
  const inputs = node.children.flatMap((id): Region[] => {
    const source = set.nodes[id]!;
    if (!source.visible) return [];
    const own = placed(source);
    const inner = (q: BPoint) => f(own(q));
    if (source.type === 'boolean' || source.type === 'group') {
      return [regionsOf(set, source as Holder, inner)];
    }
    if (source.type === 'line') {
      const pieces = lineRegions(source).map((segs) => segs.map((s) => mapped(s, inner)));
      return [{ op: 'union', inputs: pieces.map((segs) => ({ segs, rule: 'nonzero' })) }];
    }
    const outline = ownOutline(source);
    return outline === null
      ? []
      : [{ segs: outline.segs.map((s) => mapped(s, inner)), rule: outline.rule }];
  });
  return { op: node.type === 'group' ? 'union' : node.op, inputs };
}

const curvesOf = (region: Region): BSegment[] =>
  'segs' in region ? region.segs : region.inputs.flatMap(curvesOf);

/** Which of the points `xs` on the row at `y` are in `region`. */
function rowIn(region: Region, xs: readonly number[], y: number): boolean[] {
  if ('segs' in region) {
    return rowWindings(rowCrossings(region.segs, y), xs).map((w) => inside(w, region.rule));
  }
  // How many inputs hold each point, and what E41 section 2.2 makes of it. Without an input there
  // is no region, also under `intersect`.
  const members = region.inputs.map((input) => rowIn(input, xs, y));
  const [base] = members;
  const row: boolean[] = [];
  for (let i = 0; i < xs.length; i += 1) {
    let holding = 0;
    for (const member of members) if (member[i]!) holding += 1;
    row.push(
      base !== undefined &&
        (region.op === 'union'
          ? holding > 0
          : region.op === 'intersect'
            ? holding === members.length
            : region.op === 'subtract'
              ? base[i]! && holding === 1
              : holding % 2 === 1),
    );
  }
  return row;
}

/**
 * Oracle (1): how many points of a `grid` × `grid` raster over the sources `contours` puts on the
 * wrong side, under either fill rule. A point within the engine's snapping distance of a source's
 * curve, or `within` page units of one, decides nothing. It stops counting at ten.
 */
export function wrongPoints(
  set: SourceSet,
  contours: readonly (readonly BSegment[])[],
  grid = 256,
  within = 0,
): number {
  const region = regionsOf(set, rootOf(set), (q) => q);
  const curves = curvesOf(region);
  const result = contours.flat();
  const all = [...curves, ...result].flatMap((s) =>
    s.kind === 'line' ? [s.p0, s.p1] : [s.p0, s.c1, s.c2, s.p1],
  );
  if (all.length === 0) return 0;
  const [minX, maxX, minY, maxY] = all.reduce(
    ([a, b, c, d], q) => [Math.min(a, q.x), Math.max(b, q.x), Math.min(c, q.y), Math.max(d, q.y)],
    [Infinity, -Infinity, Infinity, -Infinity],
  );
  const near = Math.max(within, 8e-7 * Math.hypot(maxX - minX, maxY - minY));
  const xs = Array.from(
    { length: grid },
    (_, i) => minX + ((i + 0.5 + 0.0137 * Math.sin(i)) / grid) * (maxX - minX),
  );
  let wrong = 0;
  for (let j = 0; j < grid && wrong < 10; j += 1) {
    const y = minY + ((j + 0.5 + 0.0071 * Math.cos(j)) / grid) * (maxY - minY);
    // Nothing changes between two crossings of the row, so the first point after each one answers
    // for the points up to the next.
    const cuts = rowCrossings([...curves, ...result], y).map((c) => c.x);
    const starts = [0];
    for (let i = 1; i < grid; i += 1) {
      while (cuts.length > 0 && cuts.at(-1)! <= xs[i - 1]!) cuts.pop();
      if (cuts.length > 0 && cuts.at(-1)! <= xs[i]!) starts.push(i);
    }
    const heads = starts.map((i) => xs[i]!);
    const want = rowIn(region, heads, y);
    const windings = rowWindings(rowCrossings(result, y), heads);
    windings.forEach((w, k) => {
      if (inside(w, 'nonzero') === want[k] && inside(w, 'evenodd') === want[k]) return;
      for (let i = starts[k]!; i < (starts[k + 1] ?? grid) && wrong < 10; i += 1) {
        if (curves.every((s) => distanceTo(s, { x: xs[i]!, y }) > near)) wrong += 1;
      }
    });
  }
  return wrong;
}

// ---------- random source sets ----------

const OPS: readonly BooleanOp[] = ['union', 'subtract', 'intersect', 'exclude'];

/**
 * A random boolean of two to four sources: every type of source, hidden ones, nested booleans; with
 * `lines`, also lines, and groups and booleans three deep (V175-A02).
 */
export function randomSet(rand: () => number, lines = false): SourceSet {
  const nodes: Record<string, SourceNode> = {};
  let count = 0;
  const op = () => OPS[Math.floor(rand() * 4)]!;
  const add = (depth: number): string => {
    const id = `n${(count += 1)}`;
    const box = frame(rand() * 60, rand() * 60, 10 + rand() * 60, 10 + rand() * 60);
    const rotation = rand() < 0.4 ? rand() * 2 * Math.PI : 0;
    const extra = lines ? Math.floor(rand() * (depth < 3 ? 4 : 2)) : 0;
    const kind = Math.floor(rand() * (depth < 2 ? 6 : 5));
    let node: SourceNode;
    if (extra === 1) {
      node = randomLine(rand, box, rotation);
    } else if (extra > 1) {
      const children = Array.from({ length: 1 + Math.floor(rand() * 3) }, () => add(depth + 1));
      node = leaf('group', box, rotation, { children });
    } else if (kind === 0) {
      const radius = () => (rand() < 0.5 ? 0 : rand() * 40);
      node = leaf('rectangle', box, rotation, {
        cornerRadii: [radius(), radius(), radius(), radius()],
      });
    } else if (kind === 1) {
      node = leaf('ellipse', box, rotation);
    } else if (kind === 2) {
      node = leaf('path', box, rotation, { path: randomPath(rand) });
    } else if (kind === 3) {
      node = leaf('custom', box, rotation, {
        customType: 'ext.star',
        data: { points: 3 + Math.floor(rand() * 5), innerRatio: 0.3 + rand() * 0.5 },
      });
    } else if (kind === 4) {
      // On a coarse grid, so that edges and corners meet.
      const at = () => 10 * Math.floor(rand() * 7);
      node = leaf('rectangle', frame(at(), at(), 10 + at(), 10 + at()), 0, {
        cornerRadii: [0, 0, 0, 0],
      });
    } else {
      const children = Array.from({ length: 1 + Math.floor(rand() * 3) }, () => add(depth + 1));
      node = booleanNode(op(), children, box, rotation);
    }
    nodes[id] = rand() < 0.12 ? { ...node, visible: false } : node;
    return id;
  };
  const children = Array.from({ length: 2 + Math.floor(rand() * 3) }, () => add(0));
  nodes.root = booleanNode(op(), children);
  return { root: 'root', nodes };
}

const ARROWS = ['none', 'line', 'triangle', 'reversedTriangle', 'circle', 'diamond'] as const;

/** A line with up to two strokes, of any cap, join, dash and heads, some of them of width 0. */
function randomLine(rand: () => number, box: Frame, rotation: number): SourceNode {
  const pick = <T>(from: readonly T[]): T => from[Math.floor(rand() * from.length)]!;
  const stroke = () => ({
    color: { r: 0, g: 0, b: 0, a: rand() },
    width: rand() < 0.1 ? 0 : 0.5 + rand() * 7,
    cap: pick(['butt', 'round', 'square']),
    join: pick(['miter', 'round', 'bevel']),
    miterLimit: 1 + rand() * 9,
    dash:
      rand() < 0.5
        ? null
        : {
            pattern: Array.from({ length: 1 + Math.floor(rand() * 4) }, () => 2 + rand() * 20),
            phase: rand() * 40,
          },
  });
  const count = Math.floor(rand() * 2.9);
  return leaf('line', box, rotation, {
    points: pick([
      [0, 0, 1, 1],
      [1, 0, 0, 1],
      [0, 0.5, 1, 0.5],
    ]),
    startArrow: rand() < 0.5 ? 'none' : pick(ARROWS),
    endArrow: rand() < 0.5 ? 'none' : pick(ARROWS),
    stroke: count === 0 ? null : stroke(),
    ...(count === 2 ? { moreStrokes: [stroke()] } : {}),
  });
}

function randomPath(rand: () => number) {
  const verbs: PathVerb[] = ['move'];
  const points = [rand(), rand()];
  const curved = rand() < 0.5;
  for (let i = 2 + Math.floor(rand() * 4); i > 0; i -= 1) {
    verbs.push(curved ? 'cubic' : 'line');
    points.push(...Array.from({ length: curved ? 6 : 2 }, rand));
  }
  // An open path is closed by a line (E41 section 2.1).
  if (rand() < 0.5) verbs.push('close');
  return { verbs, points, fillRule: rand() < 0.5 ? 'evenodd' : 'nonzero' };
}
