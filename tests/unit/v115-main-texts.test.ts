import { readFileSync, writeFileSync } from 'node:fs';
import type { Color, DocumentV8, TextNodeV8, TextParagraph, TextRun } from '@vector-studio/model';
import { parseDocument, serializeDocument } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { textContent } from '../../packages/editor-core/src/projector.js';
import { layoutMarkers } from '../../packages/editor-core/src/text-lists.js';
import { refitFrame, TextLayoutCache } from '../../packages/editor-core/src/text.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { v8Node } from '../support/schema-v7.js';

// V-115 contract (docs/plans/viz-v115-text-case-spacing-contract.md), V115-A1 and A4: documents
// without the new keys keep their bytes, their placed layout, its markers, their refit frame and
// their scene content. The fixture was written by `main` at d4c5d834, before the change, with
// `V115_WRITE_FIXTURE=1` and this file.

const FIXTURE = new URL('../../docs/evidence/v115/main-d4c5d834-texts.json', import.meta.url);
const black: Color = { r: 0, g: 0, b: 0, a: 1 };
const P: TextParagraph = {};
const B: TextParagraph = { list: 'bullet' };
const N: TextParagraph = { list: 'number' };
const N2: TextParagraph = { list: 'number', level: 2 };
const B3: TextParagraph = { list: 'bullet', level: 3 };

const run = (text: string, extra: Partial<TextRun> = {}): TextRun => ({
  text,
  family: 'Test',
  size: 10,
  color: black,
  ...extra,
});

function node(
  id: string,
  runs: readonly TextRun[],
  props: Record<string, unknown> = {},
): TextNodeV8 {
  return v8Node({
    id,
    name: id,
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
  }) as unknown as TextNodeV8;
}

const fixed = (width: number, height: number) => ({
  sizing: 'fixed',
  frame: { x: 0, y: 0, width, height },
});
const autoHeight = (width: number) => ({
  sizing: 'autoHeight',
  frame: { x: 0, y: 0, width, height: 10 },
});

const NODES: readonly TextNodeV8[] = [
  node('plain', [run('Hello wORLD\nsecond line\n\nfourth')]),
  node('empty', [run('')]),
  node('mixed-case', [run("straße İstanbul ǆ o\u2019neil don't 3rd éa\u0301b ﬁn")]),
  node('wrapped', [run('abc def ghi jkl\nmn op qr st uv\nwx')], autoHeight(40)),
  node('centre', [run('abc def ghi\nab\n\ncd')], { ...fixed(60, 80), align: 'center' }),
  node('right', [run('abc def ghi\nab')], { ...autoHeight(60), align: 'right' }),
  node('bottom', [run('ab\ncd\nef')], { ...fixed(60, 80), verticalAlign: 'bottom' }),
  node('middle', [run('ab\ncd')], { ...fixed(60, 81), verticalAlign: 'middle' }),
  node(
    'styles',
    [
      run('Ab cd\n', { size: 24, weight: 700 }),
      run('ef Gh\n', { size: 7.3, italic: true, underline: true }),
      run('ij', { strikethrough: true }),
    ],
    { ...autoHeight(33.7), letterSpacing: 1.5 },
  ),
  node('bullets', [run('ab\ncd\nef')], { paragraphs: [B, B, B] }),
  node('lists', [run('ab\ncd\nef\n\ngh\nij kl mn\nop')], {
    ...autoHeight(50),
    paragraphs: [P, N, N2, B3, P, N, B],
  }),
  node('list-bottom', [run('ab\ncd\n\nef')], {
    ...fixed(60, 90),
    verticalAlign: 'bottom',
    align: 'center',
    paragraphs: [N, N, P, B],
  }),
  node('hangul', [run('한글 문단\n둘째 문단 abc'), run(' Tail\n', { size: 14 }), run('끝')]),
];

const DOCUMENT = {
  schemaVersion: 8,
  id: 'd',
  pages: [{ id: 'p1', name: 'Page 1', children: NODES.map(({ id }) => id) }],
  nodes: Object.fromEntries(NODES.map((text) => [text.id, text])),
} as unknown as DocumentV8;

function observed() {
  const cache = new TextLayoutCache(createFakeTextLayout());
  return {
    bytes: serializeDocument(DOCUMENT),
    nodes: NODES.map((text) => {
      const layout = cache.layout(text);
      return {
        id: text.id,
        layout,
        markers: layoutMarkers(layout),
        frame: refitFrame(text, layout),
        content: textContent(text, layout),
      };
    }),
  };
}

describe('V115-A1, A4 text documents of main', () => {
  it('keeps the bytes, the placed layout, the frame and the scene content main gives', () => {
    const now = JSON.parse(JSON.stringify(observed())) as { bytes: string };
    if (process.env.V115_WRITE_FIXTURE === '1') {
      writeFileSync(FIXTURE, `${JSON.stringify(now)}\n`);
    }
    const main = JSON.parse(readFileSync(FIXTURE, 'utf8')) as { bytes: string };
    expect(now).toEqual(main);
    // A read and a write of main's bytes give the same bytes.
    const read = parseDocument(main.bytes);
    expect(read.ok && serializeDocument(read.document)).toBe(main.bytes);
  });
});
