import { type BindingRef, type Color, type DocumentV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../support/boolean-oracle.js';
import { instance, symbol } from '../support/v122-nested.js';
import { bool, box, pathSpec } from '../support/v129-documents.js';
import { color } from '../support/v133-gradients.js';
import {
  BLUE,
  blend,
  documentWith,
  editorOn,
  execute,
  frame,
  FRESH,
  line,
  paint,
  placesOf,
  recoloured,
  RED,
  rowsOf,
  run,
  text,
  visitedFrom,
  type Spec,
} from '../support/v153-colours.js';

// V-153 contract (docs/plans/viz-v153-selection-colours-contract.md), V153-A06: over random
// documents the rows of `selectionColors` are the ones the contract's rules give, written a second
// time in `v153-colours.ts`, and `replaceColor` changes the places of its row and nothing else.

/** Few colours, so that rows are shared; the last two are near others. */
const PALETTE = [
  ...[RED, BLUE, color(0, 1, 0), color(1, 0, 0, 0.5), color(0.25, 0.5, 0.75)],
  ...[color(0.999, 0.001, 0), color(1, 0, 0, 0.50002)],
];
const INK = { variable: 'ink' };
const BRAND = { style: 'brand' };
const FADE = { style: 'fade' };
const SEED = 1530;
const CASES = 400;

function randomPage(next: () => number) {
  const pick = <T>(from: readonly T[]): T => from[Math.floor(next() * from.length)]!;
  const chance = (of: number) => next() < of;
  const whole = (low: number, high: number) => low + Math.floor(next() * (high - low + 1));
  let left = whole(2, 60);
  let named = 0;
  const id = () => `n${(named += 1)}`;
  const colour = () => pick(PALETTE);
  const any = () =>
    chance(0.25) ? blend(...Array.from({ length: whole(2, 4) }, colour)) : colour();
  const list = <T>(low: number, high: number, make: () => T): T[] =>
    Array.from({ length: whole(low, high) }, make);
  /** The colour that `ink` has in a mode. */
  const ink = (dark: boolean) => (dark ? BLUE : RED);

  /** Fills and strokes, and sometimes the top fill or the first stroke bound. */
  const painted = (dark: boolean): object => {
    const fills = list(0, 3, () => paint(any(), { visible: chance(0.8), opacity: next() }));
    const strokes = list(0, 2, () => line(any(), { width: whole(1, 5) }));
    const bindings: Record<string, BindingRef> = {};
    if (chance(0.3)) {
      const [held, ref] = pick<[unknown, BindingRef]>([
        [RED, BRAND],
        [ink(dark), INK],
        [blend(RED, BLUE), FADE],
      ]);
      fills.push(paint(held));
      bindings.fill = ref;
    }
    if (chance(0.2)) {
      strokes.unshift(line(ink(dark)));
      bindings.stroke = INK;
    }
    const [stroke = null, ...moreStrokes] = strokes;
    return {
      ...{ fills, stroke },
      ...(moreStrokes.length > 0 ? { moreStrokes } : {}),
      ...(Object.keys(bindings).length > 0 ? { bindings } : {}),
    };
  };
  const words = (dark: boolean): Spec => {
    if (chance(0.1)) return text([run('', colour())]);
    const bound = chance(0.25);
    const runs: ReturnType<typeof run>[] = [];
    for (const entry of list(1, 5, () => run('ab', bound ? ink(dark) : any()))) {
      // Two sizes in turn at random; equal neighbours are no valid text.
      const made = { ...entry, size: chance(0.8) ? 20 : 30 };
      const last = runs.at(-1);
      const equal =
        JSON.stringify([last?.color, last?.size]) === JSON.stringify([made.color, made.size]);
      runs.push(equal ? { ...made, size: made.size === 20 ? 30 : 20 } : made);
    }
    return text(runs, bound ? { bindings: { text: INK } } : {});
  };
  const leaf = (dark: boolean): Spec =>
    chance(0.25) ? words(dark) : { ...box(0, 0, 40, 40), ...painted(dark) };
  const shape = (dark: boolean): Spec => ({ ...box(0, 0, 40, 40), ...painted(dark) });
  const children = (depth: number, dark: boolean, make = layer) => {
    const held: Record<string, Spec> = {};
    for (let count = whole(1, 5); count > 0 && left > 0; count -= 1) {
      held[id()] = make(depth + 1, dark);
    }
    return held;
  };
  function layer(depth: number, dark: boolean): Spec {
    left -= 1;
    const kind = depth > 4 || left < 2 ? 1 : next();
    const more = {
      ...(chance(0.1) ? { visible: false } : {}),
      ...(chance(0.1) ? { locked: true } : {}),
    };
    if (kind < 0.12) {
      const inside = chance(0.5) ? 'dark' : chance(0.5) ? 'light' : undefined;
      const mode = inside === undefined ? dark : inside === 'dark';
      return frame(children(depth, mode), {
        ...painted(mode),
        ...more,
        ...(inside === undefined ? {} : { variableMode: inside }),
      });
    }
    if (kind < 0.24) {
      return { type: 'group', ...box(0, 0, 40, 40), children: children(depth, dark), ...more };
    }
    if (kind < 0.34) {
      left -= 1;
      const mask = { [id()]: pathSpec({ ...box(0, 0, 40, 40), fills: [paint(colour())] }) };
      return {
        ...{ type: 'maskGroup', ...box(0, 0, 40, 40), ...more },
        children: { ...mask, [id()]: leaf(dark), ...children(depth, dark) },
      };
    }
    if (kind < 0.44) {
      left -= 2;
      return bool(
        { [id()]: shape(dark), [id()]: shape(dark) },
        { ...box(0, 0, 40, 40), ...painted(dark), ...more },
      );
    }
    return { ...leaf(dark), ...more };
  }
  const page: Record<string, Spec> = {};
  while (left > 0) page[id()] = layer(0, false);
  if (chance(0.3)) {
    page.card = symbol({ [id()]: leaf(false) }, box(0, 0, 80, 80));
    page.copy = instance('card', box(100, 0, 80, 80));
  }
  return page;
}

/** What the cases held, so that a generator that makes nothing of a kind fails the test. */
type Seen = Record<string, number>;

function check(document: DocumentV8, next: () => number, seen: Seen): boolean {
  const note = (what: string) => (seen[what] = (seen[what] ?? 0) + 1);
  const all = Object.keys(document.nodes);
  const selection = all.filter(() => next() < 3 / all.length);
  if (selection.length === 0) selection.push(all[Math.floor(next() * all.length)]!);
  // A selection never holds a layer and one above it, so the roots alone are selected; the
  // command takes the list as it is.
  const editor = editorOn(document, ...selection);
  const ids = next() < 0.5 ? selection : editor.query({ type: 'selection' });
  const before = editor.query({ type: 'document' });
  const places = placesOf(before, ids);
  const rows = rowsOf(places);
  const read = editor.query({ type: 'selectionColors' });
  if (rows.length === 0) {
    expect(read).toBeNull();
    return false;
  }
  expect(read).toEqual({
    rows: rows.map((row) => {
      const { place, color: held, ref } = row[0]!;
      return {
        ...{ color: held, uses: row.length, first: place },
        ...(ref === undefined ? {} : { ref }),
      };
    }),
    layers: new Set(places.map(({ place }) => place.node)).size,
  });
  rows.forEach((row, index) => {
    for (const { place, color: held } of row) {
      expect(editor.query({ type: 'selectionColorAt', place })).toEqual({
        row: index,
        color: held,
      });
    }
  });

  const index = Math.floor(next() * rows.length);
  const row = rows[index]!;
  const { ref, color: from } = row[0]!;
  const to: Color = next() < 0.5 ? FRESH : PALETTE[Math.floor(next() * PALETTE.length)]!;
  execute(editor, { type: 'replaceColor', ids, from: ref ?? from, to });
  const after = editor.query({ type: 'document' });
  const expected = recoloured(before, row, to);
  expect(after).toEqual(expected);
  expect(after === before).toBe(
    row.every(({ color: held }) => JSON.stringify(held) === JSON.stringify(to)),
  );
  for (const { place } of row) {
    expect(editor.query({ type: 'selectionColorAt', place })!.color).toEqual(to);
  }
  expect(editor.query({ type: 'selectionColors' })!.rows.map(({ uses }) => uses)).toEqual(
    rowsOf(placesOf(after, ids)).map((held) => held.length),
  );

  note(ref === undefined ? 'plain' : 'style' in ref ? 'style' : 'variable');
  if (after !== before) note('changed');
  if (row.some(({ place }) => place.stop !== undefined)) note('stop');
  if (row.some(({ place }) => 'text' in place.slot)) note('text');
  if (row.some(({ place }) => 'stroke' in place.slot)) note('stroke');
  if (placesOf(after, ids).length < places.length) note('joined');
  const types = new Set(visitedFrom(before, ids).map((id) => before.nodes[id]!.type));
  for (const type of types) note(type);
  return true;
}

describe('V153-A06 random documents, selections and rows', () => {
  it('the rows are exactly what `replaceColor` writes', { timeout: 60_000 }, () => {
    const seen: Seen = {};
    let counted = 0;
    for (let at = 0; at < CASES; at += 1) {
      const next = mulberry32(SEED + at);
      const page = randomPage(next);
      const document = documentWith(page);
      try {
        if (check(document, next, seen)) counted += 1;
      } catch (error) {
        throw new Error(`case ${SEED + at}: ${JSON.stringify(document)}`, { cause: error });
      }
    }
    expect(counted).toBeGreaterThanOrEqual(300);
    const kinds = ['plain', 'style', 'variable', 'changed', 'stop', 'text', 'stroke', 'joined'];
    const types = ['frame', 'group', 'boolean', 'maskGroup', 'symbol', 'instance'];
    for (const kind of [...kinds, ...types]) {
      expect(seen[kind] ?? 0, `${kind} of ${JSON.stringify(seen)}`).toBeGreaterThan(4);
    }
  });
});
