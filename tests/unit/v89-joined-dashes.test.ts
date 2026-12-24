import { describe, expect, it } from 'vitest';
import type { ScenePathGeometry } from '../../packages/editor-core/src/index.js';
import { joinedDashes } from '../../packages/editor-core/src/joined-dashes.js';
import { expandDash } from '../../packages/renderer-core/src/stroke-dash.js';

// V-72 contract (docs/plans/viz-v72-export-formats-contract.md), V72-P5.

type Verb = ScenePathGeometry['verbs'][number];
const shape = (verbs: readonly Verb[], points: readonly number[]): ScenePathGeometry => ({
  kind: 'path',
  verbs,
  points,
  fillRule: 'nonzero',
});
/** A rectangle 40 × 20, 120 units around, from (0, 0) along its top. */
const BOX: readonly Verb[] = ['move', 'line', 'line', 'line', 'close'];
const box = shape(BOX, [0, 0, 40, 0, 40, 20, 0, 20]);
const text = (geometry: ScenePathGeometry | null) => {
  if (geometry === null) return null;
  const left = [...geometry.points];
  return geometry.verbs
    .map((verb) => {
      const count = verb === 'close' ? 0 : verb === 'cubic' ? 6 : 2;
      return [verb[0]!.toUpperCase(), ...left.splice(0, count)].join(' ');
    })
    .join(' ');
};

describe('V72-P5 joined dashes (V-89)', () => {
  it('joins the dashes that meet at the start of a closed outline', () => {
    const at = (pattern: number[], phase: number) =>
      text(joinedDashes(box, { pattern, phase }, 'butt'));
    expect(at([20, 40], 10)).toBe('M 40 10 L 40 20 L 30 20 M 0 10 L 0 0 L 10 0');
    // The last dash ends exactly at the start, where the first one begins.
    expect(at([30, 15], 0)).toBe('M 40 5 L 40 20 L 25 20 M 10 20 L 0 20 L 0 0 L 30 0');
    // One dash covers the whole outline.
    expect(at([500, 10], 0)).toBe('M 0 0 L 40 0 L 40 20 L 0 20 L 0 0 C');
    expect(at([10, 0], 3)).toBe('M 0 0 L 40 0 L 40 20 L 0 20 L 0 0 C');
    // A gap at the start, and dashes that end or begin there with a gap on the other side.
    expect(at([20, 40], 30)).toBeNull();
    expect(at([20, 20], 0)).toBeNull();
    expect(at([20, 20], 20)).toBeNull();
  });

  it('follows the dash past a short first segment', () => {
    const chamfer = shape(BOX, [0, 0, 3, 0, 3, 40, 0, 40]);
    expect(text(joinedDashes(chamfer, { pattern: [20, 23], phase: 10 }, 'round'))).toBe(
      'M 3 30 L 3 40 L 0 40 L 0 33 M 0 10 L 0 0 L 3 0 L 3 7',
    );
  });

  it('treats dashes without length by their cap', () => {
    const dash = { pattern: [20, 10, 0, 30], phase: 10 };
    const dot = 'M 20 0 L 20 0';
    expect(text(joinedDashes(box, dash, 'square'))).toBeNull();
    expect(text(joinedDashes(box, dash, 'butt'))).not.toContain(dot);
    // A round one stays as a dot, at 20 and 80 units along.
    expect(text(joinedDashes(box, dash, 'round'))).toContain(dot);
  });

  it('takes a sliver that rounding leaves of a dash as one without length', () => {
    // 29 units long: with the phase of 1 a dash begins at its very end.
    const beside = shape(
      ['move', 'line', ...BOX],
      [20, 60, 43.2, 77.4, 20, 20, 60, 20, 60, 40, 20, 40],
    );
    const dash = { pattern: [20, 10], phase: 1 };
    const starts = (cap: 'butt' | 'round') =>
      joinedDashes(beside, dash, cap)!.verbs.filter((verb) => verb === 'move').length;
    expect(starts('butt')).toBe(5);
    expect(starts('round')).toBe(6);
    expect(joinedDashes(beside, dash, 'square')).toBeNull();
  });

  it('dashes every subpath, and joins closed ones only', () => {
    const dash = { pattern: [20, 40], phase: 10 };
    const line: readonly Verb[] = ['move', 'line'];
    expect(joinedDashes(shape(line, [0, 0, 60, 0]), dash, 'butt')).toBeNull();
    const both = shape([...line, ...BOX], [0, 50, 60, 50, ...box.points]);
    expect(text(joinedDashes(both, dash, 'butt'))).toBe(
      'M 0 50 L 10 50 M 50 50 L 60 50 M 40 10 L 40 20 L 30 20 M 0 10 L 0 0 L 10 0',
    );
    // The limit counts the dashes of all subpaths.
    const long = shape([...line, ...BOX], [0, 50, 4095 * 60, 50, ...box.points]);
    expect(joinedDashes(long, dash, 'butt')).toBeNull();
  });

  it('is what the renderer draws, on random closed outlines', () => {
    let seed = 7;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const split = ({ verbs, points }: Pick<ScenePathGeometry, 'verbs' | 'points'>) => {
      const out: number[][] = [];
      let next = 0;
      for (const verb of verbs) {
        if (verb === 'move') out.push([]);
        const count = verb === 'close' ? 0 : verb === 'cubic' ? 6 : 2;
        out.at(-1)!.push(...points.slice(next, next + count));
        next += count;
      }
      return out.sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]!);
    };
    let compared = 0;
    for (let round = 0; round < 60; round += 1) {
      const verbs: Verb[] = ['move'];
      const points = [random() * 100, random() * 100];
      for (let i = 0; i < 4; i += 1) {
        const curve = random() < 0.4;
        verbs.push(curve ? 'cubic' : 'line');
        for (let k = curve ? 6 : 2; k > 0; k -= 1) points.push(random() * 100);
      }
      // An explicit closing line, as `joinedDashes` writes one.
      verbs.push('line', 'close');
      points.push(points[0]!, points[1]!);
      const dash = { pattern: [5 + random() * 30, 2 + random() * 20], phase: random() * 50 };
      const expected = expandDash(verbs, points, dash);
      if (expected.status !== 'ok') throw new Error(expected.status);
      const theirs = split(expected.path);
      const mine = joinedDashes(shape(verbs, points), dash, 'butt');
      const [x, y] = points;
      const passes = theirs.some((p) =>
        p.some((v, i) => i > 1 && i < p.length - 2 && v === x && p[i + 1] === y),
      );
      expect(mine !== null, `round ${round}`).toBe(passes);
      if (mine === null) continue;
      compared += 1;
      const ours = split(mine);
      expect(ours.map((p) => p.length)).toEqual(theirs.map((p) => p.length));
      ours.flat().forEach((v, i) => expect(Math.abs(v - theirs.flat()[i]!)).toBeLessThan(1e-4));
    }
    expect(compared).toBeGreaterThan(20);
  });
});
