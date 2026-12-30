import {
  FORMAT_REVISION,
  parseDocument,
  serializeDocument,
  validateDocument,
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
import { box } from '../support/v122-properties.js';

// V-170 contract (docs/plans/viz-v170-corner-smoothing-rounded-polygons-contract.md), unit U1: the
// key `cornerSmoothing` in the format (V170-A01) and in the commands that carry it (A06).

type Specs = Parameters<typeof build>[0];
/** As a load gives it, without undefined fields. */
const docOf = (nodes: Specs) => JSON.parse(JSON.stringify(build(nodes))) as DocumentV8;
const editorOf = (nodes: Specs) => editorOn(docOf(nodes));
const ROUND = [20, 20, 20, 20] as const;
const SMOOTH = { cornerRadii: ROUND, cornerSmoothing: 0.6 };
const frame = (more: object = {}) => ({ type: 'frame', children: {}, ...more });
/** The stored smoothing of a node, undefined without the key. */
const of = (editor: Editor, id: string): unknown => {
  const node = nodeOf(editor, id) as { cornerSmoothing?: number };
  if ('cornerSmoothing' in node && node.cornerSmoothing === undefined) throw new Error(id);
  return node.cornerSmoothing;
};

describe('V170-A01 the key `cornerSmoothing`', () => {
  it('is written after the radii, or in their place, and read back', () => {
    const document = docOf({
      r: SMOOTH,
      square: { cornerSmoothing: 1 },
      f: frame(SMOOTH),
      bare: frame({ cornerSmoothing: 0.25 }),
      c: symbol({}, SMOOTH),
      s: { type: 'symbolSet', children: { v: symbol({}, { ...SMOOTH, variant: { Size: 'S' } }) } },
    });
    const read = validateDocument(document);
    if (!read.ok) throw new Error(`${read.code} ${read.path}`);
    expect(read.document).toEqual(document);
    const text = serializeDocument(read.document);
    const { nodes } = JSON.parse(text) as { nodes: Record<string, object> };
    for (const id of ['r', 'square', 'f', 'c', 'v']) {
      const keys = Object.keys(nodes[id]!);
      expect(keys.indexOf('cornerSmoothing'), id).toBe(keys.indexOf('cornerRadii') + 1);
      expect(keys.indexOf('cornerRadii'), id).toBeGreaterThan(0);
    }
    // Without radii it stands where they would.
    const keysOf = (id: string) => Object.keys(nodes[id]!).filter((key) => key !== 'cornerRadii');
    expect(keysOf('bare')).toEqual(keysOf('f'));
    expect(nodes.bare).not.toHaveProperty('cornerRadii');
    const back = parseDocument(text);
    if (!back.ok) throw new Error(back.code);
    expect(back.document).toEqual(document);
    expect(serializeDocument(back.document)).toBe(text);
  });

  it('is a number above 0 and at most 1, on the layers that take radii', () => {
    const refused = (nodes: Specs, at: string) =>
      expect(validateDocument(docOf(nodes)), at).toMatchObject({
        ...{ ok: false, code: 'document.invalid-field', path: `${at}/cornerSmoothing` },
      });
    for (const cornerSmoothing of [0, -0.5, 1.5, 1.0000001, '0.6', null, true, [0.6]]) {
      refused({ r: { ...SMOOTH, cornerSmoothing } }, '/nodes/r');
      refused({ f: frame({ children: { r: { cornerSmoothing } } }) }, '/nodes/r');
      refused({ f: frame({ ...SMOOTH, cornerSmoothing }) }, '/nodes/f');
      refused({ c: symbol({}, { cornerSmoothing }) }, '/nodes/c');
    }
    const unit = { verbs: ['move', 'line'], points: [0, 0, 1, 1], fillRule: 'nonzero' };
    const others: Specs = {
      e: { type: 'ellipse' },
      p: { type: 'path', path: unit },
      g: { type: 'group', children: { r: {} } },
      s: { type: 'symbolSet', children: { v: symbol({}, { variant: { Size: 'S' } }) } },
      i: instance('c'),
    };
    for (const [id, spec] of Object.entries(others)) {
      expect(validateDocument(docOf({ c: symbol({}), [id]: spec })), id).toMatchObject({
        ok: true,
      });
      refused({ c: symbol({}), [id]: { ...spec, cornerSmoothing: 0.6 } }, `/nodes/${id}`);
    }
    for (const cornerSmoothing of [1e-9, 1]) {
      expect(validateDocument(docOf({ r: { cornerSmoothing } })).ok).toBe(true);
    }
  });

  it('is an unknown key below v8, in a document and in a fragment', () => {
    const editor = editorOf({ r: SMOOTH, f: frame({ cornerSmoothing: 0.6 }) });
    const older = (text: string, id: string) => {
      const body = JSON.parse(text) as { schemaVersion: number; nodes: Record<string, object> };
      const { fills, blendMode, ...node } = body.nodes[id] as Record<string, unknown>;
      void [fills, blendMode];
      return { ...body, schemaVersion: 7, nodes: { [id]: { ...node, fill: null } } };
    };
    const refused = { ok: false, code: 'document.invalid-field' };
    for (const id of ['r', 'f']) {
      const { formatRevision: _stamp, ...plain } = older(textOf(editor), id) as unknown as {
        formatRevision: number;
        pages: { children: string[] }[];
      };
      void _stamp;
      const text = JSON.stringify({ ...plain, pages: [{ ...plain.pages[0], children: [id] }] });
      const path = `/nodes/${id}/cornerSmoothing`;
      expect(parseDocument(text)).toMatchObject({ ...refused, path });
      ok(editor, { type: 'copy', ids: [id] });
      const copied = editor.query({ type: 'clipboard' })!;
      const at = copied.indexOf('{');
      const fragment = copied.slice(0, at) + JSON.stringify(older(copied.slice(at), id));
      expect(editorOf({}).execute({ type: 'paste', text: fragment })).toMatchObject({
        ...{ ...refused, path },
      });
    }
  });

  it('raises the format revision, and only where a layer holds it', () => {
    const rule = REVISION_RULES.find(({ item }) => item === 'V-170 corner smoothing')!;
    expect(rule.revision).toBe(25);
    expect(FORMAT_REVISION).toBeGreaterThanOrEqual(25);
    const before = REVISION_RULES.filter(({ revision }) => revision < 25);
    const held: Record<string, Specs> = {
      rectangle: { f: frame({ children: { r: { cornerSmoothing: 0.5 } } }) },
      frame: { f: frame({ cornerSmoothing: 0.5 }) },
      component: { c: symbol({}, SMOOTH) },
    };
    for (const [name, nodes] of Object.entries(held)) {
      const document = docOf(nodes);
      const text = serializeDocument(document);
      expect(JSON.parse(text), name).toMatchObject({ formatRevision: 25 });
      expect(requiredRevision(document, before), name).toBeLessThan(25);
      const newer = { ok: false, code: 'document.newer-version' };
      expect(parseDocumentAt(text, 24), name).toMatchObject(newer);
      const next = JSON.stringify({ ...document, formatRevision: FORMAT_REVISION + 1 });
      expect(parseDocument(next), name).toMatchObject(newer);
    }
    const without = docOf({ r: { cornerRadii: ROUND, aspectLock: true } });
    expect(JSON.parse(serializeDocument(without))).toMatchObject({ formatRevision: 21 });
    expect(serializeDocument(docOf({ r: { cornerRadii: ROUND } }))).not.toContain('formatRevision');
    for (const name of ['three-levels.json', 'styled-levels.json']) {
      const bytes = fixtureText(name);
      const read = parseDocument(bytes);
      expect(read.ok && serializeDocument(read.document), name).toBe(bytes);
    }
  });
});

const style = (ids: readonly string[], cornerSmoothing: unknown): Command =>
  ({ type: 'setStyle', ids, style: { cornerSmoothing } }) as Command;
const props = (id: string, cornerSmoothing: unknown): Command =>
  ({ type: 'setNodeProps', id, props: { cornerSmoothing } }) as Command;

describe('V170-A06 the commands that set it', () => {
  const page = () =>
    editorOf({
      r: { cornerRadii: ROUND },
      smooth: SMOOTH,
      f: frame({ cornerRadii: ROUND }),
      c: symbol({}, { cornerRadii: ROUND }),
      i: instance('c'),
      e: { type: 'ellipse' },
    });

  it('`setStyle` on a mixed selection writes the layers that take it, and 0 removes it', () => {
    const editor = page();
    const all = ['r', 'smooth', 'f', 'c', 'i', 'e'];
    const others = ['i', 'e'].map((id) => nodeOf(editor, id));
    oneStep(editor, style(all, 0.4));
    expect(['r', 'smooth', 'f', 'c'].map((id) => of(editor, id))).toEqual([0.4, 0.4, 0.4, 0.4]);
    expect(['i', 'e'].map((id) => nodeOf(editor, id))).toEqual(others);
    oneStep(editor, style(all, 0));
    for (const id of all) expect(nodeOf(editor, id), id).not.toHaveProperty('cornerSmoothing');
    // The radii are left, and nothing to remove is no step.
    expect(nodeOf(editor, 'f')).toMatchObject({ cornerRadii: ROUND });
    const { undoDepth } = editor.getSnapshot().history;
    ok(editor, style(['r', 'f'], 0));
    expect(editor.getSnapshot().history.undoDepth).toBe(undoDepth);
  });

  it('`setStyle` on layers that do not take it is refused as a radius is', () => {
    const editor = page();
    const radius = editor.execute({
      ...{ type: 'setStyle', ids: ['i', 'e'], style: { cornerRadii: ROUND } },
    });
    expect(radius).toMatchObject({ ok: false, path: '/style/cornerRadii' });
    if (radius.ok) return;
    fails(editor, style(['i', 'e'], 0.5), radius.code, '/style/cornerSmoothing');
  });

  it('`setNodeProps` sets, keeps and removes it', () => {
    const editor = page();
    for (const id of ['r', 'f', 'c']) {
      oneStep(editor, props(id, 1));
      expect(of(editor, id)).toBe(1);
      // Radii of 0 keep it for a radius set later.
      ok(editor, { type: 'setNodeProps', id, props: { cornerRadii: [0, 0, 0, 0] } });
      ok(editor, { type: 'setNodeProps', id, props: { cornerRadii: ROUND } });
      expect(of(editor, id)).toBe(1);
      oneStep(editor, props(id, 0));
      expect(nodeOf(editor, id)).not.toHaveProperty('cornerSmoothing');
    }
    for (const id of ['i', 'e']) {
      fails(editor, props(id, 0.5), 'editor.invalid-command', '/props/cornerSmoothing');
    }
  });

  it('the create commands take it, 0 as none', () => {
    const editor = page();
    const size = box(0, 0, 50, 50);
    const rect = { type: 'createRectangle', frame: size, cornerRadii: ROUND } as const;
    const board = { type: 'createFrame', frame: size } as const;
    for (const command of [rect, board]) {
      const [made] = oneStep(editor, { ...command, cornerSmoothing: 0.6 });
      expect(of(editor, made!)).toBe(0.6);
      const [none] = ok(editor, { ...command, cornerSmoothing: 0 });
      expect(nodeOf(editor, none!)).not.toHaveProperty('cornerSmoothing');
    }
  });

  it('refuses every other value at its place', () => {
    const editor = page();
    for (const bad of [-0.1, 1.01, NaN, Infinity, '0.5', null, undefined, [0.5]]) {
      fails(editor, style(['r'], bad), 'editor.invalid-command', '/style/cornerSmoothing');
      fails(editor, props('f', bad), 'editor.invalid-command', '/props/cornerSmoothing');
      // An option left undefined is not given.
      if (bad === undefined) continue;
      for (const type of ['createRectangle', 'createFrame']) {
        fails(
          editor,
          { type, frame: box(0, 0, 9, 9), cornerSmoothing: bad } as never,
          'editor.invalid-command',
          '/cornerSmoothing',
        );
      }
    }
  });
});

describe('V170-A06 the commands that carry it', () => {
  it('a copied style with radii sets or removes it, one without radii leaves it', () => {
    const editor = editorOf({
      smooth: SMOOTH,
      plain: { cornerRadii: [5, 5, 5, 5] },
      f: frame(),
      other: { cornerSmoothing: 1 },
      c: symbol({}, { ...SMOOTH, cornerSmoothing: 0.3 }),
      i: instance('c'),
      e: { type: 'ellipse', opacity: 0.5 },
    });
    const paste = (from: string, ids: readonly string[]) => {
      ok(editor, { type: 'copyStyle', id: from });
      oneStep(editor, { type: 'pasteStyle', ids });
    };
    paste('smooth', ['plain', 'f']);
    expect([of(editor, 'plain'), of(editor, 'f')]).toEqual([0.6, 0.6]);
    expect(nodeOf(editor, 'f')).toMatchObject({ cornerRadii: ROUND });
    // An instance's style is what it draws, its component's.
    paste('i', ['plain']);
    expect(of(editor, 'plain')).toBe(0.3);
    paste('e', ['plain', 'other']);
    expect([of(editor, 'plain'), of(editor, 'other')]).toEqual([0.3, 1]);
    ok(editor, style(['smooth'], 0));
    paste('smooth', ['plain', 'f', 'other']);
    for (const id of ['plain', 'f', 'other']) {
      expect(nodeOf(editor, id), id).not.toHaveProperty('cornerSmoothing');
    }
  });

  it('a detach writes it on the frame, a duplicate and the clipboard keep it', () => {
    const editor = editorOf({
      c: symbol({ r: SMOOTH }, { ...SMOOTH, cornerSmoothing: 0.3 }),
      i: instance('c', { frame: box(50, 0, 30, 30) }),
      f: frame(SMOOTH),
    });
    const [copy] = oneStep(editor, { type: 'duplicateNodes', ids: ['f'] });
    expect(of(editor, copy!)).toBe(0.6);
    ok(editor, { type: 'copy', ids: ['f'] });
    const other = editorOf({});
    const [pasted] = oneStep(other, {
      type: 'paste',
      text: editor.query({ type: 'clipboard' })!,
    });
    expect(of(other, pasted!)).toBe(0.6);
    oneStep(editor, { type: 'detachInstances', ids: ['i'] });
    const { type, children } = nodeOf(editor, 'i') as { type: string; children: readonly string[] };
    expect([type, of(editor, 'i'), of(editor, children[0]!)]).toEqual(['frame', 0.3, 0.6]);
  });

  it('a flip and a scale leave it', () => {
    const editor = editorOf({
      f: frame({
        ...{ frame: box(0, 0, 100, 100), cornerRadii: [10, 20, 30, 40], cornerSmoothing: 0.6 },
        children: { r: SMOOTH },
      }),
    });
    oneStep(editor, { type: 'flipNodes', ids: ['f'], axis: 'horizontal' });
    expect(nodeOf(editor, 'f')).toMatchObject({ cornerRadii: [20, 10, 40, 30] });
    oneStep(editor, { type: 'scaleNodes', ids: ['f'], factor: 2 });
    expect(nodeOf(editor, 'f')).toMatchObject({ cornerRadii: [40, 20, 80, 60] });
    expect([of(editor, 'f'), of(editor, 'r')]).toEqual([0.6, 0.6]);
  });

  it('a rectangle turned into a path loses it', () => {
    const editor = editorOf({ r: { ...SMOOTH, frame: box(0, 0, 100, 64) } });
    oneStep(editor, { type: 'convertToPath', id: 'r' });
    expect(nodeOf(editor, 'r').type).toBe('path');
    expect(nodeOf(editor, 'r')).not.toHaveProperty('cornerSmoothing');
    expect(validateDocument(documentOf(editor)).ok).toBe(true);
  });
});
