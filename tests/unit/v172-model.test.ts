import {
  FORMAT_REVISION,
  migrateV7toV8,
  overridePath,
  parseDocument,
  serializeDocument,
  validateDocument,
  validateNode,
  type DocumentV7,
  type DocumentV8,
  type InstanceNodeV8,
} from '@vector-studio/model';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REVISION_RULES, requiredRevision } from '../../packages/model/src/format-revision.js';
import { parseDocumentAt } from '../../packages/model/src/parse.js';
import { createCounterIdSource, createEditor } from '../../packages/editor-core/src/index.js';
import { instance, refusal, symbol } from '../support/v147-numbers.js';
import { box, rect, text } from '../support/v78-layout-documents.js';
import {
  boundTo,
  button,
  document,
  HEAD,
  loaded,
  records,
  TALL,
} from '../support/v172-typography.js';

// V-172 contract (docs/plans/viz-v172-instance-text-style-overrides-contract.md), unit U1: the
// format of an override's `typography` (A01) and its revision (A02).

const ALL = {
  family: 'Lora',
  size: 24,
  weight: 400,
  italic: false,
  letterSpacing: 0.2,
  lineHeight: 1.4,
  lineHeightPx: 30,
};
const GONE = overridePath(['btn', 'gone']);
const at = (key: string, more = '') => `/nodes/one/overrides/${key}/typography${more}`;
const refused = (typography: unknown, styles = [HEAD, TALL], key = 'label') =>
  refusal(document(button(records({ [key]: typography as object })), styles));
const invalid = (where: string) => ['document.invalid-field', where];
const overridesOf = (of: DocumentV8, id = 'one') => (of.nodes[id] as InstanceNodeV8).overrides!;

/** A card with a title and a button, and an instance `two` of it with `more`. */
const card = (more: object, inner: object = {}) => [
  ...button(),
  symbol('card', box(200, 0, 100, 80), ['title', 'btn']),
  text('title', 'card', box(0, 0, 50, 20), 'Title'),
  instance('btn', 'card', 'button', box(0, 40, 100, 40), inner),
  instance('two', 'p1', 'card', box(200, 100, 100, 80), more),
];

/** The code and path at which a paste of `one` with `typography` is refused, or null. */
function pasted(typography: object, key = 'label') {
  const nodes = [
    ...button(records({ label: { size: 24 } })),
    rect('dot', 'button', box(0, 0, 5, 5)),
  ];
  (nodes[0] as { children?: unknown }).children = ['label', 'dot'];
  const editor = () => createEditor({ document: loaded(nodes), ids: createCounterIdSource('n') });
  const from = editor();
  from.execute({ type: 'copy', ids: ['one'] });
  const copied = from.query({ type: 'clipboard' }) as string;
  const [marker, body] = [
    copied.slice(0, copied.indexOf('\n')),
    copied.slice(copied.indexOf('\n')),
  ];
  const value = JSON.parse(body) as { nodes: Record<string, { overrides: unknown }> };
  value.nodes.one!.overrides = { [key]: { typography } };
  const result = editor().execute({
    type: 'paste',
    text: `${marker}\n${JSON.stringify(value)}`,
  });
  return result.ok ? null : [result.code, result.path];
}

describe('V172-A01 the key `typography`', () => {
  it('round-trips with each key alone and with all, last in its override and in key order', () => {
    const values: object[] = [
      ...Object.entries(ALL).map(([key, value]) => ({ [key]: value })),
      ALL,
      boundTo(HEAD),
      boundTo(TALL),
    ];
    for (const value of values) {
      const backwards = Object.fromEntries(Object.entries(value).reverse());
      const more = { overrides: { label: { typography: backwards, opacity: 0.5 } } };
      const read = loaded(button(more), [HEAD, TALL]);
      const written = serializeDocument(read);
      const own = overridesOf(JSON.parse(written) as DocumentV8).label!;
      expect(Object.keys(own)).toEqual(['opacity', 'typography']);
      expect(JSON.stringify(own.typography)).toBe(JSON.stringify(value));
      const again = parseDocument(written);
      expect(again.ok && again.document).toEqual(read);
      expect(again.ok && serializeDocument(again.document)).toBe(written);
    }
  });

  it('stands as the only key, and under a path key that names nothing', () => {
    const read = loaded(card(records({ [GONE]: { size: 24 }, title: { italic: false } })));
    expect(overridesOf(read, 'two')).toEqual({
      title: { typography: { italic: false } },
      [GONE]: { typography: { size: 24 } },
    });
  });

  it('refuses a bad value at its place, in a document and in a fragment', () => {
    const bad: [unknown, string][] = [
      [{}, ''],
      [null, ''],
      [[], ''],
      [{ size: 24, color: 1 }, '/color'],
      [{ underline: true }, '/underline'],
      [{ size: 0 }, '/size'],
      [{ size: 4097 }, '/size'],
      [{ weight: 450 }, '/weight'],
      [{ italic: 1 }, '/italic'],
      [{ letterSpacing: 11 }, '/letterSpacing'],
      [{ lineHeight: 0 }, '/lineHeight'],
      [{ lineHeightPx: 0 }, '/lineHeightPx'],
      [{ family: 3 }, '/family'],
      [{ ...boundTo(HEAD), style: '' }, '/style'],
      [{ ...boundTo(HEAD), style: null }, '/style'],
    ];
    for (const [value, where] of bad) {
      const what = JSON.stringify(value);
      expect(refused(value), what).toEqual(invalid(at('label', where)));
      expect(pasted(value as object), what).toEqual(invalid(at('label', where)));
    }
  });

  it('a record with a style holds the six values, everywhere', () => {
    for (const key of ['family', 'size', 'weight', 'italic', 'letterSpacing', 'lineHeight']) {
      const { [key]: _gone, ...rest } = boundTo(HEAD) as Record<string, unknown>;
      void _gone;
      expect(refused(rest), key).toEqual(invalid(at('label', '/style')));
      expect(pasted(rest), key).toEqual(invalid(at('label', '/style')));
      const node = instance('one', 'p1', 'button', box(0, 0, 9, 9), records({ label: rest }));
      const result = validateNode({ ...node, blendMode: 'passThrough' });
      expect(result.ok ? null : result.path, key).toBe('/overrides/label/typography/style');
    }
  });

  it('a document needs the style and its values; a fragment does not', () => {
    const path = at('label', '/style');
    const { lineHeightPx: _px, ...bare } = boundTo(TALL);
    void _px;
    const others: object[] = [
      { ...boundTo(HEAD), family: 'Inter' },
      { ...boundTo(HEAD), size: 31 },
      { ...boundTo(HEAD), weight: 400 },
      { ...boundTo(HEAD), italic: false },
      { ...boundTo(HEAD), letterSpacing: 0 },
      { ...boundTo(HEAD), lineHeight: 1 },
      { ...boundTo(HEAD), lineHeightPx: 40 },
      bare,
    ];
    for (const other of others) {
      expect(refused(other), JSON.stringify(other)).toEqual(invalid(path));
      expect(pasted(other)).toBeNull();
    }
    const lone = { ...boundTo(HEAD), style: 'gone' };
    expect(refused(lone)).toEqual(['document.dangling-reference', path]);
    expect(refused(boundTo(HEAD), [])).toEqual(['document.dangling-reference', path]);
    expect(pasted(lone)).toBeNull();
    // A style of another kind is no text style.
    const paint = { id: 'head', name: 'Red', paint: { r: 1, g: 0, b: 0, a: 1 } };
    const value = { ...document(button(records({ label: boundTo(HEAD) }))), colorStyles: [paint] };
    expect(refusal(value)).toEqual(['document.dangling-reference', path]);
    // Under a path key that names nothing, too.
    for (const [value, code] of [
      [lone, 'document.dangling-reference'],
      [others[0]!, 'document.invalid-field'],
    ] as const) {
      expect(refusal(document(card(records({ [GONE]: value })), [HEAD]))).toEqual([
        code,
        `/nodes/two/overrides/${GONE}/typography/style`,
      ]);
    }
  });

  it('applies to a text only', () => {
    const nodes = [
      symbol('button', box(0, 0, 100, 40), ['label', 'dot']),
      text('label', 'button', box(10, 10, 50, 20), 'Label'),
      rect('dot', 'button', box(0, 0, 5, 5)),
    ];
    for (const key of ['dot', 'button']) {
      const one = instance(
        'one',
        'p1',
        'button',
        box(0, 100, 100, 40),
        records({ [key]: { size: 9 } }),
      );
      expect(refusal(document([...nodes, one])), key).toEqual(invalid(at(key)));
      expect(pasted({ size: 9 }, key), key).toEqual(['editor.invalid-clipboard', at(key)]);
    }
  });

  it('is an unknown key of an older schema version', () => {
    const read = (more: object) => {
      const old = { ...document(button(more)), schemaVersion: 7 };
      const result = migrateV7toV8(old as unknown as DocumentV7);
      return result.ok ? null : [result.code, result.path];
    };
    expect(read({})).toBeNull();
    expect(read(records({ label: { size: 9 } }))).toEqual(invalid('/nodes/one/overrides'));
  });

  it('leaves committed documents byte for byte', () => {
    for (const file of ['v122/three-levels.json', 'v122/styled-levels.json', 'v124/sources.json']) {
      const own = readFileSync(path.resolve(import.meta.dirname, '../fixtures', file), 'utf8');
      const read = parseDocument(own);
      if (!read.ok) throw new Error(`${file}: ${read.code} ${read.path}`);
      expect(JSON.parse(serializeDocument(read.document)), file).toEqual(JSON.parse(own));
      if (file.startsWith('v122')) expect(serializeDocument(read.document), file).toBe(own);
    }
  });
});

describe('V172-A02 the format revision', () => {
  const rule = REVISION_RULES.find(({ item }) => item.startsWith('V-172'))!;
  const stamp = (of: DocumentV8) =>
    (JSON.parse(serializeDocument(of)) as { formatRevision?: number }).formatRevision;

  it('is written with the key alone', () => {
    expect(rule.revision).toBe(28);
    expect(FORMAT_REVISION).toBeGreaterThanOrEqual(rule.revision);
    expect(stamp(loaded(button({ overrides: { label: { opacity: 0.5 } } })))).toBeUndefined();
    const own = loaded(button(records({ label: { size: 9 } })));
    expect(stamp(own)).toBe(28);
    expect(stamp(loaded(card({}, records({ label: { size: 9 } }))))).toBe(28);
    // The clipboard's holder has no pages.
    expect(requiredRevision({ ...own, pages: [] })).toBe(28);
  });

  it('a build before it answers that the document is newer', () => {
    const own = serializeDocument(loaded(button(records({ label: { size: 9 } }))));
    expect(parseDocumentAt(own, 27)).toMatchObject({ ok: false, code: 'document.newer-version' });
    expect(parseDocumentAt(own, 28)).toMatchObject({ ok: true });
    const next = own.replace('"formatRevision": 28', `"formatRevision": ${FORMAT_REVISION + 1}`);
    expect(next).not.toBe(own);
    expect(parseDocument(next)).toMatchObject({ ok: false, code: 'document.newer-version' });
    expect(validateDocument({ ...document(button()), formatRevision: 28 }).ok).toBe(true);
  });
});
