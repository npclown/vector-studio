import {
  createEditor,
  DEFAULT_RECTANGLE_FILL,
  type Command,
  type Editor,
} from '@vector-studio/editor-core';
import { parseDocument, serializeDocument } from '@vector-studio/model';
import { describe, expect, test } from 'vitest';
import { colorHex } from '../../packages/ui/src/appearance-model.js';
import { PANEL_DEFAULT_FILL } from '../../packages/ui/src/fill-model.js';

// V-60 contract (docs/plans/viz-v60-default-shape-fill-contract.md): the default fill of new shapes.

const frame = { x: 0, y: 0, width: 40, height: 30 };

function run(editor: Editor, command: Command): string {
  const result = editor.execute(command);
  if (!result.ok) throw new Error(result.code);
  return result.ids[0]!;
}

const paints = (target: Editor, id: string) => {
  const node = target.getSnapshot().document.nodes[id]!;
  return 'fills' in node ? node.fills.map((fill) => fill.paint) : null;
};

/** The WCAG relative luminance of a colour given in 0..1 sRGB. */
const luminance = ({ r, g, b }: Readonly<{ r: number; g: number; b: number }>) => {
  const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
};

describe('V-60 default shape fill', () => {
  test('V60-A1: new shapes and added fills are #2B8A3E, as the panel shows it', () => {
    const target = createEditor();
    for (const type of ['createRectangle', 'createEllipse'] as const) {
      const id = run(target, { type, frame });
      expect(paints(target, id), type).toEqual([DEFAULT_RECTANGLE_FILL]);
      run(target, { type: 'addFill', ids: [id] });
      expect(paints(target, id), type).toEqual([DEFAULT_RECTANGLE_FILL, DEFAULT_RECTANGLE_FILL]);
    }
    expect(colorHex(DEFAULT_RECTANGLE_FILL).toUpperCase()).toBe('#2B8A3E');
    expect(PANEL_DEFAULT_FILL).toEqual(DEFAULT_RECTANGLE_FILL);
  });

  test('V60-A1: frames stay white, and paths and lines unfilled', () => {
    const target = createEditor();
    const board = run(target, { type: 'createFrame', frame });
    expect(paints(target, board)).toEqual([{ r: 1, g: 1, b: 1, a: 1 }]);
    const path = run(target, { type: 'createPath', verbs: ['move', 'line'], points: [0, 0, 9, 9] });
    expect(paints(target, path)).toEqual([]);
    const line = run(target, { type: 'createLine', start: { x: 0, y: 0 }, end: { x: 9, y: 9 } });
    for (const id of [path, line]) {
      expect(target.getSnapshot().document.nodes[id]).toMatchObject({
        stroke: { color: { r: 0, g: 0, b: 0, a: 1 } },
      });
    }
  });

  test('V60-A2: it contrasts with black, white and the empty canvas area', () => {
    const own = luminance(DEFAULT_RECTANGLE_FILL);
    for (const byte of [0, 232, 255]) {
      const other = luminance({ r: byte / 255, g: byte / 255, b: byte / 255 });
      const ratio = (Math.max(own, other) + 0.05) / (Math.min(own, other) + 0.05);
      expect(ratio, String(byte)).toBeGreaterThanOrEqual(3);
    }
  });

  test('V60-A3: a stored grey rectangle keeps its colour', () => {
    const grey = { r: 0.8, g: 0.8, b: 0.8, a: 1 };
    const target = createEditor();
    const id = run(target, { type: 'createRectangle', frame, fill: grey });
    const text = serializeDocument(target.getSnapshot().document);
    const parsed = parseDocument(text);
    if (!parsed.ok) throw new Error('the document does not parse');
    expect(serializeDocument(parsed.document)).toBe(text);
    const again = createEditor({ document: parsed.document });
    expect(paints(again, id)).toEqual([grey]);
  });
});
