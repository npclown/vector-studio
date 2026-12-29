import { readFileSync, writeFileSync } from 'node:fs';
import type { TextLayoutRequest } from '@vector-studio/contracts';
import type { DocumentV8, TextNodeV8, TextParagraph, TextRun } from '@vector-studio/model';
import { parseDocument, serializeDocument } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { createCounterIdSource, createEditor } from '../../packages/editor-core/src/index.js';
import { layoutMarkers } from '../../packages/editor-core/src/text-lists.js';
import { TextLayoutCache } from '../../packages/editor-core/src/text.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { v8Node } from '../support/schema-v7.js';

// V-161 contract (docs/plans/viz-v161-text-justify-links-spacing-contract.md), V161-A01: a text
// without the additions of V-161 keeps its bytes, its port requests, its placed layout and its
// SVG. The texts are those of the M6a, V-70, V-112 and V-115 unit tests. The fixture was written
// by `main` at 1addbae5, before the change, with `V161_WRITE_FIXTURE=1` and this file.

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const FIXTURE = 'docs/evidence/v161/main-1addbae5-texts.json';

const B: TextParagraph = { list: 'bullet' };
const P: TextParagraph = {};
const run = (text: string, extra: Partial<TextRun> = {}): TextRun => ({
  text,
  family: 'Test',
  size: 10,
  color: { r: 0, g: 0, b: 0, a: 1 },
  ...extra,
});
const fixed = (width: number, height = 100) => ({
  sizing: 'fixed',
  frame: { x: 0, y: 0, width, height },
});

/** The texts of tests/unit/v70-text-lists.test.ts and v115-text-truncation.test.ts. */
const TEXTS: readonly (readonly [readonly TextRun[], Record<string, unknown>])[] = [
  [[run('x\naaa bbb\ny')], { ...fixed(40), paragraphs: [P, B, P] }],
  [[run('ab')], { ...fixed(60), paragraphs: [B], align: 'center' }],
  [[run('ab')], { ...fixed(60), paragraphs: [B], align: 'right' }],
  [[run('a\n'), run('B\n', { size: 20, weight: 700, underline: true }), run('\n')], {}],
  [[run('ab')], { paragraphs: [B], letterSpacing: 0.4 }],
  [[run('ab cd ef\n\nab'), run('c de\n', { size: 14 }), run('\nabcdefgh ab\n')], fixed(30, 500)],
  [[run('ab\ncd')], { ...fixed(100, 60), verticalAlign: 'bottom' }],
  [[run('aaa bbb ccc ddd')], { ...fixed(40, 24), truncate: true }],
  [[run('aaa bbb ccc ddd')], { ...fixed(40), truncate: true, maxLines: 1, align: 'center' }],
  [
    [run('aaa bbb ccc\nddd eee')],
    { ...fixed(50, 40), truncate: true, paragraphs: [B, B], align: 'right', paragraphSpacing: 5 },
  ],
];

function documents(): readonly DocumentV8[] {
  const stored = (path: string) => (JSON.parse(read(path)) as { bytes: string }).bytes;
  const nodes = TEXTS.map(([runs, props], index) =>
    v8Node({
      id: `t${index}`,
      name: `t${index}`,
      parent: 'p1',
      frame: { x: 0, y: 0, width: 100, height: 100 },
      rotation: 0,
      constraints: { horizontal: 'start', vertical: 'start' },
      opacity: 1,
      visible: true,
      type: 'text',
      runs,
      sizing: 'autoWidth',
      align: 'left',
      letterSpacing: 0,
      lineHeight: 1.2,
      ...props,
    }),
  ) as unknown as readonly TextNodeV8[];
  const own = {
    schemaVersion: 8,
    id: 'd',
    pages: [{ id: 'p1', name: 'Page 1', children: nodes.map(({ id }) => id) }],
    nodes: Object.fromEntries(nodes.map((node) => [node.id, node])),
  };
  return [
    read('tests/fixtures/m6-text/text.v4.json'),
    stored('docs/evidence/v112/main-f03f5c8a-bullets.json'),
    stored('docs/evidence/v115/main-d4c5d834-texts.json'),
    JSON.stringify(own),
  ].map((text) => {
    const result = parseDocument(text);
    if (!result.ok) throw new Error(`${result.code} ${result.path}`);
    return result.document;
  });
}

function observed() {
  return documents().map((document) => {
    const fake = createFakeTextLayout();
    let requests: TextLayoutRequest[] = [];
    const cache = new TextLayoutCache({
      portVersion: 0,
      generation: 0,
      layout(request) {
        requests.push(request);
        return fake.layout(request);
      },
      subscribe: () => () => undefined,
    });
    const editor = createEditor({
      document,
      ids: createCounterIdSource('n'),
      textLayout: createFakeTextLayout(),
    });
    return {
      bytes: serializeDocument(document),
      texts: Object.values(document.nodes)
        .filter((node): node is TextNodeV8 => node.type === 'text')
        .map((node) => {
          requests = [];
          const layout = cache.layout(node);
          return {
            id: node.id,
            requests,
            layout,
            markers: layoutMarkers(layout),
            svg: editor.query({ type: 'exportSvg', ids: [node.id] }),
          };
        }),
    };
  });
}

describe('V161-A01 texts of main', () => {
  it('keeps the bytes, the port requests, the placed layouts and the SVG main gives', () => {
    const now = JSON.parse(JSON.stringify(observed())) as unknown;
    if (process.env.V161_WRITE_FIXTURE === '1') {
      writeFileSync(new URL(`../../${FIXTURE}`, import.meta.url), `${JSON.stringify(now)}\n`);
    }
    expect(now).toEqual(JSON.parse(read(FIXTURE)));
  });
});
