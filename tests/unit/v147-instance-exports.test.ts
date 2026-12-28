import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Editor } from '../../packages/editor-core/src/index.js';
import { exportPng } from '../../packages/react/src/export-image.js';
import { exportPdf } from '../../packages/react/src/export-pdf.js';
import { autoLayout, box, frame, rect, sizing, text } from '../support/v78-layout-documents.js';
import { editorOn, settled, stageOf } from '../support/v147-instances.js';
import {
  bound,
  comfy,
  doc,
  instance,
  numberOf,
  ok,
  raw,
  symbol,
  variables,
} from '../support/v147-numbers.js';

// V-147 contract (docs/plans/viz-v147-variables-sizes-text-contract.md), unit U3, V147-A11: the
// exports of an instance in another mode than its component stores show the laid-out result of X1.
// `settled` holds the instance to that result, and a detached instance is a frame that stores it.

const TABLES = variables([
  numberOf('space', 4, 16),
  numberOf('side', 40, 80),
  numberOf('type', 10, 20),
  { ...numberOf('label', 'ab', 'abcdef'), type: 'string' },
  { ...numberOf('shown', true, false), type: 'boolean' },
]);
const colour = (r: number, g: number, b: number) => ({ r, g, b, a: 1 });
const nodes = (mode: { variableMode?: string }) => [
  symbol('btn', box(0, 0, 74, 14), ['icon', 'word', 'bar'], {
    autoLayout: autoLayout({ gap: 4, padding: [2, 2, 2, 4] }),
    layoutSizing: sizing('hug', 'hug'),
    ...bound({ gap: 'space', paddingLeft: 'space' }),
  }),
  rect('icon', 'btn', box(4, 2, 10, 10), {
    fill: colour(1, 0, 0),
    ...bound({ visible: 'shown' }),
  }),
  {
    ...text('word', 'btn', box(18, 2, 10, 10), 'ab', {
      runs: [{ text: 'ab', family: 'Inter', size: 10, color: colour(0, 0, 0) }],
    }),
    ...bound({ fontSize: 'type', characters: 'label' }),
  },
  rect('bar', 'btn', box(32, 2, 40, 10), { fill: colour(0, 1, 0), ...bound({ width: 'side' }) }),
  frame('f', 'p1', box(500, 0, 400, 400), ['i'], mode),
  instance('i', 'f', 'btn', mode === comfy ? box(10, 10, 174, 24) : box(10, 10, 74, 14), {
    layoutSizing: sizing('hug', 'hug'),
  }),
];

/** A canvas that records what is drawn on it. */
function recordCanvas(): unknown[][] {
  const calls: unknown[][] = [];
  // Every pixel is painted, so the PDF keeps its picture of the words.
  const getImageData = (_x: number, _y: number, width: number, height: number) => ({
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4).fill(255),
  });
  vi.stubGlobal(
    'Path2D',
    class {
      constructor() {
        return new Proxy(this, {
          get:
            (_of, name) =>
            (...args: unknown[]) =>
              void calls.push([`path ${String(name)}`, ...args]),
        });
      }
    },
  );
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      constructor(...size: number[]) {
        calls.push(['canvas', ...size]);
      }
      getContext() {
        return new Proxy<Record<string, unknown>>(
          { filter: 'none', getImageData },
          {
            get: (of, name: string) =>
              of[name] ??
              ((...args: unknown[]) =>
                void calls.push([name, ...args.filter((arg) => typeof arg !== 'object')])),
            set: (of, name: string, value) => {
              of[name] = value;
              calls.push([`set ${name}`, value]);
              return true;
            },
          },
        );
      }
      convertToBlob() {
        return Promise.resolve(new Blob(['png']));
      }
    },
  );
  return calls;
}
afterEach(() => vi.unstubAllGlobals());

const EXPORTS = {
  PNG: async (target: Editor) => {
    const calls = recordCanvas();
    expect(await exportPng(target, { ids: ['i'] })).toBeInstanceOf(Blob);
    expect(calls.length).toBeGreaterThan(10);
    return JSON.stringify(calls);
  },
  SVG: (target: Editor) =>
    Promise.resolve(
      target.query({ type: 'exportSvg', ids: ['i'] })!.replaceAll(/ id="[^"]+"/g, ''),
    ),
  PDF: async (target: Editor) => {
    // The words are a picture in the file, drawn on a canvas first.
    const calls = recordCanvas();
    const blob = await exportPdf(target, { ids: ['i'] });
    return JSON.stringify([Buffer.from(await blob!.arrayBuffer()).toString('latin1'), calls]);
  },
} as const;

describe('V147-A11 exports of an instance in another mode', () => {
  it.each(Object.keys(EXPORTS) as (keyof typeof EXPORTS)[])('%s', async (kind) => {
    const stage = stageOf(nodes(comfy), TABLES);
    settled(stage, 'load');
    const { editor } = stage;
    const shown = await EXPORTS[kind](editor);
    const stored = await EXPORTS[kind](editorOn(raw(nodes({}), TABLES)));
    expect(shown).not.toBe(stored);
    ok(editor, { type: 'detachInstances', ids: ['i'] });
    const { children } = doc(editor).nodes.i as unknown as { children: string[] };
    const boxes = children.map((id) => Object.values(doc(editor).nodes[id]!.frame));
    expect(boxes.slice(1)).toEqual([
      [16, 2, 60, 20],
      [92, 2, 80, 10],
    ]);
    expect(await EXPORTS[kind](editor)).toBe(shown);
  });

  it('the SVG has the size, the words and the bar of the mode, and no icon', async () => {
    const { editor } = stageOf(nodes(comfy), TABLES);
    const svg = await EXPORTS.SVG(editor);
    expect(svg).toMatch(/<svg [^>]*width="174" height="24"/);
    expect(svg.replaceAll(/<[^>]+>/g, '').trim()).toBe('abcdef');
    expect(svg).toContain('font-size="20"');
    expect(svg).not.toContain('#ff0000');
  });
});
