import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseDocument, type DocumentV8 } from '@vector-studio/model';
import { dashRun } from '../../packages/editor-core/src/dash-run.js';
import { ExpansionCache } from '../../packages/editor-core/src/expansion.js';
import { buildExportScene } from '../../packages/editor-core/src/export.js';
import { lineContent, projectPage } from '../../packages/editor-core/src/projector.js';
import {
  fillOutline,
  runsOf,
  strokeOutline,
  type StrokeStyle,
} from '../../packages/editor-core/src/stroke-outline.js';
import { TextLayoutCache, type TextLayouter } from '../../packages/editor-core/src/text.js';
import { createFakeTextLayout } from './fake-text-layout.js';
import { randomDocument } from './v155-random-documents.js';
import { documentOf, drawnCases } from './v160-layers.js';
import { SHAPES } from './v75-shapes.js';

// V-168 contract (docs/plans/viz-v168-arrowheads-contract.md), V168-A02 and A03: digests of what
// documents and strokes without the new values gave at the commit before V-168's first unit. The
// file uses nothing that commit lacks, so the committed digests can be made there again.

/** Rounded, so that another machine's last digits do not count. */
const digest = (value: unknown): string =>
  createHash('sha256')
    .update(
      JSON.stringify(value, (_, inner: unknown) =>
        typeof inner === 'number'
          ? Math.round(inner * 1e6) / 1e6 + 0
          : inner instanceof Map
            ? [...(inner as Map<unknown, unknown>)]
            : inner,
      ),
    )
    .digest('hex')
    .slice(0, 16);

const FIXTURES = path.resolve(import.meta.dirname, '../fixtures');
/** Every committed document that this build reads, but for those of V-168 and later items. */
function documents(): [string, DocumentV8][] {
  const files = readdirSync(FIXTURES, { recursive: true, encoding: 'utf8' })
    .map((name) => name.replaceAll('\\', '/'))
    .filter((name) => name.endsWith('.json') && !/^v1(?:6[89]|75)\//u.test(name))
    .sort();
  return files.flatMap((name) => {
    const read = parseDocument(readFileSync(path.join(FIXTURES, name), 'utf8'));
    return read.ok ? [[name, read.document] as [string, DocumentV8]] : [];
  });
}

const style = (over: Partial<StrokeStyle>): StrokeStyle => ({
  ...{ width: 10, cap: 'butt', join: 'miter', miterLimit: 4, dash: null },
  ...over,
});
const DASHES = [
  { pattern: [12, 8], phase: 0 },
  { pattern: [15, 5, 3], phase: 7 },
  { pattern: [0, 14], phase: -3 },
];
const CAPS = ['butt', 'round', 'square'] as const;

export function baseline(): Record<string, string> {
  const out: Record<string, string> = {};
  const cache = new TextLayoutCache(createFakeTextLayout());
  const layout: TextLayouter = (node) => cache.layout(node);
  const scenes = (name: string, document: DocumentV8) => {
    out[`scene ${name}`] = digest(
      document.pages.map(({ id }) => {
        const { nodes, rootOrder, invalid } = projectPage(
          ...[document, id, () => null, new Set<string>(), undefined, new ExpansionCache()],
          ...([undefined, layout, true, true, true] as never[]),
        );
        return [nodes, rootOrder, invalid];
      }),
    );
    out[`export ${name}`] = digest(
      document.pages.map(({ id }) =>
        buildExportScene(
          { document, pageId: id, custom: () => null, expansions: new ExpansionCache(), layout },
          undefined,
        ),
      ),
    );
  };
  for (const [name, document] of documents()) scenes(name, document);
  let state = 168;
  const next = () => (state = (state * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < 12; i += 1) scenes(`random ${i}`, randomDocument(next));
  for (const { name, nodes, more } of drawnCases() as readonly {
    name: string;
    nodes: Parameters<typeof documentOf>[0];
    more?: Parameters<typeof documentOf>[1];
  }[]) {
    scenes(name, documentOf(nodes, more) as unknown as DocumentV8);
  }

  for (const [name, shape] of Object.entries(SHAPES)) {
    const source = { ...shape, fillRule: 'nonzero' as const };
    const runs = runsOf(source);
    out[`dashes ${name}`] = digest(DASHES.map((dash) => runs.map((run) => dashRun(run, dash))));
    out[`outline ${name}`] = digest([
      ...(['miter', 'round', 'bevel'] as const).flatMap((join) =>
        CAPS.map((cap) => strokeOutline(source, style({ join, cap }))),
      ),
      ...CAPS.map((cap) => strokeOutline(source, style({ cap, width: 6, dash: DASHES[0]! }))),
    ]);
  }
  const arrows = ['none', 'line', 'triangle'] as const;
  for (const startArrow of arrows) {
    for (const endArrow of arrows) {
      const contents = [null, DASHES[0]!].flatMap((dash) =>
        CAPS.map((cap) =>
          lineContent({
            ...{ type: 'line', points: [0, 0, 1, 1], startArrow, endArrow },
            frame: { x: 0, y: 0, width: 120, height: 50 },
            stroke: { ...style({ cap, dash, width: 6 }), color: { r: 0, g: 0, b: 0, a: 1 } },
          } as never),
        ),
      );
      out[`line ${startArrow} ${endArrow}`] = digest([
        contents,
        contents.map(({ geometry }) => fillOutline({ ...geometry, fillRule: 'nonzero' }, 6)),
      ]);
    }
  }
  return out;
}
