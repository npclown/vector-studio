import type { DocumentV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import { rotate } from '../../packages/editor-core/src/geometry.js';
import type { DocumentCommand } from '../../packages/editor-core/src/index.js';
import {
  handlesOf,
  isMirrored,
  localOf,
  readAnchorModel,
} from '../../packages/editor-core/src/paths.js';
import { documentTree, spaceOf } from '../../packages/editor-core/src/tree.js';
import type { PagePoint } from '../../packages/editor-core/src/types.js';
import { documentOf, editorOn, ok, oneStep } from '../support/v122-nested.js';
import { after, box, documentWith, edit, failure } from '../support/v129-documents.js';
import { arc, polygon, shaped } from '../support/v131-shapes.js';
import { drawn, expectNear, expectPath, pagePoints, pathOf } from '../support/v177-paths.js';

// V-177 U1 (docs/plans/viz-v177-path-bend-cut-join-contract.md, section 3): `bendPathSegment`
// (A01), `cutPathAnchors` (A02) and `joinPathEnds` (A03). Unit coordinates are of a frame of 100 by
// 100 unless a test says otherwise.

const at = (subpath: number, anchor: number) => ({ subpath, anchor });
const bend = (id: string, segment: number, t: number, dx: number, dy: number, subpath = 0) =>
  ({ type: 'bendPathSegment', id, subpath, segment, t, dx, dy }) as const;
const cut = (id: string, ...anchors: [number, number][]) =>
  ({ type: 'cutPathAnchors', id, anchors: anchors.map(([s, a]) => at(s, a)) }) as const;
const join = (id: string, a: [number, number], b: [number, number]) =>
  ({ type: 'joinPathEnds', id, a: at(...a), b: at(...b) }) as const;
const page = (...args: Parameters<typeof drawn>) => documentWith({ p: drawn(...args) });
/** The command changes nothing: no step, no IDs. */
function noOp(document: DocumentV8, command: DocumentCommand) {
  const editor = editorOn(document);
  const before = documentOf(editor);
  expect(editor.execute(command)).toEqual({ ok: true, ids: [] });
  expect(documentOf(editor)).toBe(before);
  expect(editor.getSnapshot().history.undoDepth).toBe(0);
}
const code = (document: DocumentV8, command: unknown) =>
  failure(edit(document, command as DocumentCommand));

const TIMES = [0.1, 1 / 6, 0.5, 5 / 6, 0.9];
/** The factors of V177-C1 for the two controls. */
function factors(t: number): [number, number] {
  const w = Math.min(1, Math.max(0, (6 * t - 1) / 4));
  return [(1 - w) / (3 * t * (1 - t) * (1 - t)), w / (3 * t * t * (1 - t))];
}
const lerp = (a: number, b: number, t: number) => a + t * (b - a);
function cubicAt([p0, p1, p2, p3]: readonly PagePoint[], t: number): PagePoint {
  const of = (axis: 'x' | 'y') => {
    const [a, b, c] = [p0, p1, p2].map((p, i) => lerp(p![axis], [p1, p2, p3][i]![axis], t));
    return lerp(lerp(a!, b!, t), lerp(b!, c!, t), t);
  };
  return { x: of('x'), y: of('y') };
}

describe('V177-A01 bendPathSegment', () => {
  // Segment 1 is a line, segment 2 a cubic; the bends below stay inside the box.
  const TEXT = 'M 0 0 L 0.3 0.5 L 0.6 0.5 C 0.7 0.3 0.8 0.3 0.8 0.6 L 1 1';
  const more = { ...box(10, 20, 200, 100) };
  const document = after(
    documentWith({
      p: drawn(TEXT, more),
      g: {
        ...{ type: 'group', ...box(300, 50, 200, 100), rotation: 0.5 },
        children: { q: drawn(TEXT, { ...more, rotation: 0.3 }) },
      },
    }),
    // The group takes the bounds of its child before the test starts.
    { type: 'nudgeNodes', ids: ['q'], dx: 1, dy: 0 },
  );
  const [dx, dy] = [3, -5];

  it.each(['p', 'q'])('writes the values of the formula and moves the point at t (%s)', (id) => {
    const before = pathOf(document, id);
    const turn = spaceOf(documentTree(document), before.parent).rotation + before.rotation;
    const d = rotate(-turn, dx, dy);
    const size = [200, 100];
    const delta = [d.x, d.y];
    for (const t of TIMES) {
      const factor = factors(t);
      // A control is copied where its factor is 0.
      const moved = (stored: number, value: number, control: number, axis: number) =>
        factor[control] === 0 ? stored : (value + factor[control]! * delta[axis]!) / size[axis]!;
      // The cubic: points 3 and 4 are its controls.
      const cubic = after(document, bend(id, 2, t, dx, dy));
      const points = [...before.path.points];
      for (const control of [0, 1]) {
        for (const axis of [0, 1]) {
          const i = 2 * (3 + control) + axis;
          points[i] = moved(points[i]!, points[i]! * size[axis]!, control, axis);
        }
      }
      expect(pathOf(cubic, id).path, `cubic ${t}`).toEqual({ ...before.path, points });
      expect(pathOf(cubic, id).frame).toEqual(before.frame);
      const held = (from: DocumentV8, first: number, count: number) =>
        pagePoints(from, id).slice(first, first + count);
      const shifted = (p: PagePoint) => ({ x: p.x + dx, y: p.y + dy });
      expectNear([cubicAt(held(cubic, 2, 4), t)], [shifted(cubicAt(held(document, 2, 4), t))]);
      // The line: points 1 and 2 are its ends, and its thirds become the controls.
      const line = after(document, bend(id, 1, t, dx, dy));
      const thirds = [1 / 3, 2 / 3].flatMap((third, control) =>
        [0, 1].map((axis) => {
          const value = lerp(
            before.path.points[2 + axis]! * size[axis]!,
            before.path.points[4 + axis]! * size[axis]!,
            third,
          );
          return moved(value / size[axis]!, value, control, axis);
        }),
      );
      expect(pathOf(line, id).path, `line ${t}`).toEqual({
        ...before.path,
        verbs: ['move', 'line', 'cubic', 'cubic', 'line'],
        points: [...before.path.points.slice(0, 4), ...thirds, ...before.path.points.slice(4)],
      });
      const [p0, p3] = held(document, 1, 2);
      const on = { x: lerp(p0!.x, p3!.x, t), y: lerp(p0!.y, p3!.y, t) };
      expectNear([cubicAt(held(line, 1, 4), t)], [shifted(on)]);
    }
  });

  it('keeps the ends at their page places where the box changes', () => {
    const line = documentWith({
      p: drawn('M 0 0 L 0.5 0 L 1 0', box(10, 20, 100, 0)),
      q: drawn('M 0 0 L 0.5 0 L 1 0', { ...box(10, 20, 100, 0), rotation: 0.7 }),
    });
    for (const id of ['p', 'q']) {
      const bent = after(line, bend(id, 0, 0.5, 0, -10));
      expect(pathOf(bent, id).frame.height).toBeGreaterThan(7);
      const points = pagePoints(bent, id);
      expectNear([points[0]!, points[3]!, points[4]!], pagePoints(line, id));
    }
    const { frame } = pathOf(after(line, bend('p', 0, 0.5, 0, -10)), 'p');
    const height = factors(0.5)[0] * 10;
    expect(frame).toEqual({ x: 10, y: 20 - height, width: 100, height });
  });

  it('writes a bent implicit closing segment, and bends a one-anchor loop', () => {
    const triangle = after(page('M 0 0 L 1 0 L 1 1 Z'), bend('p', 2, 0.5, 3, -3));
    expect(pathOf(triangle, 'p').path.verbs).toEqual(['move', 'line', 'line', 'cubic', 'close']);
    expect(pathOf(triangle, 'p').path.points.slice(-2)).toEqual([0, 0]);
    const loop = page('M 0 1 C 0 0 1 0 0 1 Z');
    const bent = after(loop, bend('p', 0, 0.5, 0, 6));
    const [anchor, c1, c2, end] = pagePoints(bent, 'p');
    const f = factors(0.5)[0] * 6;
    expectNear(
      [anchor!, c1!, c2!, end!],
      [
        { x: 0, y: 100 },
        { x: 0, y: f },
        { x: 100, y: f },
        { x: 0, y: 100 },
      ],
    );
  });

  it('does nothing for a zero vector, and is one step otherwise', () => {
    for (const segment of [1, 2]) noOp(document, bend('p', segment, 0.5, 0, -0));
    const editor = editorOn(document);
    expect(oneStep(editor, bend('q', 1, 0.4, 2, 2))).toEqual(['q']);
  });

  it('copies the axis of a zero component', () => {
    const bent = after(document, bend('p', 2, 0.5, 4, 0));
    const ys = (from: DocumentV8) => pathOf(from, 'p').path.points.filter((_, i) => i % 2 === 1);
    expect(ys(bent)).toEqual(ys(document));
  });

  it('leaves the next segment alone, so a mirrored end becomes independent', () => {
    const smooth = page('M 0 0.5 C 0 0 0.3 0.5 0.5 0.5 C 0.7 0.5 1 0 1 1');
    const mirrored = (from: DocumentV8) => {
      const { path, frame } = pathOf(from, 'p');
      const [subpath] = readAnchorModel(path);
      const local = (point: Parameters<typeof localOf>[0]) =>
        localOf(point, frame.width, frame.height);
      const handles = handlesOf(subpath!, 1);
      return isMirrored(local(subpath!.anchors[1]!), local(handles.in!), local(handles.out!));
    };
    expect(mirrored(smooth)).toBe(true);
    const bent = after(smooth, bend('p', 0, 0.9, 0, 5));
    expect(mirrored(bent)).toBe(false);
    expect(pathOf(bent, 'p').path.points.slice(6)).toEqual(
      pathOf(smooth, 'p').path.points.slice(6),
    );
  });

  it('ends a shape recipe', () => {
    const document = documentWith({ p: shaped(polygon(5), box(0, 0, 60, 60)) });
    expect(pathOf(after(document, bend('p', 0, 0.5, 1, 1)), 'p').shape).toBeUndefined();
  });

  it('refuses in the order of M3', () => {
    const other = documentWith(
      { p: drawn('M 0 0 L 1 0 L 1 1'), r: box(0, 0, 9, 9) },
      { far: drawn('M 0 0 L 1 1') },
    );
    const base = bend('p', 0, 0.5, 1, 1);
    const invalid = (path: string) => ['editor.invalid-command', path];
    expect(code(other, { ...base, id: 3, subpath: 'x' })).toEqual(invalid('/id'));
    expect(code(other, { ...base, subpath: NaN, segment: 'x' })).toEqual(invalid('/subpath'));
    expect(code(other, { ...base, segment: null, t: 0 })).toEqual(invalid('/segment'));
    for (const t of [0, 1, NaN, -0.5, '0.5']) {
      expect(code(other, { ...base, id: 'nope', t, dx: NaN })).toEqual(invalid('/t'));
    }
    expect(code(other, { ...base, id: 'nope', dx: Infinity, dy: 'x' })).toEqual(invalid('/dx'));
    expect(code(other, { ...base, id: 'nope', dy: NaN })).toEqual(invalid('/dy'));
    expect(code(other, { ...base, id: 'nope', subpath: 9 })).toEqual([
      'editor.unknown-node',
      undefined,
    ]);
    expect(code(other, { ...base, id: 'far' })).toEqual(['editor.unknown-node', undefined]);
    expect(code(other, { ...base, id: 'r', subpath: 9 })).toEqual(['editor.not-a-path', undefined]);
    // A bad ref fails also with a zero vector.
    const still = { ...base, dx: 0, dy: 0 };
    expect(code(other, { ...still, subpath: 1, segment: 9 })).toEqual([
      'editor.invalid-path-ref',
      '/subpath',
    ]);
    for (const segment of [2, -1, 0.5]) {
      expect(code(other, { ...still, segment })).toEqual(['editor.invalid-path-ref', '/segment']);
    }
    // A parameter so near 0 that the control leaves the number range: refused, never stored.
    expect(edit(other, { ...base, t: 1e-320 }).ok).toBe(false);
    expect(after(other, { ...base, t: 1e-170, dx: 1e-165 })).not.toBe(other);
  });
});

describe('V177-A02 cutPathAnchors', () => {
  const IMPLICIT = 'M 0 0 L 1 0 C 1 0.2 0.8 1 0.5 1 L 0 0.7 Z';

  it('opens a closed subpath at the anchor, in both closing forms', () => {
    const implicit = page(IMPLICIT);
    expectPath(
      after(implicit, cut('p', [0, 0])),
      'p',
      'M 0 0 L 1 0 C 1 0.2 0.8 1 0.5 1 L 0 0.7 L 0 0',
    );
    // The `in` handle arrives at the copy, and the anchor keeps its `out` side.
    expectPath(
      after(implicit, cut('p', [0, 2])),
      'p',
      'M 0.5 1 L 0 0.7 L 0 0 L 1 0 C 1 0.2 0.8 1 0.5 1',
    );
    const explicit = page('M 0 0 L 1 0 C 1 0.2 0.8 1 0.5 1 C 0.2 1 0 0.3 0 0 Z');
    expectPath(
      after(explicit, cut('p', [0, 0])),
      'p',
      'M 0 0 L 1 0 C 1 0.2 0.8 1 0.5 1 C 0.2 1 0 0.3 0 0',
    );
    expectPath(
      after(explicit, cut('p', [0, 1])),
      'p',
      'M 1 0 C 1 0.2 0.8 1 0.5 1 C 0.2 1 0 0.3 0 0 L 1 0',
    );
  });

  it('cuts a closed subpath at two and three anchors', () => {
    const document = page(IMPLICIT);
    // In any order of the list.
    expectPath(
      after(document, cut('p', [0, 3], [0, 1])),
      'p',
      'M 1 0 C 1 0.2 0.8 1 0.5 1 L 0 0.7 M 0 0.7 L 0 0 L 1 0',
    );
    expectPath(
      after(document, cut('p', [0, 0], [0, 2], [0, 1])),
      'p',
      'M 0 0 L 1 0 M 1 0 C 1 0.2 0.8 1 0.5 1 M 0.5 1 L 0 0.7 L 0 0',
    );
  });

  it('splits an open subpath at inner anchors and leaves its ends', () => {
    const document = page('M 0 0 C 0 0.1 0.2 0.3 0.4 0.3 C 0.6 0.3 1 0.5 1 1 L 0.5 0.9');
    expectPath(
      after(document, cut('p', [0, 1])),
      'p',
      'M 0 0 C 0 0.1 0.2 0.3 0.4 0.3 M 0.4 0.3 C 0.6 0.3 1 0.5 1 1 L 0.5 0.9',
    );
    noOp(document, cut('p', [0, 0], [0, 3]));
    expectPath(
      after(document, cut('p', [0, 3], [0, 2], [0, 0], [0, 1])),
      'p',
      'M 0 0 C 0 0.1 0.2 0.3 0.4 0.3 M 0.4 0.3 C 0.6 0.3 1 0.5 1 1 M 1 1 L 0.5 0.9',
    );
  });

  it('opens a one-anchor loop and leaves `move, close` and a lone anchor', () => {
    expectPath(after(page('M 0 1 C 0 0 1 0 0 1 Z'), cut('p', [0, 0])), 'p', 'M 0 1 C 0 0 1 0 0 1');
    noOp(page('M 0 0 Z M 1 1'), cut('p', [0, 0], [1, 0]));
  });

  it('cuts two subpaths at once, and later ones move up', () => {
    const document = page('M 0 0 L 0.5 0 L 1 0 M 0 0.5 L 1 0.5 L 1 1 Z M 0.2 0.2 L 0.3 0.3');
    const result = after(document, cut('p', [1, 1], [0, 1]));
    expectPath(
      result,
      'p',
      'M 0 0 L 0.5 0 M 0.5 0 L 1 0 M 1 0.5 L 1 1 L 0 0.5 L 1 0.5 M 0.2 0.2 L 0.3 0.3',
    );
    expect(readAnchorModel(pathOf(result, 'p').path)).toHaveLength(4);
  });

  it('keeps the frame and every value bit for bit, in one step', () => {
    const document = page('M 0.014 0 L 0.007 0.5 L 1 1 L 0 0.026', {
      ...box(0.1, 0.2, 30.7, 11.3),
      rotation: 0.3,
    });
    const result = after(document, cut('p', [0, 2]));
    expect(pathOf(result, 'p').frame).toEqual(pathOf(document, 'p').frame);
    expectPath(result, 'p', 'M 0.014 0 L 0.007 0.5 L 1 1 M 1 1 L 0 0.026');
    expect(oneStep(editorOn(document), cut('p', [0, 2]))).toEqual(['p']);
  });

  it('refits an arc, whose points do not fill its frame, and ends its recipe', () => {
    const document = documentWith({ p: shaped(arc(0, 90), box(10, 20, 80, 60)) });
    const before = pagePoints(document, 'p');
    // The page points that each segment adds; the closing one ends at anchor 0.
    const segments: PagePoint[][] = [];
    let next = 1;
    for (const { kind } of readAnchorModel(pathOf(document, 'p').path)[0]!.segments) {
      const size = kind === 'cubic' ? 3 : 1;
      segments.push(next < before.length ? before.slice(next, next + size) : [before[0]!]);
      next += size;
    }
    for (let anchor = 0; anchor < segments.length; anchor += 1) {
      const result = after(document, cut('p', [0, anchor]));
      const points = pagePoints(result, 'p');
      const { frame, shape } = pathOf(result, 'p');
      expect(shape).toBeUndefined();
      const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
      expectNear(
        [
          { x: frame.x, y: frame.y },
          { x: frame.x + frame.width, y: frame.y + frame.height },
        ],
        [
          { x: Math.min(...xs), y: Math.min(...ys) },
          { x: Math.max(...xs), y: Math.max(...ys) },
        ],
      );
      expect(frame.width).toBeLessThan(80);
      // The segments from the anchor on, then those before it.
      const order = [...segments.slice(anchor), ...segments.slice(0, anchor)];
      expectNear(points, [segments.at(anchor - 1)!.at(-1)!, ...order.flat()]);
    }
  });

  it('refuses as removePathAnchors does', () => {
    const document = documentWith({ p: drawn('M 0 0 L 1 0 L 1 1'), r: box(0, 0, 9, 9) });
    for (const [command, wanted] of [
      [{ id: 1, anchors: [] }, ['editor.invalid-command', '/id']],
      [{ id: 'nope', anchors: [] }, ['editor.invalid-command', '/anchors']],
      [{ id: 'p', anchors: [at(0, 0), at(0, -0)] }, ['editor.invalid-command', '/anchors']],
      [{ id: 'p', anchors: [{ subpath: 0 }] }, ['editor.invalid-command', '/anchors/0/anchor']],
      [{ id: 'nope', anchors: [at(9, 9)] }, ['editor.unknown-node', undefined]],
      [{ id: 'r', anchors: [at(9, 9)] }, ['editor.not-a-path', undefined]],
      [{ id: 'p', anchors: [at(0, 1), at(0, 3)] }, ['editor.invalid-path-ref', '/anchors/1']],
    ] as const) {
      expect(code(document, { type: 'cutPathAnchors', ...command })).toEqual(wanted);
    }
  });
});

describe('V177-A03 joinPathEnds', () => {
  // Subpath 0 holds the box; 1 and 2 are the pieces, and 3 comes after them.
  const S = 'M 0.1 0.1 C 0.2 0.1 0.3 0.2 0.4 0.2';
  const T = 'M 0.5 0.6 C 0.6 0.6 0.7 0.7 0.8 0.9';
  const T_BACK = '0.8 0.9 C 0.7 0.7 0.6 0.6 0.5 0.6';
  const document = page(`M 0 0 L 1 1 ${S} ${T} M 0.9 0.1`);
  const rest = (joined: string) => `M 0 0 L 1 1 ${joined} M 0.9 0.1`;

  it('joins in the four directions; the lower subpath keeps its own', () => {
    for (const [a, b, wanted] of [
      [1, 0, `${S} L ${T.slice(2)}`],
      [0, 1, `${T} L ${S.slice(2)}`],
      [1, 1, `${S} L ${T_BACK}`],
      [0, 0, `M ${T_BACK} L ${S.slice(2)}`],
    ] as const) {
      expectPath(after(document, join('p', [1, a], [2, b])), 'p', rest(wanted));
      // The order of the refs does not matter.
      expectPath(after(document, join('p', [2, b], [1, a])), 'p', rest(wanted));
    }
    expect(oneStep(editorOn(document), join('p', [1, 1], [2, 1]))).toEqual(['p']);
  });

  it('merges ends at one place: the point of the first, the handles of both', () => {
    // 0.5 of 100 is 50, where the tolerance is 5e-5 units, 5e-7 of the box.
    const near = (off: number) =>
      page(
        `M 0 0 L 1 1 M 0.1 0.1 C 0.2 0.1 0.3 0.4 0.5 0.5 M ${0.5 + off} 0.5 C 0.6 0.5 0.7 0.7 0.8 0.9`,
      );
    expectPath(
      after(near(4.9e-7), join('p', [1, 1], [2, 0])),
      'p',
      'M 0 0 L 1 1 M 0.1 0.1 C 0.2 0.1 0.3 0.4 0.5 0.5 C 0.6 0.5 0.7 0.7 0.8 0.9',
    );
    expect(pathOf(after(near(5.1e-7), join('p', [1, 1], [2, 0])), 'p').path.verbs).toEqual([
      ...['move', 'line', 'move', 'cubic', 'line', 'cubic'],
    ]);
    // The tolerance holds for y too.
    for (const [off, verbs] of [
      [4.9e-7, 4],
      [5.1e-7, 5],
    ] as const) {
      const apart = page(`M 0 0 L 1 1 M 0.1 0.1 L 0.5 0.5 M 0.5 ${0.5 + off} L 0.8 0.9`);
      const joined = pathOf(after(apart, join('p', [1, 1], [2, 0])), 'p');
      expect(joined.path.verbs.slice(2)).toHaveLength(verbs - 1);
    }
    // Two last ends: the handles are those of the upper piece after its reversal.
    const last = page(
      'M 0 0 L 1 1 M 0.1 0.1 C 0.2 0.1 0.3 0.4 0.5 0.5 M 0.8 0.9 C 0.7 0.7 0.6 0.5 0.5 0.5',
    );
    expectPath(
      after(last, join('p', [1, 1], [2, 1])),
      'p',
      'M 0 0 L 1 1 M 0.1 0.1 C 0.2 0.1 0.3 0.4 0.5 0.5 C 0.6 0.5 0.7 0.7 0.8 0.9',
    );
    // Two first ends: the reversed upper piece comes first, and its point stays.
    const first = page('M 0 0 L 1 1 M 0.5 0.5 C 0.6 0.5 0.7 0.7 0.8 0.9 M 0.5000001 0.5 L 0.2 0.3');
    expectPath(
      after(first, join('p', [1, 0], [2, 0])),
      'p',
      'M 0 0 L 1 1 M 0.2 0.3 L 0.5000001 0.5 C 0.6 0.5 0.7 0.7 0.8 0.9',
    );
  });

  it('closes one subpath as closePathSubpath does, and merges ends at one place', () => {
    for (const text of ['M 0 0 L 1 0 L 1 1', 'M 0 0 L 1 0 C 1 1 0 1 0 0']) {
      const open = page(text);
      const last = readAnchorModel(pathOf(open, 'p').path)[0]!.anchors.length - 1;
      const closed = after(open, { type: 'closePathSubpath', id: 'p', subpath: 0 });
      expect(after(open, join('p', [0, 0], [0, last]))).toEqual(closed);
      expect(after(open, join('p', [0, last], [0, 0]))).toEqual(closed);
    }
    // Unequal stored values at one place: anchor 0 keeps its point.
    expectPath(
      after(page('M 0.5 0 L 1 0.5 L 0 1 C 0 0.6 0.3 0 0.5000001 0'), join('p', [0, 0], [0, 3])),
      'p',
      'M 0.5 0 L 1 0.5 L 0 1 C 0 0.6 0.3 0 0.5 0 Z',
    );
  });

  it('takes the first case that fits for one-anchor subpaths', () => {
    const one = 'M 0.2 0.3';
    const long = 'M 0.5 0.6 L 0.8 0.9';
    const held = (first: string, second: string) => page(`M 0 0 L 1 1 ${first} ${second}`);
    const joined = (text: string) => `M 0 0 L 1 1 ${text}`;
    // S then T, S's end being its last; then T then S, its first.
    expectPath(
      after(held(one, long), join('p', [1, 0], [2, 0])),
      'p',
      joined('M 0.2 0.3 L 0.5 0.6 L 0.8 0.9'),
    );
    expectPath(
      after(held(one, long), join('p', [1, 0], [2, 1])),
      'p',
      joined('M 0.5 0.6 L 0.8 0.9 L 0.2 0.3'),
    );
    expectPath(
      after(held(long, one), join('p', [1, 1], [2, 0])),
      'p',
      joined('M 0.5 0.6 L 0.8 0.9 L 0.2 0.3'),
    );
    expectPath(
      after(held(long, one), join('p', [1, 0], [2, 0])),
      'p',
      joined('M 0.2 0.3 L 0.5 0.6 L 0.8 0.9'),
    );
    expectPath(
      after(held(one, 'M 0.7 0.1'), join('p', [1, 0], [2, 0])),
      'p',
      joined('M 0.2 0.3 L 0.7 0.1'),
    );
  });

  it('refits where the dropped point alone held a side of the box', () => {
    // The merged-away end at 1 + 4e-7 of the other's place holds the right side.
    const right = 1 / (1 + 4e-7);
    const document = page(`M 0 0 L ${right} 0.5 M 1 0.5 L 0.5 1`);
    const before = pagePoints(document, 'p');
    const result = after(document, join('p', [0, 1], [1, 0]));
    expect(pathOf(result, 'p').path.verbs).toEqual(['move', 'line', 'line']);
    expect(pathOf(result, 'p').frame.width).toBeLessThan(100);
    expectNear(pagePoints(result, 'p'), [before[0]!, before[1]!, before[3]!]);
    // And in one subpath.
    const same = page(`M ${right} 0.5 L 0 0 L 0.5 1 L 1 0.5`);
    const closed = after(same, join('p', [0, 0], [0, 3]));
    expect(pathOf(closed, 'p').frame.width).toBeLessThan(100);
    const [first, second, third] = pagePoints(same, 'p');
    expectNear(pagePoints(closed, 'p'), [first!, second!, third!, first!]);
  });

  it('undoes a cut: byte for byte when open, the same outline when closed', () => {
    const open = page('M 0 0 C 0 0.1 0.2 0.3 0.4 0.3 C 0.6 0.3 1 0.5 1 1 L 0.5 0.9');
    expect(after(after(open, cut('p', [0, 1])), join('p', [0, 1], [1, 0]))).toEqual(open);
    const closed = page('M 0 0 L 1 0 C 1 0.2 0.8 1 0.5 1 Z');
    expectPath(
      after(after(closed, cut('p', [0, 1])), join('p', [0, 0], [0, 3])),
      'p',
      'M 1 0 C 1 0.2 0.8 1 0.5 1 L 0 0 L 1 0 Z',
    );
  });

  it('refuses equal refs, inner anchors and the anchors of closed subpaths', () => {
    const document = documentWith({
      p: drawn('M 0 0 L 1 0 L 1 1 M 0 0 L 0 1 L 1 1 Z'),
      r: box(0, 0, 9, 9),
    });
    for (const [command, wanted] of [
      [{ id: 1, a: null, b: null }, ['editor.invalid-command', '/id']],
      [{ id: 'nope', a: null, b: null }, ['editor.invalid-command', '/a']],
      [{ id: 'nope', a: at(0, 0), b: { subpath: 0 } }, ['editor.invalid-command', '/b/anchor']],
      [{ id: 'nope', a: at(0, 0), b: at(0, -0) }, ['editor.invalid-command', '/b']],
      [{ id: 'nope', a: at(9, 0), b: at(0, 0) }, ['editor.unknown-node', undefined]],
      [{ id: 'r', a: at(9, 0), b: at(0, 0) }, ['editor.not-a-path', undefined]],
      [{ id: 'p', a: at(9, 0), b: at(0, 9) }, ['editor.invalid-path-ref', '/a']],
      [{ id: 'p', a: at(0, 1), b: at(0, 9) }, ['editor.invalid-path-ref', '/a']],
      [{ id: 'p', a: at(0, 0), b: at(0, 1) }, ['editor.invalid-path-ref', '/b']],
      [{ id: 'p', a: at(0, 0), b: at(1, 0) }, ['editor.invalid-path-ref', '/b']],
    ] as const) {
      expect(code(document, { type: 'joinPathEnds', ...command })).toEqual(wanted);
    }
  });
});

describe('V177 commands of one path in a gesture', () => {
  it('go through `replace` only', () => {
    const document = page('M 0 0 L 1 0 L 1 1');
    for (const command of [bend('p', 0, 0.5, 0, 9), cut('p', [0, 1]), join('p', [0, 0], [0, 2])]) {
      const editor = editorOn(document);
      const { gesture } = internalsOf(editor);
      expect(gesture.begin()).toBe(true);
      expect(gesture.update(command)).toEqual({
        ok: false,
        code: 'editor.invalid-command',
        path: '/type',
      });
      expect(gesture.replace([command]).ok).toBe(true);
      gesture.commit();
      const alone = editorOn(document);
      ok(alone, command);
      expect(documentOf(editor)).toEqual(documentOf(alone));
    }
  });
});
