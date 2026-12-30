import type { DocumentV8, LayoutSizing, NodeV8, SymbolNodeV8 } from '@vector-studio/model';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyEdit } from '../../packages/editor-core/src/edits.js';
import { Draft } from '../../packages/editor-core/src/draft.js';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import { ExpansionCache } from '../../packages/editor-core/src/expansion.js';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
} from '../../packages/editor-core/src/index.js';
import type { DocumentCommand } from '../../packages/editor-core/src/types.js';
import { InstanceSizes } from '../../packages/editor-core/src/instance-sizes.js';
import { insertComponentCommand } from '../../packages/ui/src/component-model.js';
import { limitFields, resizingSection, sizingCommand } from '../../packages/ui/src/layout-model.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { box, loaded, runsOf, withNodes } from '../support/v124-layout.js';
import { open } from '../support/v125-detach.js';
import { HUG, HUGGING, boxed, relaid, sized } from '../support/v125-layout.js';
import { expectKept, hugging, populated } from '../support/v125-stored.js';
import { chain, documentOf, fails, nodeOf, ok, oneStep } from '../support/v122-nested.js';

// V-125 unit U4 (docs/plans/viz-v125-layout-components-contract.md): the commands that make, resize
// and swap instances that hug, the panel, and what an edit does not measure. V125-A13 and A14.

const base = populated(HUGGING.both!);
const sizeOf = (editor: Editor, id: string) => {
  const { width, height } = nodeOf(editor, id).frame;
  return [width, height];
};
const sizingOf = (editor: Editor, id: string) => nodeOf(editor, id).layoutSizing;
const label = (id: string, text: string): DocumentCommand => ({
  type: 'setInstanceText',
  id,
  node: 'SLabel',
  runs: runsOf(text),
});
const kept = (editor: Editor, command: Command): readonly string[] => {
  const ids = oneStep(editor, command);
  expectKept(documentOf(editor), command.type);
  return ids;
};
/** The base with an instance `free` of `source` on its page. */
const withFree = (
  source: string,
  layoutSizing: LayoutSizing | undefined,
  more: object = {},
): DocumentV8 =>
  loaded(
    withNodes(base, {
      free: {
        ...boxed(base, source, []),
        id: 'free',
        ...(layoutSizing === undefined ? {} : { layoutSizing }),
        ...more,
      },
    }),
  );
const resized = (editor: Editor, id: string, width: number, height: number): Command => ({
  type: 'setFrames',
  frames: [{ id, frame: { ...nodeOf(editor, id).frame, width, height } }],
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('V125-A13 a size set by hand', () => {
  it('fixes the axis it changes, and Hug puts the size of the content back (H7)', () => {
    const editor = open(base);
    kept(editor, resized(editor, 'one', 200, 28));
    expect(sizingOf(editor, 'one')).toEqual(sized('fixed', 'hug'));
    expect(sizeOf(editor, 'one')).toEqual([200, 28]);
    kept(editor, label('one', 'Pay now'));
    expect(sizeOf(editor, 'one')).toEqual([200, 28]);
    kept(editor, resized(editor, 'one', 200, 50));
    expect(sizingOf(editor, 'one') ?? sized('fixed', 'fixed')).toEqual(sized('fixed', 'fixed'));
    kept(editor, { type: 'setLayout', ids: ['one'], layoutSizing: HUG });
    expect(sizeOf(editor, 'one')).toEqual([99, 28]);
    // A move changes no size.
    ok(editor, { type: 'nudgeNodes', ids: ['three'], dx: 1, dy: 0 });
    expect(sizingOf(editor, 'three')).toEqual(HUG);
  });

  it('is fixed by the scale tool (H7)', () => {
    const editor = open(withFree('bS', HUG));
    kept(editor, { type: 'scaleNodes', ids: ['free'], factor: 2 });
    expect(sizeOf(editor, 'free')).toEqual([120, 56]);
    expect(sizingOf(editor, 'free') ?? sized('fixed', 'fixed')).toEqual(sized('fixed', 'fixed'));
  });

  it('is held to its own limits only where it is fixed, in its row and by a drag', () => {
    const layoutLimits = { maxWidth: 150 };
    const editor = open(relaid(base, { one: { layoutLimits }, three: { layoutLimits } }));
    kept(editor, label('one', 'a label that is long'));
    expect(sizeOf(editor, 'one')[0]).toBeGreaterThan(150);
    kept(editor, resized(editor, 'one', 300, 28));
    expect(sizeOf(editor, 'one')).toEqual([150, 28]);
    // The drag fixes the axis, so the limits of the instance hold on it.
    ok(editor, { type: 'setSnapping', enabled: false });
    ok(editor, { type: 'setSelection', ids: ['three'] });
    const { line, three } = documentOf(editor).nodes;
    const right = line!.frame.x + three!.frame.x + three!.frame.width;
    const y = line!.frame.y + three!.frame.y + three!.frame.height / 2;
    const modifiers = { shift: false, alt: false, ctrl: false, meta: false };
    const send = (kind: 'pointerdown' | 'pointermove' | 'pointerup', x: number) =>
      ok(editor, { type: 'input', event: { kind, point: { x, y }, modifiers } });
    send('pointerdown', right);
    for (const by of [20, 140, 240]) send('pointermove', right + by);
    send('pointerup', right + 240);
    expect(sizeOf(editor, 'three')).toEqual([150, 90]);
    expect(sizingOf(editor, 'three')).toEqual(sized('fixed', 'hug'));
  });
});

describe('V125-A13 new instances and copies (H8)', () => {
  const made = (editor: Editor, command: Command) => kept(editor, command)[0]!;

  it('hugs where its component does unless it is given another size', () => {
    const editor = open(base);
    const create = (symbol: string, width?: number, height?: number): Command => ({
      type: 'createInstance',
      symbol,
      ...(width === undefined ? {} : { frame: box(0, 0, width, height!) }),
    });
    expect(sizingOf(editor, made(editor, create('bS')))).toEqual(HUG);
    expect(sizingOf(editor, made(editor, create('bS', 60, 28)))).toEqual(HUG);
    const wide = made(editor, create('bS', 90, 28));
    expect(sizingOf(editor, wide)).toEqual(sized('fixed', 'hug'));
    expect(sizeOf(editor, wide)).toEqual([90, 28]);
    expect(sizingOf(editor, made(editor, create('chips')))).toEqual(sized('fixed', 'hug'));
    expect(sizingOf(editor, made(editor, create('holder')))).toBeUndefined();
    const view = { viewport: { position: { x: 0, y: 0 }, zoom: 1 } };
    const viewportSize = { width: 800, height: 600 };
    for (const scope of [null, 'holder']) {
      const command = insertComponentCommand(documentOf(editor), 'bL', {
        ...view,
        viewportSize,
        scope,
      });
      expect(sizingOf(editor, made(editor, command))).toEqual(HUG);
    }
  });

  /** `free` with a longer label, fixed at exactly the size of its component, and one that hugs. */
  const copied = (layoutSizing: LayoutSizing | undefined) => {
    const editor = open(withFree('bS', layoutSizing));
    ok(editor, label('free', 'Pay now'));
    ok(editor, { type: 'copy', ids: ['free'] });
    return editor;
  };

  it('keeps the sizing of the original in a linked paste and a duplicate', () => {
    const fixed = copied(undefined);
    const hugs = copied(HUG);
    for (const command of [
      { type: 'paste' },
      { type: 'duplicateNodes', ids: ['free'] },
    ] satisfies Command[]) {
      const still = made(fixed, command);
      expect(sizingOf(fixed, still)).toBeUndefined();
      expect(sizeOf(fixed, still)).toEqual([60, 28]);
      const own = made(hugs, command);
      expect(sizingOf(hugs, own)).toEqual(HUG);
      expect(sizeOf(hugs, own)).toEqual([99, 28]);
    }
  });

  it('measures a pasted one whose component changed after the copy', () => {
    // With the editor's own IDs, by which a paste stays linked to a changed component.
    const editor = createEditor({
      document: withFree('bS', HUG),
      textLayout: createFakeTextLayout(),
    });
    ok(editor, label('free', 'Pay now'));
    ok(editor, { type: 'copy', ids: ['free'] });
    ok(editor, { type: 'setLayout', ids: ['bS'], autoLayout: { padding: [4, 18, 4, 18] } });
    const pasted = made(editor, { type: 'paste' });
    expect(nodeOf(editor, pasted).type).toBe('instance');
    expect(sizeOf(editor, pasted)).toEqual([119, 28]);
  });

  it('keeps the sizing in a paste together with the component', () => {
    for (const layoutSizing of [undefined, HUG]) {
      const source = withFree('filled', layoutSizing);
      const editor = open(source);
      ok(editor, {
        type: 'setInstanceText',
        id: 'free',
        node: 'fLabel',
        runs: runsOf('A longer label'),
      });
      const before = sizeOf(editor, 'free');
      ok(editor, { type: 'copy', ids: ['filled', 'free'] });
      const ids = kept(editor, { type: 'paste' });
      const copy = ids.find((id) => nodeOf(editor, id).type === 'instance')!;
      expect(nodeOf(editor, copy)).toMatchObject({ symbol: ids.find((id) => id !== copy) });
      expect(sizingOf(editor, copy)).toEqual(layoutSizing);
      expect(sizeOf(editor, copy)).toEqual(before);
    }
  });

  it('centres a detached one on the point by its stored size', () => {
    const editor = copied(HUG);
    const text = editor.query({ type: 'clipboard' }) as string;
    const EMPTY = loaded({
      schemaVersion: 8,
      id: 'other',
      pages: [{ id: 'page-1', name: 'Page 1', children: [] }],
      nodes: {},
    });
    const other = open(EMPTY);
    const [id] = ok(other, { type: 'paste', text, at: { x: 500, y: 300 } });
    expect(nodeOf(other, id!)).toMatchObject({
      type: 'frame',
      layoutSizing: HUG,
      frame: { x: 500 - 99 / 2, y: 286, width: 99, height: 28 },
    });
  });

  it('keeps its size when detached', () => {
    const editor = open(base);
    kept(editor, label('one', 'Pay now'));
    const { frame } = nodeOf(editor, 'one');
    const { x } = nodeOf(editor, 'two').frame;
    kept(editor, { type: 'detachInstances', ids: ['one'] });
    expect(nodeOf(editor, 'one')).toMatchObject({ type: 'frame', layoutSizing: HUG, frame });
    expect(nodeOf(editor, 'two').frame.x).toBe(x);
  });
});

describe('V125-A13 swaps and variants (H9)', () => {
  const large: Command = { type: 'setInstanceVariant', id: 'free', values: { Size: 'Large' } };
  const swap = (symbol: string): Command => ({ type: 'swapInstance', id: 'free', symbol });

  it('gives an unresized one the size and the hug of the other component', () => {
    const editor = open(withFree('bS', HUG));
    kept(editor, label('free', 'Pay now'));
    kept(editor, large);
    // The label carries over by its layer path only when the names match.
    expect(sizingOf(editor, 'free')).toEqual(HUG);
    kept(editor, swap('chips'));
    expect(sizeOf(editor, 'free')).toEqual([130, 61]);
    // To a plain component, whose size it takes, and back.
    kept(editor, swap('holder'));
    expect(sizeOf(editor, 'free')).toEqual([260, 110]);
    kept(editor, swap('bL'));
    expect(sizeOf(editor, 'free')).toEqual([108, 38]);
    expect(sizingOf(editor, 'free')).toEqual(HUG);
  });

  it('gives hug to an unresized instance made before it could hug', () => {
    for (const source of ['bS', 'holder']) {
      const editor = open(withFree(source, undefined));
      kept(editor, swap('bL'));
      expect(sizeOf(editor, 'free')).toEqual([108, 38]);
      expect(sizingOf(editor, 'free')).toEqual(HUG);
    }
  });

  it('leaves a resized one its size and sizing', () => {
    const editor = open(withFree('bS', sized('fixed', 'hug'), { frame: box(0, 1400, 200, 28) }));
    kept(editor, swap('chips'));
    expect(sizeOf(editor, 'free')[0]).toBe(200);
    expect(sizingOf(editor, 'free')).toEqual(sized('fixed', 'hug'));
    kept(editor, swap('bS'));
    kept(editor, large);
    expect(sizeOf(editor, 'free')).toEqual([200, 38]);
  });
});

describe('V125-A13 a component that gains or loses auto layout (C4)', () => {
  it('makes its unresized instances hug in the same step, on every page', () => {
    const editor = open(base);
    kept(editor, { type: 'removeAutoLayout', ids: ['bS'] });
    // Their sizing stays and turns inert.
    expect(sizingOf(editor, 'one')).toEqual(HUG);
    kept(editor, resized(editor, 'one', 60, 40));
    for (const id of ['far', 'two']) {
      ok(editor, { type: 'setActivePage', id: id === 'far' ? 'page-2' : 'page-1' });
      ok(editor, {
        type: 'setLayout',
        ids: [id],
        layoutSizing: { horizontal: 'fixed', vertical: 'fixed' },
      });
    }
    kept(editor, { type: 'addAutoLayout', ids: ['bS'] });
    expect(sizingOf(editor, 'bS')).toEqual(HUG);
    expect(sizingOf(editor, 'far')).toEqual(HUG);
    expect(sizingOf(editor, 'two')).toEqual(HUG);
    expect(sizingOf(editor, 'one')).toEqual(sized('hug', 'fixed'));
    expect(sizeOf(editor, 'one')[1]).toBe(40);
  });
});

describe('V125-A13 the panel', () => {
  const sectionOf = (editor: Editor, ids: readonly string[]) => {
    const document = documentOf(editor);
    const nodes = ids.map((id) => document.nodes[id]!);
    const section = resizingSection(document, nodes);
    const read = (axis: 'horizontal' | 'vertical') => [
      section![axis].value,
      section![axis].choices.map(({ value }) => value).join(),
    ];
    return { section, across: section && read('horizontal'), down: section && read('vertical') };
  };
  const one = (value: string) => ({ state: 'one', value });

  it('offers Hug where the component hugs, also outside an auto layout frame', () => {
    const editor = open(withFree('chips', HUG));
    expect(sectionOf(editor, ['free'])).toMatchObject({
      // The component is fixed across, so this hug is not in effect.
      across: [one('fixed'), 'fixed'],
      down: [one('hug'), 'fixed,hug'],
    });
    expect(sectionOf(editor, ['one']).across).toEqual([one('hug'), 'fixed,hug,fill']);
    expect(sectionOf(editor, ['cButton']).across).toEqual([one('hug'), 'fixed,hug,fill']);
    expect(sectionOf(editor, ['one', 'free']).across).toEqual([{ state: 'mixed' }, 'fixed']);
    const plain = open(withFree('holder', undefined));
    expect(sectionOf(plain, ['free']).section).toBeNull();
  });

  it('shows Fixed after a hand resize and puts Hug back', () => {
    const editor = open(base);
    kept(editor, resized(editor, 'one', 200, 28));
    expect(sectionOf(editor, ['one']).across![0]).toEqual(one('fixed'));
    kept(editor, sizingCommand([nodeOf(editor, 'one')], 'horizontal', 'hug'));
    expect(sectionOf(editor, ['one']).across![0]).toEqual(one('hug'));
    expect(sizeOf(editor, 'one')).toEqual([60, 28]);
  });

  it('enables the limits of an instance on the axes that do not hug (H1)', () => {
    const editor = open(base);
    const enabled = () =>
      limitFields(documentOf(editor), [nodeOf(editor, 'one')])!.map((field) => field.enabled);
    expect(enabled()).toEqual([false, false, false, false]);
    ok(editor, resized(editor, 'one', 200, 28));
    expect(enabled().filter(Boolean)).toHaveLength(2);
  });
});

describe('V125-A13 what fails, and what is checked first', () => {
  it('fails without a text layouter only where a text must be measured (H10)', () => {
    const edit = (command: DocumentCommand) =>
      applyEdit(base, command, { ids: createCounterIdSource('n'), activePage: 'page-1' });
    expect(edit(label('one', 'Pay now'))).toMatchObject({
      ok: false,
      code: 'editor.no-text-layout',
    });
    const hidden = edit({
      type: 'setInstanceOverride',
      id: 'one',
      node: 'SIcon',
      props: { visible: false },
    });
    if (!hidden.ok) throw new Error(hidden.code);
    // 8, 20 and 8, held to the least width.
    expect(hidden.document.nodes.one!.frame.width).toBe(60);
    const dot = edit({
      type: 'setInstanceOverride',
      id: 'one',
      node: 'SDot',
      props: { visible: true },
    });
    expect(dot.ok && dot.document.nodes.one!.frame.width).toBe(66);
    // A fixed one needs none.
    const free = withFree('bS', undefined);
    expect(
      applyEdit(free, label('free', 'Pay now'), {
        ids: createCounterIdSource('n'),
        activePage: 'page-1',
      }).ok,
    ).toBe(true);
  });

  /** Expects `command` to fail so, with nothing measured or expanded. */
  const unmeasured = (document: DocumentV8, command: Command, code: string, at: string) => {
    const editor = open(document);
    const { expansions } = internalsOf(editor);
    const measured = vi.spyOn(ExpansionCache.prototype, 'sized');
    const inline = vi.spyOn(InstanceSizes.prototype, 'inline');
    const marked = vi.spyOn(InstanceSizes.prototype, 'marked');
    const before = [expansions.computed, expansions.roots, expansions.measures];
    fails(editor, command, code, at);
    expect([expansions.computed, expansions.roots, expansions.measures]).toEqual(before);
    expect(measured).not.toHaveBeenCalled();
    // The command does ask for a size.
    const asked = marked.mock.results.map(({ value }) => (value as Set<string>).size);
    expect(Math.max(inline.mock.calls.length, ...asked)).toBeGreaterThan(0);
  };

  it('answers a cycle, a depth and a cap before it measures anything (H11)', () => {
    unmeasured(
      base,
      { type: 'moveNodes', ids: ['three'], parent: 'bS', index: 0 },
      'editor.symbol-cycle',
      '/nodes/three/parent',
    );

    const tower = chain('g', 200, { leaf: {} });
    const nested = chain('h', 100, { sunk: { type: 'instance', symbol: 'bS' } });
    const built = nodesOf({ ...tower }, 'towers');
    const outer = nodesOf(nested, 'page-1');
    const deep = loaded(
      withTop(base, [Object.keys(nested)[0]!, 'towers'], {
        ...outer,
        sunk: hugging(base, 'sunk', 'h100', 'bS'),
        ...built,
        towers: {
          ...base.nodes.bL,
          id: 'towers',
          parent: 'page-1',
          variant: undefined,
          children: ['g1'],
        },
      }),
    );
    unmeasured(
      deep,
      { type: 'swapInstance', id: 'sunk', symbol: 'towers' },
      'document.invalid-field',
      '/nodes/sunk/parent',
    );

    // Each component holds two instances of the one before it.
    const doubled: Record<string, object> = {};
    const LAST = 11;
    for (let at = 0; at <= LAST; at += 1) {
      const source = at === 0 ? 'bS' : `d${at - 1}`;
      doubled[`d${at}`] = {
        ...base.nodes.bL,
        id: `d${at}`,
        parent: 'page-1',
        variant: undefined,
        children: [`left${at}`, `right${at}`],
      };
      for (const id of [`left${at}`, `right${at}`]) {
        doubled[id] = { ...base.nodes.one, id, parent: `d${at}`, symbol: source };
      }
    }
    const tops = Object.keys(doubled).filter((id) => id.startsWith('d'));
    // An instance of the largest one before the others, beside which no other fits.
    doubled.filling = { ...hugging(base, 'filling', 'page-1', 'bS'), symbol: `d${LAST}` };
    tops.push('filling');
    const many = loaded(withTop(base, tops, doubled));
    unmeasured(
      many,
      { type: 'swapInstance', id: 'one', symbol: `d${LAST}` },
      'editor.expansion-limit',
      '/nodes/one',
    );
  });
});

/** The nodes of nested specs of groups under `parent`. */
function nodesOf(specs: ReturnType<typeof chain>, parent: string): Record<string, object> {
  return Object.fromEntries(
    Object.entries(specs).flatMap(([id, { children, ...rest }]): [string, object][] => [
      [
        id,
        {
          ...base.nodes[children === undefined ? 'SDot' : 'gGroup'],
          layoutSizing: undefined,
          ...rest,
          ...(children === undefined ? {} : { children: Object.keys(children) }),
          id,
          name: id,
          parent,
          frame: box(0, 0, 10, 10),
        },
      ],
      ...Object.entries(nodesOf(children ?? {}, id)),
    ]),
  );
}

/** `document` with `nodes`, of which `top` stand first on its first page. */
function withTop(
  document: DocumentV8,
  top: readonly string[],
  nodes: Record<string, object>,
): DocumentV8 {
  const [page, ...rest] = document.pages;
  return {
    ...document,
    pages: [{ ...page!, children: [...top, ...page!.children] }, ...rest],
    nodes: { ...document.nodes, ...(nodes as Record<string, NodeV8>) },
  };
}

describe('V125-A14 what an edit pays for', () => {
  const spies = () => ({
    sized: vi.spyOn(ExpansionCache.prototype, 'sized'),
    scan: vi.spyOn(InstanceSizes.prototype as unknown as { followed: () => unknown }, 'followed'),
    caps: vi.spyOn(ExpansionCache.prototype, 'crossesCap'),
    documents: vi.spyOn(Draft.prototype, 'document'),
  });

  it('measures and scans nothing where no instance and no component changes', () => {
    const editor = open(base);
    const seen = spies();
    ok(editor, resized(editor, 'line', 320, 100));
    seen.documents.mockClear();
    ok(editor, { type: 'nudgeNodes', ids: ['line'], dx: 3, dy: 0 });
    // The one that every command makes.
    expect(seen.documents).toHaveBeenCalledTimes(1);
    ok(editor, { type: 'nudgeNodes', ids: ['one'], dx: 1, dy: 0 });
    for (const spy of [seen.sized, seen.scan, seen.caps]) expect(spy).not.toHaveBeenCalled();
  });

  it('measures the instances that reach a changed component once, on one document', () => {
    const editor = open(relaid(base, { hCard: {} }));
    const seen = spies();
    const steps = vi.spyOn(InstanceSizes.prototype, 'measure');
    ok(editor, { type: 'setText', id: 'SLabel', start: 0, end: 0, text: 'Now ' });
    const ids = steps.mock.calls.filter(([, round]) => round === 0).map(([step]) => step);
    // Those of the button, then the cards, then nothing: the holder is plain.
    expect(ids.map((step) => step.length)).toEqual([6, 3]);
    expect(ids.flat()).toHaveLength(new Set(ids.flat()).size);
    expect(steps.mock.calls.filter(([, round]) => round === 1).flatMap(([step]) => step)).toEqual(
      [],
    );
    expect(seen.caps).toHaveBeenCalledTimes(1);
    // For those that reach the button, and again since the cards changed with theirs.
    expect(seen.scan).toHaveBeenCalledTimes(2);
    // One for each step and the result.
    expect(seen.documents.mock.calls.length).toBeLessThanOrEqual(3);
  });
  it('measures the instances of a changed layout in a component on one document', () => {
    const ids = Array.from({ length: 12 }, (_, at) => `fill${at}`);
    const place = { layoutSizing: sized('fill', 'hug') };
    const column = {
      ...base.nodes.bL,
      id: 'column',
      name: 'column',
      parent: 'page-1',
      variant: undefined,
      children: ids,
      autoLayout: { ...(base.nodes.bL as SymbolNodeV8).autoLayout, direction: 'vertical' },
      layoutSizing: sized('fixed', 'hug'),
    };
    const copies = ids.map((id): [string, object] => [
      id,
      hugging(base, id, 'column', 'filled', [], place),
    ]);
    const editor = open(
      loaded(withTop(base, ['column'], { column, ...Object.fromEntries(copies) })),
    );
    const documents = vi.spyOn(Draft.prototype, 'document');
    const inline = vi.spyOn(InstanceSizes.prototype, 'inline');
    ok(editor, resized(editor, 'column', 90, 400));
    expect(inline.mock.calls.length).toBeGreaterThanOrEqual(12);
    // The state measured on, the one the order is read from, and the result.
    expect(documents.mock.calls.length).toBeLessThanOrEqual(3);
    expectKept(documentOf(editor));
  });

  it('follows a label through five components that hug', () => {
    const nodes: Record<string, object> = {};
    for (let at = 0; at < 5; at += 1) {
      const inner = at === 0 ? 'bS' : `level${at - 1}`;
      nodes[`level${at}`] = {
        ...base.nodes.bL,
        id: `level${at}`,
        parent: 'page-1',
        variant: undefined,
        children: [`in${at}`],
      };
      nodes[`in${at}`] = { ...hugging(base, `in${at}`, `level${at}`, 'bS'), symbol: inner };
    }
    nodes.outer = { ...hugging(base, 'outer', 'page-1', 'bS'), symbol: 'level4' };
    const top = Object.keys(nodes).filter((id) => !id.startsWith('in'));
    const editor = open(loaded(withTop(base, top, nodes)));
    const label = (text: string, end: number): Command => ({
      type: 'setText',
      id: 'SLabel',
      start: 0,
      end,
      text,
    });
    kept(editor, label('Pay now', 2));
    // 99 of the button and the side paddings of 14 of five levels.
    expect(sizeOf(editor, 'outer')[0]).toBe(99 + 5 * 28);
  });
});
