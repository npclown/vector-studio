import {
  overridePath,
  serializeDocument,
  type DocumentV8,
  type InstanceNodeV8,
  type NodeV8,
  type OverrideTypography,
  type TextNodeV8,
} from '@vector-studio/model';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Editor } from '../../packages/editor-core/src/index.js';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import type { Expansion } from '../../packages/editor-core/src/expansion.js';
import { visualBounds } from '../../packages/editor-core/src/visual-bounds.js';
import { exportPdf } from '../../packages/react/src/export-pdf.js';
import {
  expansionOf,
  loaded as read,
  SOURCES,
  withNodes,
  withProbe,
  type Place,
} from '../support/v124-layout.js';
import { editorOn, onStage } from '../support/v147-instances.js';
import { bound, doc, instance, ok, step, symbol, valid } from '../support/v147-numbers.js';
import { box, rect } from '../support/v78-layout-documents.js';
import {
  boundTo,
  button,
  HEAD,
  loaded,
  oracle,
  records,
  run,
  TALL,
} from '../support/v172-typography.js';

// V-172 contract (docs/plans/viz-v172-instance-text-style-overrides-contract.md), unit U1, A06:
// everything that reads an instance shows its texts in their typography (X5, X6).

const key = (...ids: string[]) => overridePath(ids);
const STYLES = [HEAD, TALL];
const drawn: unknown[][] = [];

/** A browser canvas for `exportPdf` that shows nothing and records what is drawn on it. */
const stubCanvas = () =>
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        const held: Record<string, unknown> = {
          filter: 'none',
          getImageData: (_x: number, _y: number, width: number, height: number) => ({
            width,
            height,
            data: new Uint8ClampedArray(width * height * 4),
          }),
        };
        return new Proxy(held, {
          get: (of, name: string) =>
            of[name] ?? ((...args: unknown[]) => void drawn.push([name, ...args])),
          set: (of, name: string, value) => {
            of[name] = value;
            drawn.push([`set ${name}`, value]);
            return true;
          },
        });
      }
    },
  );
async function pdfOf(editor: Editor) {
  drawn.length = 0;
  const blob = await exportPdf(editor, { ids: ['probe'] });
  const file = Buffer.from(await blob!.arrayBuffer()).toString('latin1');
  return { file, texts: JSON.stringify(drawn) };
}

/** `value` with the IDs of the oracle's copies as those of the component. */
const plain = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value ?? null), (_name, own: unknown) =>
    typeof own === 'string' ? own.replaceAll(/@\d+/gu, '') : own,
  );
const uncommented = (css: string) => css.replaceAll(/^ {2}\/\* Text style: .*\n/gmu, '');

const probeWith = (
  source: string,
  own: Record<string, OverrideTypography>,
  place: Place & { rotation?: number },
): DocumentV8 => {
  const { rotation = 0, ...rest } = place;
  const base = withProbe(SOURCES, source, [], rest);
  const probe = { ...base.nodes.probe, rotation, ...records(own) };
  return read({ ...withNodes(base, { probe }), textStyles: STYLES });
};

describe('V172-A06 every reader sees the typography', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('canvas, hits, bounds, SVG, PDF and CSS are those of the oracle', async () => {
    stubCanvas();
    const cases: [string, Record<string, OverrideTypography>][] = [
      ['stack', { label: { size: 32, letterSpacing: 0.2 } }],
      ['stack', { label: boundTo(HEAD) }],
      ['column', { para: boundTo(TALL) }],
      ['card', { [key('btn', 'SLabel')]: { family: 'Lora', weight: 700, lineHeight: 2 } }],
    ];
    const places = [{}, { sx: 2, sy: 2, flipY: true, rotation: -1.1 } as const];
    for (const [source, own] of cases) {
      for (const place of places) {
        const name = JSON.stringify([source, own, place]);
        const of = probeWith(source, own, place);
        const seen = onStage(editorOn(of));
        const other = onStage(editorOn(oracle(of, 'probe')));
        const [mine, wanted] = [seen, other].map(({ editor, renderer }) => {
          const scene = renderer.mirror.readRetainedScene()!;
          const now = doc(editor);
          const { x, y, width, height } = visualBounds(
            now,
            now.nodes.probe!,
            internalsOf(editor).expansions,
          );
          const hits = [];
          for (let column = 0; column < 14; column += 1) {
            for (let row = 0; row < 14; row += 1) {
              const point = {
                x: x + ((column + 0.5) * width) / 14,
                y: y + ((row + 0.5) * height) / 14,
              };
              hits.push(editor.query({ type: 'instanceLayerAt', id: 'probe', point }));
            }
          }
          return {
            scene: scene.nodes.filter(({ id }) => id.startsWith('probe')),
            bounds: { x, y, width, height },
            hits,
            svg: editor.query({ type: 'exportSvg', ids: ['probe'] }),
            css: uncommented(editor.query({ type: 'exportCss', ids: ['probe'] })!.text),
          };
        });
        expect(mine!.scene.length, name).toBeGreaterThan(3);
        expect(new Set(mine!.hits.map((hit) => JSON.stringify(hit))).size).toBeGreaterThan(1);
        expect(plain(mine), name).toEqual(plain(wanted));
        const pdf = await pdfOf(seen.editor);
        expect(pdf.texts).toContain('fillText');
        expect(pdf, name).toEqual(await pdfOf(other.editor));
      }
    }
  }, 30_000);

  it('the CSS of a detached text names the style in effect', () => {
    // The CSS of an instance is that of its box, so only a detached text has a rule.
    const css = (own: OverrideTypography) => {
      const of = loaded(button(records({ label: own })), STYLES);
      const editor = editorOn(of);
      step(editor, { type: 'detachInstances', ids: ['one'] });
      const ids = textsOf(editor, of).map(({ id }) => id);
      return editor.query({ type: 'exportCss', ids })!.text;
    };
    expect(css(boundTo(HEAD))).toContain('/* Text style: Head */');
    expect(css({ size: 30 })).toContain('font-size: 30px');
    expect(css({ size: 30 })).not.toContain('Text style');
  });
});

/** A button whose label has the style Tall, in a card, with records on both holders. */
const styled = (
  outer: OverrideTypography | null,
  inner: OverrideTypography | null,
  more: object = {},
  scale = 1,
) =>
  loaded(
    [
      ...button(
        {},
        {
          runs: [run('Label', { size: TALL.size })],
          lineHeight: TALL.lineHeight,
          lineHeightPx: TALL.lineHeightPx,
          bindings: { textStyle: { style: 'tall' } },
        },
      ),
      symbol('card', box(200, 0, 100, 40), ['btn']),
      instance(
        'btn',
        'card',
        'button',
        box(0, 0, 100, 40),
        inner === null ? {} : records({ label: inner }),
      ),
      instance('two', 'p1', 'card', box(200, 100, 100 * scale, 40 * scale), {
        ...(outer === null ? {} : records({ [key('btn', 'label')]: outer })),
        ...more,
      }),
    ],
    STYLES,
  );
const styleOf = (node: NodeV8) => node.bindings?.textStyle;
const label = (expansion: Expansion) =>
  expansion.nested.get('btn')!.nodes.get('label') as TextNodeV8;
const textsOf = (editor: Editor, before: DocumentV8) =>
  Object.values(doc(editor).nodes).filter(
    (node): node is TextNodeV8 => node.type === 'text' && !Object.hasOwn(before.nodes, node.id),
  );
const reads = (editor: Editor) => {
  const now = doc(editor);
  expect(valid(JSON.parse(serializeDocument(now)))).toEqual(now);
};
const look = (node: TextNodeV8) => {
  const { runs, letterSpacing, lineHeight, lineHeightPx, bindings } = node;
  return { runs, letterSpacing, lineHeight, lineHeightPx, bindings };
};

describe('V172-A06 the style of an expanded and of a detached text', () => {
  const cases: [string, OverrideTypography | null, OverrideTypography | null, string | null][] = [
    ['none', null, null, 'tall'],
    ['bound outside', boundTo(HEAD), null, 'head'],
    ['free outside a bound one', { size: 50 }, boundTo(HEAD), null],
    ['bound outside a free one', boundTo(HEAD), { size: 50 }, 'head'],
    ['bound inside', null, boundTo(HEAD), 'head'],
    ['free inside', null, { italic: true }, null],
  ];

  it('is that of the outermost record, or the component’s without one', () => {
    for (const [name, outer, inner, style] of cases) {
      const of = styled(outer, inner);
      const shown = label(expansionOf(of, undefined, 'two'));
      expect(styleOf(shown), name).toEqual(style === null ? undefined : { style });
      // Detached twice: the card first, then the button in it.
      const editor = editorOn(of);
      step(editor, { type: 'detachInstances', ids: ['two'] });
      reads(editor);
      const inside = (doc(editor).nodes.two as { children: string[] } & NodeV8).children[0]!;
      const node = doc(editor).nodes[inside]!;
      if (node.type === 'instance') {
        const { nodes } = expansionOf(doc(editor), undefined, inside);
        expect(look(nodes.get('label') as TextNodeV8), name).toEqual(look(shown));
        step(editor, { type: 'detachInstances', ids: [inside] });
        reads(editor);
      }
      const [detached] = textsOf(editor, of);
      expect(look(detached!), name).toEqual(look(shown));
    }
  });

  it('a layer without a record keeps its binding under words of another look', () => {
    const words = { textOverrides: { [key('btn', 'label')]: { runs: [run('X', { size: 9 })] } } };
    const shown = label(expansionOf(styled(null, null, words), undefined, 'two'));
    expect(shown.runs).toEqual([run('X', { size: 9 })]);
    expect(styleOf(shown)).toEqual({ style: 'tall' });
  });

  it('an instance of twice the size detaches to twice the sizes, without the style', () => {
    const of = styled(boundTo(HEAD), null, {}, 2);
    const editor = editorOn(of);
    step(editor, { type: 'detachInstances', ids: ['two'] });
    reads(editor);
    const [inside] = (doc(editor).nodes.two as { children: string[] } & NodeV8).children;
    if (doc(editor).nodes[inside!]!.type === 'instance') {
      step(editor, { type: 'detachInstances', ids: [inside!] });
      reads(editor);
    }
    const [node] = textsOf(editor, of);
    expect(node!.runs[0]).toMatchObject({ family: 'Lora', size: 60, weight: 700 });
    expect(node!.bindings).toBeUndefined();
  });

  it('a detached text has no font size variable under a size', () => {
    const variables = {
      modes: [{ id: 'm', name: 'M' }],
      mode: 'm',
      items: [{ id: 'type', name: 'type', type: 'number', values: { m: 20 } }],
    };
    const detached = (own: OverrideTypography) => {
      const of = loaded(
        button(records({ label: own }), bound({ fontSize: 'type' })),
        [],
        variables,
      );
      const editor = editorOn(of);
      step(editor, { type: 'detachInstances', ids: ['one'] });
      reads(editor);
      return textsOf(editor, of)[0]!;
    };
    // The size equals the variable's: only the record says that it is one of its own.
    expect(detached({ size: 20 }).bindings).toBeUndefined();
    expect(detached({ italic: true }).bindings).toEqual({ fontSize: { variable: 'type' } });
  });

  it('a detached paste gives the look as well', () => {
    const of = loaded(
      [...button(records({ label: boundTo(HEAD) })), rect('dot', 'p1', box(300, 0, 5, 5))],
      STYLES,
    );
    const editor = editorOn(of);
    ok(editor, { type: 'copy', ids: ['one'] });
    ok(editor, { type: 'deleteNodes', ids: ['one', 'button'] });
    const before = doc(editor);
    step(editor, { type: 'paste' });
    reads(editor);
    const texts = textsOf(editor, before);
    const instances = Object.values(doc(editor).nodes).filter(
      (node): node is InstanceNodeV8 => node.type === 'instance',
    );
    const shown =
      texts.length > 0
        ? texts[0]!
        : (expansionOf(doc(editor), undefined, instances[0]!.id).nodes.values().next()
            .value as TextNodeV8);
    expect(shown.runs[0]).toMatchObject({ family: 'Lora', size: 30, weight: 700, italic: true });
    expect(shown.lineHeight).toBe(1.5);
  });
});
