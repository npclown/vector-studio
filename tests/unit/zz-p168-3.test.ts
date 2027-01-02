import { readFileSync, writeFileSync } from 'node:fs';
import type { RenderNodeSnapshot } from '@vector-studio/contracts';
import type { Arrow, DocumentV8, InstanceNodeV8, NodeV8 } from '@vector-studio/model';
import { beforeEach, describe, expect, it } from 'vitest';
import { ExpansionCache, overrideExtra } from '../../packages/editor-core/src/expansion.js';
import { buildExportScene } from '../../packages/editor-core/src/export.js';
import { leafSceneCount } from '../../packages/editor-core/src/fills.js';
import {
  expandedId,
  fillLeafId,
  forgetHeadedOutlines,
  projectPage,
  strokeLeafId,
} from '../../packages/editor-core/src/projector.js';
import { strokeOutline } from '../../packages/editor-core/src/stroke-outline.js';
import { documentTree, isolates } from '../../packages/editor-core/src/tree.js';
import {
  build,
  documentOf,
  editorOn,
  instance,
  nodeOf,
  ok,
  symbol,
} from '../support/v122-nested.js';
import { box, solid } from '../support/v122-properties.js';
import { KINDS } from '../support/v168-arrowheads.js';
import { sided } from '../support/v167-band.js';

// V-168 contract (docs/plans/viz-v168-arrowheads-contract.md): what a path with heads projects as
// (V168-A03, section 5) and the table its outlines are kept in (A05, K4). The region of the
// geometry is `v168-region.test.ts`.

type Specs = Parameters<typeof build>[0];
const docOf = (nodes: Specs) => JSON.parse(JSON.stringify(build(nodes))) as DocumentV8;
const scene = (document: DocumentV8, united = false) => {
  const { nodes, invalid } = projectPage(
    ...([
      document,
      'page-1',
      () => null,
      new Set<string>(),
      undefined,
      new ExpansionCache(),
    ] as const),
    ...([undefined, undefined, false, true, false, undefined, united] as const),
  );
  expect(invalid).toEqual([]);
  return nodes;
};
type PathNode = Extract<RenderNodeSnapshot, { kind: 'path' }>;
const pathAt = (nodes: ReadonlyMap<string, RenderNodeSnapshot>, id: string) =>
  nodes.get(id) as PathNode;
const childrenOf = (nodes: ReadonlyMap<string, RenderNodeSnapshot>, id: string) => {
  const node = nodes.get(id)!;
  return node.kind === 'container' ? node.children : null;
};

const RED = { r: 1, g: 0, b: 0, a: 1 };
const LINEAR = {
  kind: 'linear',
  transform: [1, 0, 0, 1, 0, 0],
  stops: [
    { offset: 0, color: RED },
    { offset: 1, color: { r: 0, g: 0, b: 1, a: 1 } },
  ],
  spread: 'pad',
} as const;
const FRAME = box(10, 20, 100, 60);
const OPEN = { verbs: ['move', 'line', 'line'], points: [0, 0, 1, 0, 1, 1], fillRule: 'nonzero' };
const DASH = { pattern: [6, 4], phase: 0 };
const STROKE = sided(undefined);
const pathSpec = (more: object = {}) => ({
  ...{ type: 'path', frame: FRAME, path: OPEN, stroke: STROKE },
  ...more,
});
/** A zigzag of `count` lines. */
const zigzag = (count: number) => ({
  verbs: ['move', ...Array.from({ length: count }, () => 'line')],
  points: Array.from({ length: count + 1 }, (_, i) => [i / count, i % 2]).flat(),
  fillRule: 'nonzero',
});
const keys = (start: Arrow, end: Arrow) => ({
  ...(start === 'none' ? {} : { startArrow: start }),
  ...(end === 'none' ? {} : { endArrow: end }),
});
/** The scene of the same path without its keys. */
const without = (spec: ReturnType<typeof pathSpec>) => {
  const { startArrow, endArrow, ...rest } = spec as typeof spec & Record<string, unknown>;
  void [startArrow, endArrow];
  return scene(docOf({ p: rest }));
};
const counted = (document: DocumentV8, id = 'p') => leafSceneCount(document.nodes[id]!);


const geometry = (document: DocumentV8, united = false) =>
  pathAt(scene(document, united), strokeLeafId('p')).geometry;
describe('probe', () => {
  it('take at most half of the time of the united outline', { timeout: 60_000 }, () => {
    const fixture = JSON.parse(
      readFileSync(new URL('../fixtures/v168/zigzag.json', import.meta.url), 'utf8'),
    ) as { frame: { width: number; height: number }; path: typeof OPEN; dash: typeof DASH };
    const { frame, path } = fixture;

    const stroke = sided(undefined, { width: 8, dash: fixture.dash });
    const document = docOf({ p: { type: 'path', frame: box(0, 0, frame.width, frame.height), path, stroke, ...keys('triangle', 'triangle') } });
    const source = { ...{ verbs: path.verbs, fillRule: 'nonzero' as const }, points: path.points.map((v, i) => v * (i % 2 === 0 ? frame.width : frame.height)) };
    const time = (run: () => void) => { forgetHeadedOutlines(); const t = performance.now(); run(); return +(performance.now() - t).toFixed(1); };
    const A = () => void scene(document); const B = () => void strokeOutline(source, stroke);
    geometry(document);
    const five = (run: () => void) => Array.from({ length: 5 }, () => time(run));
    const old = [five(A), five(B)];
    const alt = Array.from({ length: 30 }, () => [time(A), time(B)]);
    writeFileSync(`${process.env.PROBE}/r.ndjson`, JSON.stringify({ k: '168', where: process.env.WHERE, old, alt }) + '\n', { flag: 'a' });
  });
});
