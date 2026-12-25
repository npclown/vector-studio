import {
  FORMAT_REVISION,
  parseDocument,
  parseEnvelope,
  serializeDocument,
  serializeEnvelope,
  validateFragmentTree,
  type DocumentV8,
} from '@vector-studio/model';
import { openDocumentStore } from '@vector-studio/persistence-idb';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { REVISION_RULES, requiredRevision } from '../../packages/model/src/format-revision.js';
import { parseDocumentAt } from '../../packages/model/src/parse.js';
import { build, fixtureText, instance, symbol } from '../support/v122-nested.js';

// V-122 unit U3 (docs/plans/viz-v122-nested-instances-component-properties-contract.md, sections 2,
// 8 and 9): the model reads an instance inside a component, refuses a component that contains
// itself (V122-A11), and writes such a document with its format revision (V122-A12).

const NESTED = ['three-levels.json', 'styled-levels.json', 'depth-256.json'];
const failure = (result: { ok: boolean; code?: string; path?: string }) =>
  result.ok ? null : { code: result.code, path: result.path };
function parsed(text: string): DocumentV8 {
  const result = parseDocument(text);
  if (!result.ok) throw new Error(`${result.code} ${result.path}`);
  return result.document;
}

describe('V122-A11 the model accepts an instance inside a component', () => {
  it.each(NESTED)('%s comes back byte for byte from the serializer and the envelope', (name) => {
    const text = fixtureText(name);
    const document = parsed(text);
    expect(serializeDocument(document)).toBe(text);
    const envelope = serializeEnvelope({ document, lastOpenPageId: 'page-1' });
    const read = parseEnvelope(envelope);
    expect(read.ok && serializeEnvelope(read.envelope)).toBe(envelope);
    expect(read.ok && serializeDocument(read.envelope.document)).toBe(text);
  });

  it('and from IndexedDB', async () => {
    const opened = await openDocumentStore({ indexedDB: new IDBFactory(), databaseName: 'v122' });
    if (!opened.ok) throw new Error(opened.code);
    for (const name of NESTED) {
      const text = fixtureText(name);
      const written = await opened.store.write({
        document: parsed(text),
        lastOpenPageId: 'page-1',
      });
      expect(written).toEqual({ ok: true, written: true });
      const read = await opened.store.read();
      expect(read.ok && read.envelope && serializeDocument(read.envelope.document)).toBe(text);
    }
    opened.store.close();
  });

  it.each([
    ['symbol-in-source', 'V122-S1', 'document.invalid-symbol', '/nodes/inner/parent'],
    ['set-in-source', 'V37-S1', 'document.invalid-symbol', '/nodes/inner/parent'],
    ['cycle-self', 'V122-S2', 'document.symbol-cycle', '/nodes/self/symbol'],
    // `a1` leads into the cycle of `b`, `c` and `d` without being part of it.
    ['cycle-three', 'V122-S2', 'document.symbol-cycle', '/nodes/b1/symbol'],
    ['depth-257', 'V122-S3', 'document.invalid-field', '/nodes/nested/parent'],
    // The order of V122-S5: S2, the nesting of symbols, the override keys, S3.
    ['cycle-before-nesting', 'V122-S5', 'document.symbol-cycle', '/nodes/z/symbol'],
    ['nesting-before-keys', 'V122-S5', 'document.invalid-symbol', '/nodes/z/parent'],
    ['keys-before-depth', 'V122-S5', 'document.invalid-symbol', '/nodes/nested/textOverrides/zz'],
  ])('refuses %s (%s)', (name, _rule, code, at) => {
    expect(failure(parseDocument(fixtureText(`malformed/${name}.json`)))).toEqual({
      code,
      path: at,
    });
  });

  it('reports the first reference of a cycle in the order of the node map', () => {
    const { nodes, ...rest } = build({
      a: symbol({ a1: instance('b') }),
      b: symbol({ b1: instance('a') }),
    });
    const { a, a1, b, b1 } = nodes;
    expect(failure(parseDocument(JSON.stringify({ ...rest, nodes: { a, a1, b, b1 } })))).toEqual({
      code: 'document.symbol-cycle',
      path: '/nodes/a1/symbol',
    });
    expect(failure(parseDocument(JSON.stringify({ ...rest, nodes: { b, b1, a, a1 } })))).toEqual({
      code: 'document.symbol-cycle',
      path: '/nodes/b1/symbol',
    });
  });

  it('takes two ways to one component, and an instance outside, for no cycle', () => {
    const diamond = build({
      a: symbol({ a1: instance('b'), a2: instance('c') }),
      b: symbol({ b1: instance('d') }),
      c: symbol({ c1: instance('d') }),
      d: symbol({ r: {} }),
      f: { type: 'frame', children: { a3: instance('a') } },
    });
    expect(failure(parseDocument(JSON.stringify(diamond)))).toBeNull();
  });

  it('a reference that names no symbol keeps its own code', () => {
    const missing = build({ a: symbol({ a1: instance('zz') }) });
    expect(failure(parseDocument(JSON.stringify(missing)))).toMatchObject({
      path: '/nodes/a1/symbol',
      code: 'document.dangling-reference',
    });
    const shape = build({ a: symbol({ a1: instance('r'), r: {} }) });
    expect(failure(parseDocument(JSON.stringify(shape)))).toEqual({
      code: 'document.invalid-symbol',
      path: '/nodes/a1/symbol',
    });
  });

  it('keeps M7-S3 below schema 8', () => {
    const v7 = JSON.parse(
      JSON.stringify(build({ a: symbol({ b1: instance('b') }), b: symbol({}) })),
    ) as { schemaVersion: number; nodes: Record<string, Record<string, unknown>> };
    v7.schemaVersion = 7;
    for (const node of Object.values(v7.nodes)) {
      delete node.blendMode;
      if (node.type !== 'symbol') continue;
      delete node.fills;
      node.fill = null;
    }
    // Without the instance inside, the same nodes are a valid v7 document.
    expect(failure(parseDocument(JSON.stringify(v7)))).toEqual({
      code: 'document.invalid-symbol',
      path: '/nodes/b1/parent',
    });
    delete v7.nodes.b1;
    v7.nodes.a!.children = [];
    expect(failure(parseDocument(JSON.stringify(v7)))).toBeNull();
  });

  it('validateFragmentTree refuses a cycle and reads nesting', () => {
    const nested = build({ a: symbol({ b1: instance('b') }), b: symbol({ r: {} }) });
    expect(failure(validateFragmentTree(nested))).toBeNull();
    const cyclic = build({ a: symbol({ b1: instance('b') }), b: symbol({ a1: instance('a') }) });
    expect(failure(validateFragmentTree(cyclic))).toEqual({
      code: 'document.symbol-cycle',
      path: '/nodes/b1/symbol',
    });
  });
});

describe('V122-A12 the format revision of a nested instance (V121-F4)', () => {
  const rule = REVISION_RULES.find((entry) => entry.item === 'V-122 nested instance')!;
  const nested = build({
    b: symbol({ r: {} }),
    a: symbol({ f: { type: 'frame', children: { b1: instance('b') } } }),
  });
  const flat = build({
    b: symbol({ r: {} }),
    f: { type: 'frame', children: { b1: instance('b') } },
  });

  it('is in the committed list, within what this build reads', () => {
    expect(rule.revision).toBe(2);
    expect(FORMAT_REVISION).toBeGreaterThanOrEqual(rule.revision);
  });

  it('is written with a nested instance, directly after schemaVersion, and not without one', () => {
    expect(requiredRevision(nested)).toBe(rule.revision);
    const text = serializeDocument(nested);
    expect(text.startsWith('{\n  "schemaVersion": 8,\n  "formatRevision": 2,\n  "id"')).toBe(true);
    const read = parsed(text);
    expect(read).toEqual(nested);
    expect('formatRevision' in read).toBe(false);
    expect(requiredRevision(flat)).toBe(1);
    expect(serializeDocument(flat)).not.toContain('formatRevision');
    expect(serializeEnvelope({ document: flat, lastOpenPageId: 'page-1' })).not.toContain(
      'formatRevision',
    );
  });

  it('is newer to a build of the revision before, and the next one is newer to this build', () => {
    const newer = { code: 'document.newer-version', path: '/formatRevision' };
    expect(failure(parseDocumentAt(serializeDocument(nested), rule.revision - 1))).toEqual(newer);
    const next = { ...nested, formatRevision: FORMAT_REVISION + 1 };
    expect(failure(parseDocument(JSON.stringify(next)))).toEqual(newer);
  });

  it('answers for the clipboard holder, which has no pages', () => {
    expect(rule.uses({ ...nested, pages: [] })).toBe(true);
    expect(rule.uses({ ...flat, pages: [] })).toBe(false);
  });
});
