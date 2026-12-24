// V-101 (docs/plans/viz-v101-component-list-swap-contract.md, section 2, V101-A1): the
// `swapInstance` command.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { validateDocument, serializeDocument, type DocumentV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
} from '../../packages/editor-core/src/index.js';

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-return -- fixtures are edited as untyped JSON */
type Json = Record<string, any>;
const GOOD = readFileSync(
  path.resolve(import.meta.dirname, '../fixtures/v37-variants/variants.v8.json'),
  'utf8',
);
const fl = (paint: Json) => [{ paint, visible: true, opacity: 1, blendMode: 'normal' }];
const GREEN = { r: 0, g: 1, b: 0, a: 1 };
const RED = { r: 1, g: 0, b: 0, a: 1 };

/**
 * The variants fixture (set `set1` of `sA` with `Box` r1 and text `Label` t1, and `sB`; the lone
 * `sP`; `inst1` of `sA`) with a second page holding the symbol `sQ` "Card", 80 by 50, whose
 * children are the rectangles `q1` "Box" and `q2` "Label".
 */
function build(edit: (value: Json) => void = () => {}): DocumentV8 {
  const value = JSON.parse(GOOD) as Json;
  const box = (id: string, name: string): Json => ({
    ...value.nodes.r1,
    id,
    name,
    parent: 'sQ',
    fills: fl(RED),
  });
  value.pages.push({ id: 'page-2', name: 'Parts', children: ['sQ'] });
  value.nodes.sQ = {
    ...value.nodes.sP,
    id: 'sQ',
    name: 'Card',
    parent: 'page-2',
    frame: { x: 0, y: 0, width: 80, height: 50 },
    children: ['q1', 'q2'],
  };
  value.nodes.q1 = box('q1', 'Box');
  value.nodes.q2 = box('q2', 'Label');
  value.nodes.inst1.overrides = { r1: { fills: fl(GREEN), opacity: 0.5 }, t1: { opacity: 0.25 } };
  edit(value);
  const result = validateDocument(value);
  if (!result.ok) throw new Error(`${result.code} at ${result.path}`);
  return result.document;
}
const editorOf = (document: DocumentV8 = build()): Editor =>
  createEditor({ document, ids: createCounterIdSource('n') });
const docOf = (target: Editor): DocumentV8 => target.query({ type: 'document' });
const textOf = (target: Editor): string => serializeDocument(docOf(target));
const depth = (target: Editor) => target.query({ type: 'history' }).undoDepth;
const node = (target: Editor, id: string): Json => docOf(target).nodes[id] as unknown as Json;
const swap = (id: unknown, symbol: unknown) => ({ type: 'swapInstance', id, symbol }) as Command;

function fails(target: Editor, command: Command, code: string, at?: string): void {
  const before = docOf(target);
  const steps = depth(target);
  expect(target.execute(command)).toEqual({
    ok: false,
    code,
    ...(at === undefined ? {} : { path: at }),
  });
  expect(docOf(target)).toBe(before);
  expect(depth(target)).toBe(steps);
}
/** Runs `command` as one undo step whose undo and redo restore the documents byte for byte. */
function oneStep(target: Editor, command: Command): void {
  const before = textOf(target);
  const steps = depth(target);
  const selection = target.getSnapshot().selection;
  expect(target.execute(command)).toEqual({ ok: true, ids: [] });
  expect(validateDocument(JSON.parse(textOf(target))).ok).toBe(true);
  expect(depth(target)).toBe(steps + 1);
  expect(target.getSnapshot().selection).toEqual(selection);
  const after = textOf(target);
  target.execute({ type: 'undo' });
  expect(textOf(target)).toBe(before);
  target.execute({ type: 'redo' });
  expect(textOf(target)).toBe(after);
}

describe('V101-A1 swapInstance', () => {
  it('swaps to a symbol of another page: size, name and overrides by layer path', () => {
    const target = editorOf();
    target.execute({ type: 'setSelection', ids: ['inst1'] });
    const was = node(target, 'inst1');
    oneStep(target, swap('inst1', 'sQ'));
    const instance = node(target, 'inst1');
    expect(instance.symbol).toBe('sQ');
    expect(instance.parent).toBe('page-1');
    // Everything but the source, the size and the overrides stays (V101-C3).
    const rest = (value: Json) =>
      Object.fromEntries(
        Object.entries(value).filter(
          ([key]) => !['symbol', 'frame', 'overrides', 'textOverrides'].includes(key),
        ),
      );
    expect(rest(instance)).toEqual(rest(was));
    // Unresized (100 by 40, as `sA`): the new source's size at the same top-left.
    expect(instance.frame).toEqual({ x: 0, y: 200, width: 80, height: 50 });
    // `Box` keeps its two fields; `Label` is no text node in `sQ`, but takes the opacity.
    expect(instance.overrides).toEqual({
      q1: { fills: fl(GREEN), opacity: 0.5 },
      q2: { opacity: 0.25 },
    });
    // The text override of `Label` has no text layer to move to.
    expect(instance.textOverrides).toEqual({});
  });

  it('keeps a text override on a text layer of the same path, and drops equal values', () => {
    const target = editorOf(
      build((value) => {
        value.nodes.q2 = { ...value.nodes.t1, id: 'q2', parent: 'sQ' };
        // The new `Box` already has the overridden opacity: that field is no override there.
        value.nodes.q1.opacity = 0.5;
      }),
    );
    const text = node(target, 'inst1').textOverrides.t1;
    oneStep(target, swap('inst1', 'sQ'));
    const instance = node(target, 'inst1');
    expect(instance.textOverrides).toEqual({ q2: text });
    expect(instance.overrides).toEqual({ q1: { fills: fl(GREEN) }, q2: { opacity: 0.25 } });
  });

  it('drops the overrides whose layer path the new source lacks', () => {
    const target = editorOf();
    // `sP` has no children.
    oneStep(target, swap('inst1', 'sP'));
    const instance = node(target, 'inst1');
    expect(instance.symbol).toBe('sP');
    expect(Object.hasOwn(instance, 'overrides')).toBe(false);
    expect(instance.textOverrides).toEqual({});
    expect(instance.frame).toEqual({ x: 0, y: 200, width: 60, height: 30 });
  });

  it('keeps the frame of a resized instance', () => {
    const target = editorOf(
      build((value) => {
        value.nodes.inst1.frame = { x: 5, y: 6, width: 300, height: 40 };
      }),
    );
    oneStep(target, swap('inst1', 'sQ'));
    expect(node(target, 'inst1').frame).toEqual({ x: 5, y: 6, width: 300, height: 40 });
  });

  it('renames an instance named as its source, and keeps a name the user gave', () => {
    // The fixture's instance is named `Button`, its source `Default`.
    const kept = editorOf();
    oneStep(kept, swap('inst1', 'sQ'));
    expect(node(kept, 'inst1').name).toBe('Button');
    const followed = editorOf(
      build((value) => {
        value.nodes.inst1.name = 'Default';
      }),
    );
    oneStep(followed, swap('inst1', 'sQ'));
    expect(node(followed, 'inst1').name).toBe('Card');
  });

  it('renames an instance that kept a variant\u2019s name through a variant switch', () => {
    const target = editorOf(
      build((value) => {
        value.nodes.inst1.name = 'Default';
      }),
    );
    target.execute({ type: 'setInstanceVariant', id: 'inst1', values: { State: 'Hover' } });
    expect(node(target, 'inst1')).toMatchObject({ symbol: 'sB', name: 'Default' });
    oneStep(target, swap('inst1', 'sP'));
    expect(node(target, 'inst1').name).toBe('Plain');
  });

  it('refuses a source that makes the tree too deep, with the document unchanged', () => {
    const target = editorOf(
      build((value) => {
        // `sQ` holds a chain of groups down to `q1`, deeper than a tree may be with an instance.
        const group = (id: string, parent: string, child: string): Json => {
          const made: Json = { ...value.nodes.r1, id, parent, type: 'group', children: [child] };
          for (const key of ['cornerRadii', 'fills', 'stroke']) delete made[key];
          return { ...made, blendMode: 'passThrough' };
        };
        const chain = 254;
        for (let i = 0; i < chain; i += 1) {
          value.nodes[`g${i}`] = group(
            `g${i}`,
            i === 0 ? 'sQ' : `g${i - 1}`,
            i === chain - 1 ? 'q1' : `g${i + 1}`,
          );
        }
        value.nodes.sQ.children = ['g0', 'q2'];
        value.nodes.q1.parent = `g${chain - 1}`;
      }),
    );
    // The instance three groups deep: its content would stand deeper than a tree may be.
    let inner = 'inst1';
    for (let i = 0; i < 3; i += 1) {
      const made = target.execute({ type: 'groupNodes', ids: [inner], kind: 'group' });
      if (!made.ok) throw new Error(made.code);
      inner = made.ids[0]!;
    }
    fails(target, swap('inst1', 'sQ'), 'document.invalid-field', '/nodes/inst1/parent');
    // The same source is taken by an instance at the page's root.
    target.execute({ type: 'createInstance', symbol: 'sP' });
    oneStep(target, swap(docOf(target).pages[0]!.children.at(-1)!, 'sQ'));
  });

  it('takes a variant by its ID, and a set as its first variant', () => {
    const target = editorOf();
    oneStep(target, swap('inst1', 'sB'));
    expect(node(target, 'inst1').symbol).toBe('sB');
    // `r1` and `r2` are both `Box`: the override moved; `Label` is missing in `sB`.
    expect(node(target, 'inst1').overrides).toEqual({ r2: { fills: fl(GREEN), opacity: 0.5 } });
    oneStep(target, swap('inst1', 'set1'));
    expect(node(target, 'inst1').symbol).toBe('sA');
    // From a free symbol into a set.
    target.execute({ type: 'createInstance', symbol: 'sP' });
    const lone = docOf(target).pages[0]!.children.at(-1)!;
    oneStep(target, swap(lone, 'set1'));
    expect(node(target, lone).symbol).toBe('sA');
    expect(node(target, lone).name).toBe('Default');
  });

  it('records no step for the current source, also named through its set', () => {
    const target = editorOf();
    const before = docOf(target);
    for (const symbol of ['sA', 'set1']) {
      expect(target.execute(swap('inst1', symbol))).toEqual({ ok: true, ids: [] });
      expect(docOf(target)).toBe(before);
      expect(depth(target)).toBe(0);
    }
  });

  it('refuses in the order of V101-C2', () => {
    const target = editorOf();
    fails(target, swap(5, 7), 'editor.invalid-command', '/id');
    fails(target, swap('inst1', 7), 'editor.invalid-command', '/symbol');
    fails(target, swap('zz', 'r1'), 'editor.unknown-node');
    fails(target, swap('inst1', 'zz'), 'editor.unknown-node');
    fails(target, swap('r1', 'r1'), 'editor.not-an-instance');
    fails(target, swap('inst1', 'r1'), 'editor.not-a-symbol');
    fails(target, swap('inst1', 'inst1'), 'editor.not-a-symbol');
    // An instance of another page than the active one is unknown, as for the other commands.
    target.execute({ type: 'setActivePage', id: 'page-2' });
    fails(target, swap('inst1', 'sQ'), 'editor.unknown-node');
  });
});
