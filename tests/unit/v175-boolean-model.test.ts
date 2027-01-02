import {
  FORMAT_REVISION,
  parseDocument,
  serializeDocument,
  validateDocument,
  type BooleanNode,
  type DocumentV8,
} from '@vector-studio/model';
import { requiredRevision, REVISION_RULES } from '../../packages/model/src/format-revision.js';
import { parseDocumentAt } from '../../packages/model/src/parse.js';
import { describe, expect, it } from 'vitest';
import {
  childIsolationCount,
  documentClipViolation,
  documentIsolationViolation,
  inBoolean,
  isolationCount,
  documentTree,
  outsideBooleans,
  unfitSource,
} from '../../packages/editor-core/src/tree.js';
import { outlineTargets } from '../../packages/editor-core/src/outline-command.js';
import { equalPath } from '../../packages/editor-core/src/boolean-path.js';
import { boundsOf } from '../../packages/editor-core/src/hit-test.js';
import { instance, ok, symbol } from '../support/v122-nested.js';
import {
  after,
  bool,
  box,
  edit,
  failure,
  fill,
  pathSpec,
  shadow,
  stroke,
} from '../support/v129-documents.js';
import { drawn, editorOn, newResults, outcomeIn } from '../support/v129-oracle.js';
import {
  ellipse,
  group,
  line,
  loose,
  readPage,
  sourcesDocument,
  text,
} from '../support/v175-documents.js';

// V-175 U1 (docs/plans/viz-v175-boolean-sources-contract.md): who may lie in a boolean and the
// revision (A01), and what "in a boolean" means for the rest of the editor (A04).

type Spec = Parameters<typeof loose>[0][string];
const B = box(0, 0, 100, 100);
const refused = (document: DocumentV8) => {
  const result = validateDocument(document);
  return result.ok ? 'ok' : [result.code, result.path];
};
const nested = (name: string, levels: number, inner: Record<string, Spec>): Record<string, Spec> =>
  levels === 0 ? inner : { [`${name}${levels}`]: group(B, nested(name, levels - 1, inner)) };

describe('V175-A01 who may lie in a boolean (S1)', () => {
  it('a line, a group and groups in groups', () => {
    const inner = { l: line(B), g: group(B, { e: ellipse(B), b: bool({ r: B, k: line(B) }, B) }) };
    for (const levels of [0, 1, 3]) {
      expect(refused(loose({ b1: bool(nested('w', levels, inner), B) })), `${levels}`).toBe('ok');
    }
  });

  it.each([
    ['a text', text(B)],
    ['a frame', { type: 'frame', ...B, children: {} }],
    ['a mask group', { type: 'maskGroup', ...B, children: { m: pathSpec(B), x: B } }],
    ['a component', symbol({ z: B }, B)],
    ['an instance', instance('s', B)],
  ] as [string, Spec][])('not %s, at depth 1 and 3', (_, other) => {
    const on = (levels: number) =>
      loose({
        s: symbol({ i: B }, B),
        b1: bool({ a: B, ...nested('w', levels, { c: B, other }) }, B),
      });
    expect(refused(on(0))).toEqual(['document.invalid-field', '/nodes/b1/children/2']);
    expect(refused(on(2))).toEqual(['document.invalid-field', '/nodes/w1/children/1']);
    // The same group outside a boolean is fine, but for a component in one on no page.
    const free = loose({ s: symbol({ i: B }, B), w1: group(B, { c: B, other }) });
    expect(refused(free)).toBe('ok');
  });

  it('not an empty group', () => {
    expect(refused(loose({ b1: bool({ g: group(B, {}) }, B) }))).not.toBe('ok');
  });
});

describe('V175-A01 the revision (S3)', () => {
  const rule = REVISION_RULES.find(({ item }) => item.startsWith('V-175 lines'))!;
  const holding = (inner: Record<string, Spec>) =>
    sourcesDocument({ b1: bool({ a: B, ...inner }, B), g0: group(B, { l0: line(B) }) });

  it('is 30 with a line or a group in a boolean, at any depth and in a component', () => {
    expect(rule.revision).toBe(30);
    for (const document of [
      holding({ l: line(B) }),
      holding({ g: group(B, { e: ellipse(B) }) }),
      holding({ n: bool({ g: group(B, { l: line(B) }) }, B) }),
      sourcesDocument({ s: symbol({ b1: bool({ l: line(B) }, B) }, B) }),
      readPage(),
    ]) {
      expect(requiredRevision(document)).toBe(30);
      expect(serializeDocument(document)).toContain('"formatRevision": 30');
      // The clipboard's holder has no pages.
      expect(rule.uses({ ...document, pages: [] })).toBe(true);
    }
  });

  it('is not written without one', () => {
    for (const document of [holding({}), holding({ n: bool({ e: ellipse(B) }, B) })]) {
      expect(rule.uses(document)).toBe(false);
      expect(requiredRevision(document)).toBeLessThan(30);
    }
  });

  it('is newer to the build before, and the next one is newer to this build', () => {
    const written = serializeDocument(holding({ l: line(B) }));
    const newer = { ok: false, code: 'document.newer-version', path: '/formatRevision' };
    expect(parseDocumentAt(written, 29)).toMatchObject(newer);
    expect(parseDocument(written).ok).toBe(true);
    const next = written.replace(
      '"formatRevision": 30',
      `"formatRevision": ${FORMAT_REVISION + 1}`,
    );
    expect(parseDocument(next)).toMatchObject(newer);
  });
});

describe('V175-A04 in a boolean (N1)', () => {
  const spread = [shadow({ kind: 'innerShadow', spread: 3 })];
  /** Content that would pass every limit if it counted, two groups deep. */
  const loud = () => ({
    g1: group(
      B,
      {
        g2: group(
          B,
          {
            a: { ...B, effects: spread, opacity: 0.5, fills: [fill(1, { blendMode: 'screen' })] },
            l: line(B, { opacity: 0.5, effects: [shadow()], blendMode: 'multiply' }),
          },
          { opacity: 0.5, blendMode: 'multiply' },
        ),
        r: B,
      },
      { opacity: 0.5, effects: [shadow()] },
    ),
  });
  const quiet = () => ({ r: B });

  it('is known at any depth, and a place outside is found', () => {
    const tree = documentTree(
      sourcesDocument({ f: { type: 'frame', ...B, children: { b1: bool(loud(), B) } } }),
    );
    for (const id of ['g1', 'g2', 'a', 'l']) {
      expect(inBoolean(tree, id), id).toBe(true);
      expect(outsideBooleans(tree, id), id).toBe('f');
    }
    for (const id of ['f', 'b1']) expect(inBoolean(tree, id), id).toBe(false);
    expect(outsideBooleans(tree, 'b1')).toBe('f');
    expect(unfitSource(tree, 'b1')).toBeUndefined();
    expect(unfitSource(tree, 'f')).toBe('f');
  });

  it('projects nothing of its own, on a page and in an instance', () => {
    const on = (inner: Record<string, Spec>) =>
      drawn(
        sourcesDocument({
          b1: bool(inner, { ...B, fills: [fill(1)], op: 'union' }),
          s: symbol({ b2: bool({ [`x${Object.keys(inner)[0]!}`]: group(B, { y: B }) }, B) }, B),
          i: instance('s', box(0, 200, 150, 150)),
        }),
      );
    const ids = [...on(loud()).nodes.keys()];
    expect(ids).toContain('b1');
    for (const id of ['g1', 'g2', 'a', 'l', 'r'])
      expect(ids.some((key) => key.endsWith(id))).toBe(false);
    expect(ids.length).toBe([...on(quiet()).nodes.keys()].length);
  });

  it('counts nothing for the clip and the isolation depth', () => {
    const deep = (
      type: string,
      more: object,
      levels: number,
      inner: () => Record<string, Spec>,
    ) => {
      let held: Record<string, Spec> = { b1: bool(inner(), { ...B, fills: [fill(1)] }) };
      for (let at = levels; at > 0; at -= 1) {
        held = { [`w${at}`]: { type, ...B, children: held, ...more } };
      }
      return sourcesDocument(held);
    };
    const verdicts = new Set<boolean>();
    for (let levels = 29; levels <= 34; levels += 1) {
      for (const [type, more, check] of [
        ['group', { opacity: 0.5 }, documentIsolationViolation],
        ['frame', { clipContent: true }, documentClipViolation],
      ] as const) {
        const found = check(deep(type, more, levels, loud));
        expect(found, `${type} ${levels}`).toBe(check(deep(type, more, levels, quiet)));
        verdicts.add(found === null);
      }
    }
    expect(verdicts.size).toBe(2);
    // An edit there passes too.
    const layers = deep('group', { opacity: 0.5 }, 32, loud);
    after(layers, { type: 'setStyle', ids: ['a'], style: { opacity: 0.1 } });
    after(layers, { type: 'addEffect', ids: ['g2'], kind: 'dropShadow' });
    after(layers, {
      type: 'createRectangle',
      parent: 'g2',
      ...box(0, 0, 5, 5),
      fills: [fill(1, { blendMode: 'multiply' })] as never,
    });
    const frames = deep('frame', {}, 32, loud);
    after(frames, { type: 'setEffect', ids: ['a'], index: 0, patch: { spread: 9 } } as never);
    after(frames, { type: 'duplicateNodes', ids: ['a'] });
    // Nor do the levels of translucent groups inside the boolean: here the 33rd, one too many.
    let held: Record<string, Spec> = { r: B };
    for (let at = 33; at > 0; at -= 1) {
      held = { [`w${at}`]: { ...group(B, held), opacity: at === 1 ? 1 : 0.5 } };
    }
    after(sourcesDocument(held), { type: 'setStyle', ids: ['w1'], style: { opacity: 1 } });
    const outside = edit(sourcesDocument(held), {
      type: 'setStyle',
      ids: ['w1'],
      style: { opacity: 0.5 },
    });
    expect(failure(outside)[0]).toBe('editor.isolation-depth');
    const inside = sourcesDocument({ b1: bool({ k: B, ...held }, B) });
    after(inside, { type: 'setStyle', ids: ['w1'], style: { opacity: 0.5 } });
    // No command shows these two until an instance can lie in a boolean.
    const tree = documentTree(inside);
    expect([isolationCount(tree, 'r'), childIsolationCount(tree, 'w33')]).toEqual([0, 0]);
  });

  it('is no participant of auto layout', () => {
    const document = sourcesDocument({
      f: {
        type: 'frame',
        ...box(0, 0, 500, 100),
        autoLayout: {
          ...{ direction: 'horizontal', gap: 10, padding: [0, 0, 0, 0] },
          ...{ primaryAlign: 'start', counterAlign: 'start' },
        },
        children: {
          b1: bool({ g: group(B, { a: B, c: box(0, 0, 9, 9) }) }, B),
          r: box(110, 0, 20, 20),
        },
      },
    });
    const wider = after(document, {
      type: 'setFrames',
      frames: [{ id: 'a', ...box(0, 0, 130, 100) }],
    });
    expect(wider.nodes.r!.frame.x).toBe(140);
    expect(wider.nodes.c!.frame).toEqual(box(0, 0, 9, 9).frame);
    expect(wider.nodes.g!.frame.width).toBe(130);
  });

  it('is no target of outlines, of simplify through its parent, or of selection colours', () => {
    const bent = pathSpec({
      ...B,
      stroke: stroke(2),
      fills: [fill(0.3)],
      path: {
        verbs: ['move', 'line', 'line', 'line', 'close'],
        points: [0, 0, 0.5, 0, 1, 0, 0, 1],
        fillRule: 'nonzero',
      },
    });
    const document = sourcesDocument({
      b1: bool({ g: group(B, { p: bent, l: line(B) }) }, { ...B, fills: [fill(1)] }),
      free: line(box(200, 0, 50, 50)),
    });
    expect(outlineTargets(document, ['b1', 'g', 'p', 'l', 'free'])).toEqual(['free']);
    for (const ids of [['g'], ['l']]) {
      expect(failure(edit(document, { type: 'outlineStrokes', ids }))[0]).toBe('editor.no-stroke');
    }
    const simplify = (ids: string[]) =>
      edit(document, { type: 'simplifyPaths', ids, tolerance: 5 });
    expect(failure(simplify(['b1']))[0]).toBe('editor.not-a-path');
    expect(failure(simplify(['g']))[0]).toBe('editor.not-a-path');
    expect(simplify(['p']).ok).toBe(true);

    const editor = editorOn(document);
    const colours = (ids: string[]) => {
      ok(editor, { type: 'setSelection', ids });
      return JSON.stringify(editor.query({ type: 'selectionColors' } as never));
    };
    expect(colours(['b1'])).toContain('"r":1');
    expect(colours(['b1'])).not.toContain('0.3');
    expect(colours(['g'])).not.toContain('0.3');
  });

  it('counts for the depth of the tree', () => {
    const at = (levels: number) => {
      const held = nested('w', levels, { a: B });
      return refused(loose({ b1: bool(held, B) }));
    };
    expect(at(255)).toBe('ok');
    expect(at(256)).toEqual(['document.invalid-field', '/nodes/a/parent']);
  });

  it('lets two level lines make a boolean of height 0 that is drawn, hit, measured and flattened', () => {
    const level = (x: number) =>
      line(box(x, 0, 60, 0), { points: [0, 0, 1, 0], stroke: stroke(10) });
    const paint = {
      ...{ kind: 'linear', spread: 'pad', transform: [1, 0, 0, 10, 0, -5] },
      stops: [
        { offset: 0, color: { r: 1, g: 0, b: 0, a: 1 } },
        { offset: 1, color: { r: 0, g: 0, b: 1, a: 1 } },
      ],
    };
    const document = sourcesDocument({
      b1: bool(
        { l1: level(0), l2: level(50) },
        {
          ...{ ...box(20, 50, 110, 0), op: 'union', fills: [fill(0, { paint })] },
          stroke: stroke(2, { color: paint }),
        },
      ),
    });
    const node = document.nodes.b1 as BooleanNode;
    const path = equalPath(node, outcomeIn(document, 'b1'))!;
    expect(path.frame).toEqual(box(20, 45, 110, 10).frame);
    expect(path.stroke!.color).toEqual(path.fills[0]!.paint);
    // The gradient of the box, whose side of 0 counts as 1, on the same pixels.
    const transform = (path.fills[0]!.paint as unknown as typeof paint).transform;
    [1, 0, 0, 1, 0, 0].forEach((value, i) => expect(transform[i]).toBeCloseTo(value, 9));
    expect(drawn(document).nodes.has('b1')).toBe(true);
    expect(boundsOf(document, ['b1'], newResults())).toEqual(box(20, 45, 110, 10).frame);
    const editor = editorOn(document);
    ok(editor, {
      type: 'input',
      event: {
        kind: 'pointerdown',
        point: { x: 60, y: 52 },
        modifiers: { shift: false, alt: false, meta: false, ctrl: false },
      },
    });
    expect(editor.query({ type: 'selection' })).toEqual(['b1']);
    const flat = after(document, { type: 'flattenNodes', ids: ['b1'] }).nodes.b1!;
    expect(flat).toMatchObject({ type: 'path', frame: path.frame, fills: path.fills });
  });
});
