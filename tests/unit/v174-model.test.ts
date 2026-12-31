import {
  FORMAT_REVISION,
  MAX_TREE_DEPTH,
  parseDocument,
  serializeDocument,
  type DocumentV8,
} from '@vector-studio/model';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REVISION_RULES, requiredRevision } from '../../packages/model/src/format-revision.js';
import { parseDocumentAt } from '../../packages/model/src/parse.js';
import { documentOf, editorOn, ok, symbol } from '../support/v122-nested.js';
import { box, fill, shadow, stroke } from '../support/v129-documents.js';
import { documentWith, frame, plainDocument, rect, type Spec } from '../support/v153-colours.js';
import { PLACES, placesDocument, refusal, section } from '../support/v174-sections.js';

// V-174 contract (docs/plans/viz-v174-sections-contract.md), unit U1: the node and where it sits
// (A01), and its format revision (A02).

const KEYS = [
  ...['id', 'name', 'parent', 'frame', 'rotation', 'constraints', 'opacity', 'visible', 'type'],
  ...['children', 'fills', 'stroke', 'moreStrokes', 'blendMode', 'effects', 'locked'],
  ...['exportSettings', 'bindings'],
];
const FULL = {
  ...box(5, 6, 200, 100),
  constraints: { horizontal: 'end', vertical: 'scale' },
  fills: [fill(0.5), { ...fill(1), paint: { r: 1, g: 0, b: 0, a: 1 } }],
  stroke: stroke(2, { align: 'inside' }),
  moreStrokes: [stroke(3)],
  locked: true,
  exportSettings: [{ format: 'svg' }],
  bindings: { fill: { style: 'brand' } },
};
const bad = (more: object) => refusal(plainDocument({ area: section({}, more) }));
const under = (spec: (inner: Record<string, Spec>) => Spec) =>
  refusal(plainDocument({ up: spec({ area: section({}) }) }));

/** The answer to a paste of `document`'s `root` after `change` edited the fragment. */
function pasted(document: DocumentV8, root: string, change: (value: Loose) => void = () => {}) {
  const from = editorOn(document);
  ok(from, { type: 'copy', ids: [root] });
  const copied = from.query({ type: 'clipboard' })!;
  const cut = copied.indexOf('\n');
  const value = JSON.parse(copied.slice(cut)) as Loose;
  change(value);
  const into = editorOn(documentWith({}));
  const result = into.execute({
    type: 'paste',
    text: `${copied.slice(0, cut)}\n${JSON.stringify(value)}`,
  });
  return result.ok ? documentOf(into) : [result.code, result.path];
}
type Loose = { schemaVersion: number; nodes: Record<string, Record<string, unknown>> };

describe('V174-A01 the node (S1)', () => {
  it('round-trips with every key, empty and nested three deep, in key order', () => {
    const document = documentWith({
      area: section({ mid: section({ low: section({}, FULL) }, FULL) }, FULL),
      bare: section({}),
    });
    const text = serializeDocument(document);
    const written = JSON.parse(text) as DocumentV8;
    for (const id of ['area', 'mid', 'low']) {
      expect(Object.keys(written.nodes[id]!), id).toEqual(KEYS);
      expect(written.nodes[id]!.constraints).toEqual(FULL.constraints);
    }
    expect(Object.keys(written.nodes.bare!)).toEqual(
      KEYS.filter((key) => !['moreStrokes', 'locked', 'exportSettings', 'bindings'].includes(key)),
    );
    const again = parseDocument(text);
    expect(again.ok && again.document).toEqual(document);
    expect(again.ok && serializeDocument(again.document)).toBe(text);
  });

  it('refuses every other value and key at its path', () => {
    const effect = [shadow()];
    const grid = { type: 'grid', size: 8, color: { r: 0, g: 0, b: 0, a: 1 }, visible: true };
    const cases: [object, string][] = [
      [{ rotation: 0.1 }, '/rotation'],
      [{ opacity: 0.5 }, '/opacity'],
      [{ blendMode: 'normal' }, '/blendMode'],
      [{ blendMode: 'multiply' }, '/blendMode'],
      [{ effects: effect }, '/effects'],
      [{ cornerRadii: [1, 1, 1, 1] }, '/cornerRadii'],
      [{ cornerSmoothing: 0.5 }, '/cornerSmoothing'],
      [{ layout: {} }, '/layout'],
      [{ autoLayout: {} }, '/autoLayout'],
      [{ layoutSizing: { horizontal: 'fixed', vertical: 'fixed' } }, '/layoutSizing'],
      [{ clipContent: false }, '/clipContent'],
      [{ layoutGrids: [grid] }, '/layoutGrids'],
      [{ variableMode: 'dark' }, '/variableMode'],
      [{ aspectLock: true }, '/aspectLock'],
      [{ propertyRefs: {} }, '/propertyRefs'],
      [{ bindings: { cornerRadius: { variable: 'see' } } }, '/bindings/cornerRadius'],
      [{ bindings: { opacity: { variable: 'see' } } }, '/bindings/opacity'],
      [{ bindings: { width: { variable: 'see' } } }, '/bindings/width'],
      [{ ...box(0, 0, -1, 5) }, '/frame/width'],
    ];
    for (const [more, at] of cases) {
      expect(bad(more), JSON.stringify(more)).toEqual([
        'document.invalid-field',
        `/nodes/area${at}`,
      ]);
    }
  });

  it('sits on a page or in a section only (S2)', () => {
    const at = ['document.invalid-field', '/nodes/area/parent'];
    expect(under((inner) => frame(inner))).toEqual(at);
    expect(under((inner) => ({ type: 'group', children: inner }))).toEqual(at);
    expect(under((inner) => symbol(inner, { fills: [], stroke: null }))).toEqual(at);
    const source = { m: { type: 'path', path: { verbs: ['move'], points: [0, 0] } } };
    const masked = under((inner) => ({ type: 'maskGroup', children: { ...source, ...inner } }));
    expect(masked?.[0]).toBe('document.invalid-field');
    expect(
      under((inner) => ({
        type: 'maskGroup',
        children: {
          m: {
            type: 'path',
            path: { verbs: ['move', 'line'], points: [0, 0, 1, 1], fillRule: 'nonzero' },
          },
          ...inner,
        },
      })),
    ).toEqual(at);
    expect(under((inner) => section(inner))).toBeNull();
  });

  it('is an unknown type below schema 8', () => {
    const { id, pages, nodes } = JSON.parse(
      serializeDocument(documentWith({ area: section({}) })),
    ) as DocumentV8;
    const text = JSON.stringify({ schemaVersion: 7, id, pages, nodes });
    const read = parseDocument(text);
    expect(read.ok ? null : [read.code, read.path]).toEqual([
      'document.invalid-field',
      '/nodes/area/type',
    ]);
    const old = pasted(placesDocument(), 'outer', (value) => {
      value.schemaVersion = 7;
    });
    expect((old as string[])[0]).toBe('document.invalid-field');
    expect((old as string[])[1]).toMatch(/^\/nodes\/[^/]+\/type$/u);
  });

  it('counts as one level of depth', () => {
    const deep = (levels: number) => {
      let held: Record<string, Spec> = { dot: rect() };
      for (let at = 0; at < levels; at += 1) held = { [`s${at}`]: section(held) };
      return refusal(plainDocument(held));
    };
    expect(deep(MAX_TREE_DEPTH)).toBeNull();
    expect(deep(MAX_TREE_DEPTH + 1)).toEqual(['document.invalid-field', '/nodes/dot/parent']);
  });

  it('is read in a fragment as a root and in a section, and refused under a frame', () => {
    const read = pasted(placesDocument(), 'outer') as DocumentV8;
    const types = Object.values(read.nodes).map(({ type }) => type);
    expect(types.filter((type) => type === 'section')).toHaveLength(2);
    const refused = pasted(documentWith({ up: frame({ area: frame({}) }) }), 'up', (value) => {
      const [key, node] = Object.entries(value.nodes).find(([, { name }]) => name === 'area')!;
      const { layoutGrids: _grids, ...rest } = node;
      void _grids;
      value.nodes[key] = { ...rest, type: 'section' };
    }) as string[];
    expect(refused[0]).toBe('editor.invalid-clipboard');
    expect(refused[1]).toMatch(/^\/nodes\/[^/]+\/parent$/u);
  });
});

describe('V174-A02 format revision 29 (S4)', () => {
  const holds = documentWith({ area: section({}) });
  const plain = documentWith({ card: frame({ dot: rect() }) });

  it('is written with a section, and not without one', () => {
    expect(FORMAT_REVISION).toBeGreaterThanOrEqual(29);
    expect(JSON.parse(serializeDocument(holds))).toMatchObject({ formatRevision: 29 });
    const { area: _area, ...others } = { ...holds.nodes, ...plain.nodes };
    void _area;
    const rules = REVISION_RULES.filter(({ revision }) => revision !== 29);
    expect(requiredRevision(plain)).toBe(requiredRevision(plain, rules));
    // The clipboard's holder has no pages.
    expect(requiredRevision({ ...holds, pages: [] })).toBe(29);
    expect(requiredRevision({ ...holds, pages: [], nodes: others })).toBeLessThan(29);
  });

  it('keeps a newer document as such in a build before it and after it', () => {
    const newer = ['document.newer-version', '/formatRevision'];
    const text = serializeDocument(holds);
    const before = parseDocumentAt(text, 28);
    expect(before.ok ? null : [before.code, before.path]).toEqual(newer);
    const later = parseDocument(
      text.replace(/"formatRevision":\s*29/u, `"formatRevision":${FORMAT_REVISION + 1}`),
    );
    expect(later.ok ? null : [later.code, later.path]).toEqual(newer);
  });

  it('leaves the committed documents without a section byte for byte', () => {
    const root = path.resolve(import.meta.dirname, '../fixtures');
    const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((file) =>
      file.endsWith('.json'),
    );
    let same = 0;
    for (const file of files) {
      const text = readFileSync(path.join(root, file), 'utf8');
      const read = parseDocument(text);
      if (!read.ok) continue;
      const once = serializeDocument(read.document);
      expect(once, file).not.toContain('"formatRevision":29');
      if (once.trimEnd() === text.trimEnd()) same += 1;
    }
    expect(same).toBeGreaterThan(3);
  });

  it('knows the fixture of the other tests', () => {
    expect(refusal(plainDocument(PLACES()))).toBeNull();
  });
});
