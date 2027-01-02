import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseDocument, type DocumentV8 } from '@vector-studio/model';
import { build, instance, symbol } from './v122-nested.js';
import { bool, box, fill, pathSpec, stroke, valid } from './v129-documents.js';
import type { SourceSet } from './v129-sources.js';

// V-175 (docs/plans/viz-v175-boolean-sources-contract.md, section 11): documents with lines and
// groups in booleans.

type Spec = Parameters<typeof build>[0][string];

/** A line from corner to corner of its frame, or along `points`. */
export const line = (frame: ReturnType<typeof box>, more: object = {}): Spec => ({
  type: 'line',
  ...frame,
  points: [0, 0, 1, 1],
  startArrow: 'none',
  endArrow: 'none',
  stroke: stroke(6),
  ...more,
});
/** A group in the frame that the caller gives: the bounds of its children. */
export const group = (
  frame: ReturnType<typeof box>,
  children: Record<string, Spec>,
  more: object = {},
): Spec => ({ type: 'group', ...frame, children, ...more });
export const ellipse = (frame: ReturnType<typeof box>, more: object = {}): Spec => ({
  type: 'ellipse',
  ...frame,
  ...more,
});
export const text = (frame: ReturnType<typeof box>): Spec => ({
  ...{ type: 'text', ...frame, sizing: 'fixed', align: 'left', letterSpacing: 0, lineHeight: 1.2 },
  runs: [{ text: 'Hi', family: 'Inter', size: 10, color: { r: 0, g: 0, b: 0, a: 1 } }],
});

/** `build`, without the fields that a line and a text do not have. Not validated. */
export function loose(...pages: Parameters<typeof build>): DocumentV8 {
  const document = build(...pages);
  const nodes = Object.entries(document.nodes).map(([id, node]) => {
    const { fills, ...rest } = node as unknown as Record<string, unknown>;
    if (node.type === 'line') return [id, rest];
    if (node.type !== 'text') return [id, node];
    const { stroke: none, ...plain } = rest;
    void [fills, none];
    return [id, plain];
  });
  return { ...document, nodes: Object.fromEntries(nodes) as DocumentV8['nodes'] };
}
export const sourcesDocument = (...pages: Parameters<typeof build>): DocumentV8 =>
  valid(loose(...pages));

/** The boolean `root` of `document` as a set of sources. */
export const setIn = (document: DocumentV8, root: string): SourceSet => ({
  root,
  nodes: document.nodes,
});

/** Three circles in a row of 100 by 24. */
const circles = (name: string, more: object = {}) =>
  group(
    box(10, 18, 100, 24),
    {
      [`${name}1`]: ellipse(box(0, 0, 24, 24)),
      [`${name}2`]: ellipse(box(38, 0, 24, 24)),
      [`${name}3`]: ellipse(box(76, 0, 24, 24)),
    },
    more,
  );
const base = { ...box(0, 0, 120, 60) };
const at = (column: number, row: number, more: object = {}) => ({
  ...box(160 * column, 100 * row, 120, 60),
  fills: [fill(1)],
  ...more,
});
/** A rectangle and a line across it. */
const crossed = (name: string, more: object = {}) => ({
  [`${name}R`]: base,
  [`${name}L`]: line(box(10, 10, 100, 40), more),
});

/** What `tests/fixtures/v175/page.json` holds (`V175_WRITE=1` writes it). */
export const fixturePage = (): DocumentV8 =>
  sourcesDocument({
    solid: bool(crossed('solid'), at(0, 0)),
    dashed: bool(
      crossed('dashed', {
        stroke: stroke(5, { cap: 'round', dash: { pattern: [14, 9], phase: 3 } }),
      }),
      at(1, 0),
    ),
    arrow: bool(crossed('arrow', { endArrow: 'triangle' }), at(2, 0)),
    doubled: bool(
      crossed('doubled', {
        stroke: stroke(12),
        moreStrokes: [stroke(20, { dash: { pattern: [10, 30], phase: 0 } })],
      }),
      at(3, 0),
    ),
    strokeless: bool(crossed('strokeless', { stroke: null }), at(4, 0)),
    groupUnion: bool({ uR: base, uG: circles('u') }, at(0, 1, { op: 'union' })),
    groupSubtract: bool({ sR: base, sG: circles('s') }, at(1, 1)),
    groupIntersect: bool({ iR: base, iG: circles('i') }, at(2, 1, { op: 'intersect' })),
    groupExclude: bool(
      { xR: base, xG: circles('x', { rotation: 0.3 }) },
      at(3, 1, { op: 'exclude', ...box(480, 100, 120, 60) }),
    ),
    deep: bool(
      {
        dR: base,
        dG: group(box(10, 10, 100, 40), {
          dInner: group(box(0, 0, 60, 40), {
            dE: ellipse(box(0, 0, 30, 30)),
            dP: pathSpec(box(30, 10, 30, 30)),
          }),
          dL: line(box(50, 0, 50, 40), {
            stroke: stroke(4, { cap: 'square' }),
            startArrow: 'circle',
          }),
        }),
      },
      at(0, 2),
    ),
    hidden: bool(
      {
        hR: base,
        hG: group(box(10, 10, 100, 40), {
          hOn: box(0, 0, 40, 40),
          hOff: { ...box(50, 0, 50, 40), visible: false },
        }),
      },
      at(1, 2),
    ),
    nested: bool(
      {
        nR: base,
        nG: group(box(10, 10, 100, 40), {
          nB: bool({ nA: box(0, 0, 100, 40), nC: ellipse(box(20, 5, 60, 30)) }, box(0, 0, 100, 40)),
        }),
      },
      at(2, 2),
    ),
    card: symbol(
      {
        cut: bool(
          {
            cR: base,
            cG: circles('c'),
            cL: line(box(10, 5, 100, 50), { stroke: stroke(3) }),
          },
          { ...box(10, 10, 120, 60), fills: [fill(1)] },
        ),
      },
      box(0, 300, 140, 80),
    ),
    same: instance('card', box(160, 300, 140, 80)),
    wide: instance('card', box(320, 300, 280, 120)),
  });

export const PAGE_FILE = path.resolve(import.meta.dirname, '../fixtures/v175/page.json');
export function readPage(): DocumentV8 {
  const result = parseDocument(readFileSync(PAGE_FILE, 'utf8'));
  if (!result.ok) throw new Error(`${result.code} at ${result.path}`);
  return result.document;
}
