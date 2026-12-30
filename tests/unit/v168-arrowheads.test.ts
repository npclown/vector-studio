import {
  ARROWS,
  FORMAT_REVISION,
  parseDocument,
  serializeDocument,
  validateDocument,
  type Arrow,
  type DocumentV8,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import type { Command, Editor } from '../../packages/editor-core/src/index.js';
import { REVISION_RULES, requiredRevision } from '../../packages/model/src/format-revision.js';
import { parseDocumentAt } from '../../packages/model/src/parse.js';
import {
  build,
  documentOf,
  editorOn,
  fails,
  fixtureText,
  instance,
  nodeOf,
  ok,
  oneStep,
  symbol,
  textOf,
} from '../support/v122-nested.js';
import { box, solid } from '../support/v122-properties.js';
import { sided } from '../support/v167-band.js';

// V-168 contract (docs/plans/viz-v168-arrowheads-contract.md), unit U1: the format (V168-A01) and
// the editing (A06). The ends, the regions, the scene and the shape have their own files.

type Specs = Parameters<typeof build>[0];
/** As a load gives it, without undefined fields. */
const docOf = (nodes: Specs) => JSON.parse(JSON.stringify(build(nodes))) as DocumentV8;
const editorOf = (nodes: Specs) => editorOn(docOf(nodes));
const NEW = ['reversedTriangle', 'circle', 'diamond'] as const;
const HEADS = ['line', 'triangle', ...NEW] as const;
const STROKE = sided(undefined);

const OPEN = {
  verbs: ['move', 'line', 'line'],
  points: [0, 0, 1, 0, 1, 1],
  fillRule: 'nonzero',
};
const pathSpec = (more: object = {}) => ({
  ...{ type: 'path', frame: box(10, 10, 100, 60), path: OPEN, stroke: STROKE },
  ...more,
});
const lineSpec = (more: object = {}) => ({
  ...{ type: 'line', points: [0, 0, 1, 1], startArrow: 'none', endArrow: 'none' },
  ...{ fills: undefined, stroke: STROKE },
  ...more,
});
const endsOf = (editor: Editor, id: string) => {
  const { startArrow, endArrow } = nodeOf(editor, id) as { startArrow?: Arrow; endArrow?: Arrow };
  return [startArrow, endArrow];
};
const refused = (document: unknown, path: string) => {
  expect(validateDocument(document)).toMatchObject({
    ...{ ok: false, code: 'document.invalid-field', path },
  });
};

describe('V168-A01 the kinds and the keys', () => {
  it('lists six kinds', () => {
    expect(ARROWS).toEqual(['none', ...HEADS]);
  });

  it.each(HEADS)('keeps %s on a line and on a path', (kind) => {
    const document = docOf({
      l: lineSpec({ startArrow: kind, endArrow: 'line' }),
      p: pathSpec({ startArrow: kind }),
      q: pathSpec({ endArrow: kind, moreStrokes: [STROKE] }),
      c: symbol({ i: pathSpec({ startArrow: kind, endArrow: kind }) }),
    });
    const text = serializeDocument(document);
    const back = parseDocument(text);
    if (!back.ok) throw new Error(`${back.code} ${back.path}`);
    expect(back.document).toEqual(document);
    expect(serializeDocument(back.document)).toBe(text);
    const { nodes } = JSON.parse(text) as { nodes: Record<string, object> };
    const after = (id: string, key: string) => {
      const keys = Object.keys(nodes[id]!);
      return keys.slice(keys.indexOf(key) + 1, keys.indexOf(key) + 3);
    };
    expect(after('i', 'stroke')).toEqual(['startArrow', 'endArrow']);
    expect(after('q', 'moreStrokes')[0]).toBe('endArrow');
  });

  it('drops `none` from a path, and keeps the keys without a stroke or an end', () => {
    const plain = serializeDocument(docOf({ p: pathSpec() }));
    const none = validateDocument(docOf({ p: pathSpec({ startArrow: 'none', endArrow: 'none' }) }));
    expect(none.ok && none.document.nodes.p).not.toHaveProperty('startArrow');
    expect(none.ok && serializeDocument(none.document)).toBe(plain);
    const kept = docOf({
      a: pathSpec({ stroke: null, endArrow: 'circle' }),
      b: pathSpec({ path: { ...OPEN, verbs: [...OPEN.verbs, 'close'] }, startArrow: 'line' }),
    });
    expect(validateDocument(kept)).toEqual({ ok: true, document: kept });
  });

  it.each(['square', 'Triangle', '', 3, null, true, ['line']])('refuses %j', (value) => {
    for (const key of ['startArrow', 'endArrow']) {
      refused(docOf({ p: pathSpec({ [key]: value }) }), `/nodes/p/${key}`);
      refused(docOf({ l: lineSpec({ [key]: value }) }), `/nodes/l/${key}`);
    }
  });

  it('is an unknown key on every other layer', () => {
    refused(docOf({ r: { endArrow: 'line' } }), '/nodes/r/endArrow');
    refused(docOf({ e: { type: 'ellipse', startArrow: 'none' } }), '/nodes/e/startArrow');
    refused(docOf({ c: symbol({}), i: instance('c', { endArrow: 'line' }) }), '/nodes/i/endArrow');
    // An override holds no kind (Q7).
    const { nodes } = docOf({ c: symbol({ p: pathSpec() }), i: instance('c') });
    const i = { ...nodes.i, overrides: { p: { endArrow: 'line' } } };
    refused(
      { ...docOf({}), ...docOf({ c: symbol({ p: pathSpec() }), i: {} }), nodes: { ...nodes, i } },
      '/nodes/i/overrides/p/endArrow',
    );
  });

  it('is refused below v8, in a document and in a fragment', () => {
    const editor = editorOf({
      l: lineSpec({ endArrow: 'circle' }),
      o: lineSpec({ endArrow: 'triangle' }),
      p: pathSpec({ startArrow: 'line' }),
    });
    /** The layer `id` alone, as the build before v8 wrote a document or a fragment. */
    const older = (text: string, id: string) => {
      const { formatRevision, ...body } = JSON.parse(text) as Record<string, unknown>;
      void formatRevision;
      const { fills, blendMode, ...node } = (body.nodes as Record<string, object>)[id] as Record<
        string,
        unknown
      >;
      void blendMode;
      const nodes = { [id]: { ...node, ...(fills === undefined ? {} : { fill: null }) } };
      return JSON.stringify({ ...body, schemaVersion: 7, nodes });
    };
    const whole = JSON.parse(textOf(editor)) as DocumentV8;
    const alone = (id: string) =>
      older(JSON.stringify({ ...whole, pages: [{ ...whole.pages[0], children: [id] }] }), id);
    const code = 'document.invalid-field';
    expect(parseDocument(alone('l'))).toMatchObject({ ok: false, code, path: '/nodes/l/endArrow' });
    expect(parseDocument(alone('p'))).toMatchObject({
      ...{ ok: false, code, path: '/nodes/p/startArrow' },
    });
    expect(parseDocument(alone('o')).ok).toBe(true);
    const target = editorOf({});
    for (const [id, path] of [
      ['l', '/nodes/l/endArrow'],
      ['p', '/nodes/p/startArrow'],
      ['o', null],
    ] as const) {
      ok(editor, { type: 'copy', ids: [id] });
      const copied = editor.query({ type: 'clipboard' })!;
      const [pasted] = ok(target, { type: 'paste', text: copied });
      expect(endsOf(target, pasted!)).toEqual(endsOf(editor, id));
      const at = copied.indexOf('{');
      const old = copied.slice(0, at) + older(copied.slice(at), id);
      expect(target.execute({ type: 'paste', text: old })).toMatchObject(
        path === null ? { ok: true } : { ok: false, code, path },
      );
    }
  });

  it('raises the format revision, and only where a document uses it', () => {
    const rule = REVISION_RULES.find(({ item }) => item === 'V-168 arrowheads')!;
    expect(rule.revision).toBe(23);
    expect(FORMAT_REVISION).toBeGreaterThanOrEqual(23);
    const before = REVISION_RULES.filter(({ revision }) => revision < 23);
    const held: Specs[] = [
      ...HEADS.flatMap((kind) => [
        { p: pathSpec({ startArrow: kind }) },
        { c: symbol({ p: pathSpec({ endArrow: kind }) }) },
      ]),
      ...NEW.flatMap((kind) => [
        { l: lineSpec({ startArrow: kind }) },
        { l: lineSpec({ endArrow: kind }) },
      ]),
    ];
    for (const nodes of held) {
      const document = docOf(nodes);
      const text = serializeDocument(document);
      expect(JSON.parse(text)).toMatchObject({ formatRevision: 23 });
      expect(requiredRevision(document, before)).toBeLessThan(23);
      const newer = { ok: false, code: 'document.newer-version' };
      expect(parseDocumentAt(text, 22)).toMatchObject(newer);
      const next = JSON.stringify({ ...document, formatRevision: FORMAT_REVISION + 1 });
      expect(parseDocument(next)).toMatchObject(newer);
    }
    const plain = docOf({
      l: lineSpec({ startArrow: 'line', endArrow: 'triangle' }),
      p: pathSpec(),
    });
    expect(serializeDocument(plain)).not.toContain('formatRevision');
    const sides = docOf({ r: { stroke: sided({ top: 1 }) }, p: pathSpec() });
    expect(JSON.parse(serializeDocument(sides))).toMatchObject({ formatRevision: 22 });
    for (const name of ['three-levels.json', 'styled-levels.json']) {
      const bytes = fixtureText(name);
      const read = parseDocument(bytes);
      expect(read.ok && serializeDocument(read.document), name).toBe(bytes);
    }
  });
});

describe('V168-A06 commands (E1)', () => {
  const props = (id: string, change: object): Command => ({
    type: 'setNodeProps',
    id,
    props: change,
  });

  it.each(HEADS)('sets and removes %s in one step', (kind) => {
    const editor = editorOf({ p: pathSpec(), l: lineSpec() });
    oneStep(editor, props('p', { startArrow: kind }));
    expect(endsOf(editor, 'p')).toEqual([kind, undefined]);
    oneStep(editor, props('p', { startArrow: 'none', endArrow: kind }));
    expect(endsOf(editor, 'p')).toEqual([undefined, kind]);
    expect(nodeOf(editor, 'p')).not.toHaveProperty('startArrow');
    oneStep(editor, props('l', { endArrow: kind }));
    expect(endsOf(editor, 'l')).toEqual(['none', kind]);
  });

  it('refuses what is no kind as on a line, and the keys elsewhere', () => {
    const editor = editorOf({ p: pathSpec(), l: lineSpec(), r: {} });
    for (const value of ['square', 2, null, undefined]) {
      for (const id of ['p', 'l']) {
        const path = `/nodes/${id}/endArrow`;
        fails(editor, props(id, { endArrow: value }), 'document.invalid-field', path);
      }
    }
    expect(editor.execute(props('r', { endArrow: 'line' }))).toMatchObject({ ok: false });
    const command = { type: 'createPath', verbs: ['move', 'line'], points: [0, 0, 9, 9] } as const;
    fails(
      editor,
      { ...command, fillRule: 'nonzero', endArrow: 'square' as never },
      ...(['document.invalid-field', '/endArrow'] as const),
    );
  });

  it('creates a path with ends, none by default', () => {
    const editor = editorOf({});
    const make = (more: object) => {
      const command = { type: 'createPath', verbs: ['move', 'line'], points: [0, 0, 9, 9] };
      const [id] = oneStep(editor, { ...command, fillRule: 'nonzero', ...more } as Command);
      return endsOf(editor, id!);
    };
    for (const kind of HEADS) {
      expect(make({ startArrow: kind })).toEqual([kind, undefined]);
      expect(make({ endArrow: kind })).toEqual([undefined, kind]);
    }
    for (const none of ['none', null, undefined]) {
      expect(make({ startArrow: none, endArrow: none })).toEqual([undefined, undefined]);
    }
    expect(make({})).toEqual([undefined, undefined]);
  });

  it('keeps the keys through path editing, a duplicate and a paste', () => {
    const editor = editorOf({ p: pathSpec({ startArrow: 'circle', endArrow: 'line' }) });
    const kept = (id = 'p') => expect(endsOf(editor, id)).toEqual(['circle', 'line']);
    const at = (anchor: number) => ({ subpath: 0, anchor });
    const steps: Command[] = [
      { type: 'movePathAnchors', id: 'p', anchors: [at(1)], dx: 7, dy: 3 },
      { type: 'insertPathAnchor', id: 'p', subpath: 0, segment: 0, t: 0.5 },
      { type: 'setPathHandle', id: 'p', anchor: at(1), side: 'out', to: { x: 80, y: 40 } },
      { type: 'removePathAnchors', id: 'p', anchors: [at(1)] },
      { type: 'closePathSubpath', id: 'p', subpath: 0 },
      { type: 'openPathSubpath', id: 'p', subpath: 0 },
      { type: 'simplifyPaths', ids: ['p'], tolerance: 2 },
    ];
    for (const step of steps) {
      ok(editor, step);
      kept();
    }
    ok(editor, { type: 'setStyle', ids: ['p'], style: { stroke: null } });
    kept();
    ok(editor, { type: 'copy', ids: ['p'] });
    const [pasted] = ok(editor, { type: 'paste' });
    kept(pasted);
    const [copy] = ok(editor, { type: 'duplicateNodes', ids: ['p'] } as unknown as Command);
    kept(copy);
  });

  it('gives new shapes no ends', () => {
    const closed = { ...OPEN, verbs: [...OPEN.verbs, 'close'] };
    const more = { startArrow: 'circle', endArrow: 'line', path: closed, fills: solid(1, 0, 0) };
    const children = { p: pathSpec(more), q: pathSpec({ ...more, frame: box(50, 10, 90, 90) }) };
    const editor = editorOf({ b: { type: 'boolean', op: 'union', blendMode: 'normal', children } });
    const [flat] = ok(editor, { type: 'flattenNodes', ids: ['b'] });
    expect(nodeOf(editor, flat!).type).toBe('path');
    expect(endsOf(editor, flat!)).toEqual([undefined, undefined]);
  });
});

describe('V168-A06 copied styles (E2)', () => {
  const page = () =>
    editorOf({
      l: lineSpec({ startArrow: 'diamond', endArrow: 'line' }),
      bare: lineSpec(),
      p: pathSpec({ endArrow: 'circle' }),
      plain: pathSpec(),
      q: pathSpec({ startArrow: 'triangle', endArrow: 'triangle' }),
      r: { stroke: STROKE },
    });
  const paste = (from: string, to: string) => {
    const editor = page();
    ok(editor, { type: 'copyStyle', id: from });
    ok(editor, { type: 'pasteStyle', ids: [to] });
    return endsOf(editor, to);
  };

  it('go between a line and a path both ways', () => {
    expect(paste('l', 'q')).toEqual(['diamond', 'line']);
    expect(paste('l', 'plain')).toEqual(['diamond', 'line']);
    expect(paste('bare', 'q')).toEqual([undefined, undefined]);
    expect(paste('p', 'l')).toEqual(['none', 'circle']);
    expect(paste('p', 'q')).toEqual([undefined, 'circle']);
  });

  it('leave the ends alone when the style has none', () => {
    expect(paste('plain', 'l')).toEqual(['diamond', 'line']);
    expect(paste('plain', 'q')).toEqual(['triangle', 'triangle']);
    expect(paste('r', 'q')).toEqual(['triangle', 'triangle']);
    expect(paste('l', 'r')).toEqual([undefined, undefined]);
  });

  it('are one step', () => {
    const editor = page();
    ok(editor, { type: 'copyStyle', id: 'l' });
    oneStep(editor, { type: 'pasteStyle', ids: ['q', 'bare'] });
    expect(documentOf(editor).nodes.bare).toMatchObject({ startArrow: 'diamond' });
  });
});
