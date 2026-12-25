import {
  FORMAT_REVISION,
  MAX_TEXT_LENGTH,
  parseDocument,
  parseEnvelope,
  serializeDocument,
  serializeEnvelope,
  type DocumentV8,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { REVISION_RULES, requiredRevision } from '../../packages/model/src/format-revision.js';
import { parseDocumentAt } from '../../packages/model/src/parse.js';
import { build, fixtureText, symbol } from '../support/v122-nested.js';
import { base, BUTTON, property } from '../support/v122-properties.js';

// V-122 unit U5 (docs/plans/viz-v122-nested-instances-component-properties-contract.md, sections 6
// and 8): component properties in a document (V122-A22).

const failure = (text: string) => {
  const result = parseDocument(text);
  return result.ok ? null : [result.code, result.path];
};
const read = (value: unknown): DocumentV8 => {
  const result = parseDocument(JSON.stringify(value));
  if (!result.ok) throw new Error(`${result.code} ${result.path}`);
  return result.document;
};
const VALUES = { b: false, s: { symbol: 'star' }, t: 'Stop' };
const valued = base({
  one: { properties: VALUES },
  big: { overrides: { btn: { opacity: 0.5, symbol: 'button', properties: VALUES } } },
});

describe('V122-A22 component properties in a document (V122-P1 to P3)', () => {
  it.each([
    ['property-too-many', '/nodes/button/properties'],
    ['property-list-shape', '/nodes/button/properties'],
    ['property-id-empty', '/nodes/button/properties/0/id'],
    ['property-id-long', '/nodes/button/properties/0/id'],
    ['property-id-control', '/nodes/button/properties/0/id'],
    ['property-name-empty', '/nodes/button/properties/0/name'],
    ['property-name-long', '/nodes/button/properties/0/name'],
    ['property-name-control', '/nodes/button/properties/0/name'],
    ['property-name-surrogate', '/nodes/button/properties/0/name'],
    ['property-type', '/nodes/button/properties/0/type'],
    ['property-extra-key', '/nodes/button/properties/0/value'],
    ['property-same-id', '/nodes/button/properties/1'],
    ['property-same-name', '/nodes/button/properties/1'],
    ['property-variant-name', '/nodes/chips/properties/1'],
    ['property-on-variant', '/nodes/chipS/properties'],
    ['property-on-frame-layer', '/nodes/dot/properties'],
    ['ref-outside', '/nodes/one/propertyRefs'],
    ['ref-on-symbol', '/nodes/button/propertyRefs'],
    ['ref-on-set', '/nodes/chips/propertyRefs'],
    ['ref-text-on-shape', '/nodes/dot/propertyRefs/text'],
    ['ref-symbol-on-text', '/nodes/label/propertyRefs/symbol'],
    ['ref-unknown-field', '/nodes/label/propertyRefs/opacity'],
    ['ref-value', '/nodes/label/propertyRefs/text'],
    ['ref-empty', '/nodes/label/propertyRefs/text'],
    ['ref-long', '/nodes/label/propertyRefs/text'],
    ['ref-shape', '/nodes/label/propertyRefs'],
    ['value-key-empty', '/nodes/one/properties/'],
    ['value-key-control', '/nodes/one/properties/a\u0007'],
    ['value-shape', '/nodes/one/properties'],
    ['value-surrogate', '/nodes/one/properties/t'],
    ['value-number', '/nodes/one/properties/b'],
    ['value-symbol-shape', '/nodes/one/properties/s/more'],
    ['value-in-override', '/nodes/big/overrides/btn/properties/t'],
    ['value-on-shape-layer', '/nodes/one/overrides/label/properties'],
    ['value-dangling', '/nodes/one/properties/s', 'document.dangling-reference'],
    [
      'value-override-dangling',
      '/nodes/big/overrides/btn/properties/s',
      'document.dangling-reference',
    ],
    [
      'value-path-dangling',
      '/nodes/big/overrides/btn\u0000ico/properties/s',
      'document.dangling-reference',
    ],
    ['value-not-a-symbol', '/nodes/one/properties/s', 'document.invalid-symbol'],
    ['value-set', '/nodes/one/properties/s', 'document.invalid-symbol'],
    ['value-cycle', '/nodes/ico/properties/q', 'document.symbol-cycle'],
  ])('refuses %s', (name, at, code = 'document.invalid-field') => {
    expect(failure(fixtureText(`malformed/${name}.json`))).toEqual([code, at]);
  });

  it('comes back byte for byte from the serializer and the envelope, new keys last', () => {
    const text = serializeDocument(read(valued));
    expect(serializeDocument(read(JSON.parse(text)))).toBe(text);
    const envelope = serializeEnvelope({ document: read(valued), lastOpenPageId: 'page-1' });
    const back = parseEnvelope(envelope);
    expect(back.ok && serializeEnvelope(back.envelope)).toBe(envelope);
    const nodes = (JSON.parse(text) as DocumentV8).nodes as Record<string, object>;
    for (const id of ['button', 'chips', 'one'])
      expect(Object.keys(nodes[id]!).at(-1)).toBe('properties');
    expect(Object.keys(nodes.ico!).at(-1)).toBe('propertyRefs');
    const { overrides } = nodes.big as { overrides: Record<string, object> };
    expect(Object.keys(overrides.btn!)).toEqual(['opacity', 'symbol', 'properties']);
  });

  it('refuses a text past the length of a run', () => {
    const long = (length: number) =>
      failure(JSON.stringify(base({ one: { properties: { t: 'a'.repeat(length) } } })));
    expect(long(MAX_TEXT_LENGTH)).toBeNull();
    expect(long(MAX_TEXT_LENGTH + 1)).toEqual([
      'document.invalid-field',
      '/nodes/one/properties/t',
    ]);
  });

  it('writes values in code unit order and no empty list, references or values', () => {
    const nodes = read(
      base({
        one: { properties: { t: 'a', b: true, B: 'c' } },
        two: { properties: {} },
        star: { properties: [] },
        dot2: { propertyRefs: {} },
        big: { overrides: { btn: { properties: {} } } },
      }),
    ).nodes as Record<string, Record<string, unknown>>;
    expect(Object.keys(nodes.one!.properties as object)).toEqual(['B', 'b', 't']);
    expect(nodes.two).not.toHaveProperty('properties');
    expect(nodes.star).not.toHaveProperty('properties');
    expect(nodes.dot2).not.toHaveProperty('propertyRefs');
    expect(nodes.big).not.toHaveProperty('overrides');
  });

  it('takes 64 properties, IDs and names of 64 units, and the same ID in two components', () => {
    const list = Array.from({ length: 64 }, (_, i) =>
      property(`${i}`.padEnd(64, 'i'), `${i}`.padEnd(64, 'n')),
    );
    expect(() =>
      read(base({ button: { properties: list }, star: { properties: list } })),
    ).not.toThrow();
  });

  it('loads references and values that name no property, or one of another type', () => {
    const document = base({
      dot: { propertyRefs: { visible: 'zz' } },
      label: { propertyRefs: { text: 'b', visible: 't' } },
      one: { properties: { zz: 'a', t: true, b: 'text', s: 'icon' } },
    });
    expect(JSON.parse(serializeDocument(read(document)))).toMatchObject({
      nodes: { one: { properties: { zz: 'a', t: true, b: 'text', s: 'icon' } } },
    });
  });

  it('keeps an ID that names an own key of every object', () => {
    const text = JSON.stringify(
      base({ button: { properties: [property('__proto__', 'P')] } }),
    ).replace('"id":"one"', '"properties":{"__proto__":false},"id":"one"');
    const result = parseDocument(text);
    expect(result.ok && serializeDocument(result.document)).toContain('"__proto__": false');
  });

  describe('the format revision "component properties" (V121-F4)', () => {
    const rule = REVISION_RULES.find((entry) => entry.item === 'V-122 component properties')!;
    const plain = build({
      a: symbol({ r: {} }),
      i: { type: 'instance', symbol: 'a', textOverrides: {} },
    });
    const withNode = (id: string, more: object): DocumentV8 =>
      ({
        ...plain,
        nodes: { ...plain.nodes, [id]: { ...plain.nodes[id], ...more } },
      }) as unknown as DocumentV8;

    it.each([
      ['a definition', withNode('a', { properties: BUTTON })],
      ['a reference', withNode('r', { propertyRefs: { visible: 'b' } })],
      ['a value', withNode('i', { properties: { b: true } })],
      ['a value in an override', withNode('i', { overrides: { r: { properties: { b: true } } } })],
    ])('is written with %s', (_name, document) => {
      expect(rule.revision).toBe(4);
      expect(requiredRevision(document)).toBe(rule.revision);
      expect(rule.uses({ ...document, pages: [] })).toBe(true);
    });

    it('is not written without one, and is newer to a build of the revision before', () => {
      expect(requiredRevision(plain)).toBe(1);
      expect(serializeDocument(plain)).not.toContain('formatRevision');
      expect(FORMAT_REVISION).toBeGreaterThanOrEqual(rule.revision);
      const text = serializeDocument(read(valued));
      expect(text).toContain(`"formatRevision": ${rule.revision}`);
      expect(parseDocumentAt(text, rule.revision - 1)).toMatchObject({
        code: 'document.newer-version',
        path: '/formatRevision',
      });
    });
  });
});
