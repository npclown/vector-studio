import { describe, expect, it } from 'vitest';
import type { Editor } from '../../packages/editor-core/src/index.js';
import { mulberry32 } from '../support/boolean-oracle.js';
import { depths, documentIn, editorOf } from '../support/v145-input.js';
import { arrangement, pageBox } from '../support/v151-tidy.js';
import { box, frame, ok, rect, type Loose } from '../support/v78-layout-documents.js';

// V-151 contract (docs/plans/viz-v151-tidy-up-spacing-contract.md), V151-A05: what holds after
// the commands (C3), for random layers.

const CASES = 300;
const NEAR = 1e-6;

/** 2 to 40 free layers: a rough grid, a scatter close together or one far apart. */
function layers(next: () => number): Loose[] {
  const between = (low: number, high: number) => low + next() * (high - low);
  const count = Math.floor(between(2, 41));
  const kind = Math.floor(next() * 3);
  const across = Math.floor(between(1, 7));
  const size = between(1, 200);
  const rough = next() < 0.5 ? 0 : size * 0.4;
  const origin = [between(-80000, 80000), between(-80000, 80000)] as const;
  const reach = kind === 1 ? size * 6 : 90000;
  const decimal = (value: number) => (next() < 0.3 ? Math.round(value * 10) / 10 : value);
  const nodes = Array.from({ length: count }, (_, at) => {
    const place = (cell: number, start: number) =>
      kind === 0
        ? start + cell * size * 1.7 + between(-rough, rough)
        : between(-reach, reach) + (kind === 1 ? start : 0);
    const bounds = box(
      decimal(place(at % across, origin[0])),
      decimal(place(Math.floor(at / across), origin[1])),
      Math.max(1, decimal(size * between(0.6, 1))),
      Math.max(1, decimal(size * between(0.6, 1))),
    );
    const parent = next() < 0.2 ? 'f' : 'p1';
    const rotation = next() < 0.2 ? { rotation: between(-3, 3) } : {};
    return rect(`r${at}`, parent, bounds, rotation);
  });
  const inside = nodes.filter(({ parent }) => parent === 'f').map(({ id }) => id);
  return inside.length === 0
    ? nodes
    : [frame('f', 'p1', box(-30, 40, 500, 300), inside, { rotation: between(-3, 3) }), ...nodes];
}

/** R1 written out again for the layers' boxes, with what C3 (2) asks of them (a to c). */
function oracle(target: Editor, ids: readonly string[], low: 'x' | 'y') {
  const size = low === 'x' ? 'width' : 'height';
  const pages = target.query({ type: 'document' }).pages[0]!.children;
  const nodes = target.query({ type: 'document' }).nodes;
  const flat = pages.flatMap((id) => [
    id,
    ...((nodes[id] as { children?: string[] }).children ?? []),
  ]);
  const sides = ids.map((id) => {
    const bounds = pageBox(target, id);
    const [min, extent] = [bounds[low], bounds[size]];
    return { id, min, max: min + extent, centre: min + extent / 2 };
  });
  const step = (centre: number) => Math.round(centre * 1e6);
  sides.sort((a, b) => step(a.centre) - step(b.centre) || flat.indexOf(a.id) - flat.indexOf(b.id));
  const bands: string[][] = [];
  const taken = new Set<string>();
  let clear = true;
  sides.forEach((seed, at) => {
    if (taken.has(seed.id)) return;
    const band = [seed.id];
    for (const other of sides.slice(at + 1)) {
      if (taken.has(other.id)) continue;
      if (Math.abs(other.centre - seed.max) <= NEAR) clear = false;
      if (Math.abs(other.min - seed.centre) <= NEAR) clear = false;
      if (other.centre < seed.max || other.min <= seed.centre) band.push(other.id);
    }
    for (const id of band) taken.add(id);
    bands.push(ids.filter((id) => band.includes(id)));
  });
  const centres = sides.map(({ centre }) => centre);
  const apart = centres.every((one, at) =>
    centres.slice(at + 1).every((other) => {
      const way = Math.abs(one - other);
      return way <= 1e-9 || way > 2e-6;
    }),
  );
  return { bands, clear: clear && apart && offMiddle(centres) };
}

/** C3 (c): no centre within 1e-9 of the middle between two multiples of 1e-6. */
const offMiddle = (centres: readonly number[]) =>
  centres.every((centre) => {
    const steps = centre * 1e6;
    return Math.abs(steps - Math.floor(steps) - 0.5) > 1e-3;
  });

const even = (gaps: readonly number[], to: number, about: string) => {
  for (const gap of gaps) expect(Math.abs(gap - to), about).toBeLessThanOrEqual(NEAR);
};

function start(next: () => number) {
  const nodes = layers(next);
  const ids = nodes.filter(({ id }) => id !== 'f').map(({ id }) => id);
  const target = editorOf(nodes);
  const about = () =>
    JSON.stringify(
      nodes.map(({ id, parent, frame: f, rotation }) => ({ id, parent, frame: f, rotation })),
    );
  return { target, ids, about };
}

const chosen = (gaps: readonly number[]) => {
  const mean = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
  const same = Math.max(...gaps) - Math.min(...gaps) <= 1e-6;
  if (same && mean >= 0 && mean <= 10000) return mean;
  return Math.min(10000, Math.max(0, Math.round(mean)));
};

describe('V151-A05 what holds afterwards (C3)', () => {
  it(
    '(1) and (3): a tidy without a pile keeps the bands, evens the gaps and is final',
    { timeout: 60_000 },
    () => {
      const next = mulberry32(1511);
      let counted = 0;
      let turned = 0;
      for (let tries = 0; counted < CASES; tries += 1) {
        expect(tries, 'cases without a pile').toBeLessThan(CASES * 10);
        const { target, ids, about } = start(next);
        const before = arrangement(target, ids);
        const rule = [oracle(target, ids, 'x').bands, oracle(target, ids, 'y').bands];
        expect([before.columns, before.rows], about()).toEqual(rule);
        const cell = (id: string) =>
          [before.columns, before.rows]
            .map((bands) => bands.findIndex((band) => band.includes(id)))
            .join();
        if (new Set(ids.map(cell)).size < ids.length) continue;
        counted += 1;
        if (documentIn(target).nodes.f !== undefined) turned += 1;
        ok(target, { type: 'tidyNodes', ids });
        const after = arrangement(target, ids);
        if (
          JSON.stringify([after.columns, after.rows]) !==
          JSON.stringify([before.columns, before.rows])
        ) {
          expect.fail(`the bands changed: ${about()}`);
        }
        if (before.gapsX.length > 0) even(after.gapsX, chosen(before.gapsX), about());
        if (before.gapsY.length > 0) even(after.gapsY, chosen(before.gapsY), about());
        const held = documentIn(target);
        const steps = depths(target);
        ok(target, { type: 'tidyNodes', ids });
        expect(documentIn(target) === held, about()).toBe(true);
        expect(depths(target)).toEqual(steps);
      }
      expect(turned).toBeGreaterThan(CASES / 4);
    },
  );

  it('(2): a typed space keeps the bands and is every gap', { timeout: 60_000 }, () => {
    const next = mulberry32(1512);
    let counted = 0;
    let piles = 0;
    for (let tries = 0; counted < CASES; tries += 1) {
      expect(tries, 'cases that C3 (2) covers').toBeLessThan(CASES * 10);
      const { target, ids, about } = start(next);
      const x = oracle(target, ids, 'x');
      const y = oracle(target, ids, 'y');
      const before = arrangement(target, ids);
      // The commands' bands are those of the rule as the contract words it.
      expect([before.columns, before.rows], about()).toEqual([x.bands, y.bands]);
      const axis = next() < 0.5 ? 'horizontal' : 'vertical';
      const spacing = next() < 0.2 ? 0 : 0.001 + next() * 499.999;
      ok(target, { type: 'spaceNodes', ids, axis, spacing });
      if (!x.clear || !y.clear) continue;
      const centres = (low: 'x' | 'y', size: 'width' | 'height') =>
        ids.map((id) => pageBox(target, id)).map((bounds) => bounds[low] + bounds[size] / 2);
      if (!offMiddle(centres('x', 'width')) || !offMiddle(centres('y', 'height'))) continue;
      counted += 1;
      const cells = ids.map((id) =>
        [x.bands, y.bands].map((bands) => bands.findIndex((band) => band.includes(id))).join(),
      );
      if (new Set(cells).size < ids.length) piles += 1;
      const after = arrangement(target, ids);
      expect([after.columns, after.rows], `${axis} ${spacing}: ${about()}`).toEqual([
        x.bands,
        y.bands,
      ]);
      even(
        axis === 'horizontal' ? after.gapsX : after.gapsY,
        spacing,
        `${axis} ${spacing}: ${about()}`,
      );
    }
    expect(piles).toBeGreaterThan(20);
  });
});
