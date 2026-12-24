import { readFileSync, writeFileSync } from 'node:fs';
import type { Color, DocumentV8, TextNodeV8, TextParagraph, TextRun } from '@vector-studio/model';
import { parseDocument, serializeDocument } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { textContent } from '../../packages/editor-core/src/projector.js';
import { TextLayoutCache } from '../../packages/editor-core/src/text.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { v8Node } from '../support/schema-v7.js';

// V-112 contract (docs/plans/viz-v112-list-levels-contract.md), V112-A1 and A3: documents with
// bullets alone keep their bytes, their placed layout and their scene content. The fixture was
// written by `main` at f03f5c8a, before the change, with `V112_WRITE_FIXTURE=1` and this file.

const FIXTURE = new URL('../../docs/evidence/v112/main-f03f5c8a-bullets.json', import.meta.url);
const black: Color = { r: 0, g: 0, b: 0, a: 1 };
const B: TextParagraph = { list: 'bullet' };
const P: TextParagraph = {};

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
  paragraphs: readonly TextParagraph[],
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
    paragraphs,
    ...props,
  }) as unknown as TextNodeV8;
}

const fixed = (width: number, height: number) => ({
  sizing: 'fixed',
  frame: { x: 0, y: 0, width, height },
});

const NODES: readonly TextNodeV8[] = [
  node('plain-list', [run('ab\ncd\nef')], [B, B, B]),
  node('mixed', [run('ab\ncd\nef\n\ngh')], [P, B, P, B, B]),
  node('wrapped', [run('abc def ghi jkl\nmn op qr st uv')], [B, B], fixed(40, 200)),
  node('centre', [run('abc def ghi\nab')], [B, B], { ...fixed(60, 80), align: 'center' }),
  node('right', [run('abc def ghi\nab')], [B, P], { ...fixed(60, 80), align: 'right' }),
  node('bottom', [run('ab\ncd')], [B, B], { ...fixed(60, 80), verticalAlign: 'bottom' }),
  node('middle', [run('ab\ncd')], [P, B], { ...fixed(60, 81), verticalAlign: 'middle' }),
  node(
    'sizes',
    [run('ab\n', { size: 24, weight: 700 }), run('cd ef\n', { size: 7.3, italic: true }), run('g')],
    [B, B, B],
    { sizing: 'autoHeight', frame: { x: 0, y: 0, width: 33.7, height: 10 }, letterSpacing: 1.5 },
  ),
  node('empties', [run('\nab\n\n')], [B, B, B, B]),
  node('narrow', [run('abc\nde')], [B, B], fixed(10, 60)),
  node('underlined', [run('ab\ncd', { underline: true, strikethrough: true })], [B, B]),
];

const DOCUMENT = {
  schemaVersion: 8,
  id: 'd',
  pages: [{ id: 'p1', name: 'Page 1', children: NODES.map(({ id }) => id) }],
  nodes: Object.fromEntries(NODES.map((text) => [text.id, text])),
} as unknown as DocumentV8;

function observed() {
  const cache = new TextLayoutCache(createFakeTextLayout());
  const document = DOCUMENT;
  return {
    bytes: serializeDocument(document),
    nodes: NODES.map((text) => {
      const layout = cache.layout(text);
      return { id: text.id, layout, content: textContent(text, layout) };
    }),
  };
}

describe('V112-A1, A3 bullet documents of main', () => {
  it('keeps the bytes, the placed layout and the scene content main gives', () => {
    const now = JSON.parse(JSON.stringify(observed())) as { bytes: string };
    if (process.env.V112_WRITE_FIXTURE === '1') {
      writeFileSync(FIXTURE, `${JSON.stringify(now)}\n`);
    }
    const main = JSON.parse(readFileSync(FIXTURE, 'utf8')) as { bytes: string };
    expect(now).toEqual(main);
    // A read and a write of main's bytes give the same bytes.
    const read = parseDocument(main.bytes);
    expect(read.ok && serializeDocument(read.document)).toBe(main.bytes);
  });
});
