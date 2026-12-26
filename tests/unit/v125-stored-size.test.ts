import { overridePath, type DocumentV8, type FrameNodeV8 } from '@vector-studio/model';
import { describe, expect, it, vi } from 'vitest';
import type { DocumentCommand } from '../../packages/editor-core/src/types.js';
import { InstanceSizes } from '../../packages/editor-core/src/instance-sizes.js';
import type { Command, Editor } from '../../packages/editor-core/src/index.js';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import { box, loaded, newCache, runsOf } from '../support/v124-layout.js';
import { open } from '../support/v125-detach.js';
import { HUGGING, relaid, sized, write } from '../support/v125-layout.js';
import { expectKept, hugging, populated, row, stacked } from '../support/v125-stored.js';
import { documentOf, nodeOf, ok, oneStep } from '../support/v122-nested.js';

// V-125 unit U4 (docs/plans/viz-v125-layout-components-contract.md, section 6): every edit keeps
// the stored size of an instance that hugs at the size of its content. V125-A12.

const both = HUGGING.both!;
const base = populated(both);
const { autoLayout: LAYOUT } = row('row', '', []) as FrameNodeV8;
const widthOf = (editor: Editor, id: string) => nodeOf(editor, id).frame.width;
const placeOf = (editor: Editor, id: string) => {
  const { x, y, width, height } = nodeOf(editor, id).frame;
  return [x, y, width, height];
};
/** Runs `command` as one undo step and holds every instance that hugs to its content. */
const kept = (editor: Editor, command: Command): readonly string[] => {
  const ids = oneStep(editor, command);
  expectKept(documentOf(editor), command.type);
  return ids;
};
const label = (id: string, text: string, ...at: string[]): Command => ({
  type: 'setInstanceText',
  id,
  node: overridePath(at.length === 0 ? ['SLabel'] : at),
  runs: runsOf(text),
});
const typed = (id: string, text: string, end = 0): Command => ({
  type: 'setText',
  id,
  start: 0,
  end,
  text,
});

describe('V125-A12 a stored size follows the content', () => {
  it('grows with its label and moves the row beside it', () => {
    const editor = open(base);
    expect(placeOf(editor, 'two')).toEqual([75, 5, 60, 28]);
    kept(editor, label('one', 'Pay now'));
    expect(placeOf(editor, 'one')).toEqual([5, 5, 99, 28]);
    expect(placeOf(editor, 'two')).toEqual([114, 5, 60, 28]);
    expect(placeOf(editor, 'three')[0]).toBe(184);
    expect(widthOf(editor, 'line')).toBe(277);
    kept(editor, label('one', 'G'));
    // The least width of the button.
    expect(widthOf(editor, 'one')).toBe(60);
  });

  it('follows a text, a boolean and a swap property, a hidden layer, a variant and a swap', () => {
    const editor = open(base);
    const property = (id: string, name: string, value: never): Command => ({
      type: 'setInstanceProperty',
      id,
      property: name,
      value,
    });
    kept(editor, property('one', 'pLabel', 'Pay now' as never));
    expect(widthOf(editor, 'one')).toBe(99);
    kept(editor, property('one', 'pIcon', false as never));
    expect(widthOf(editor, 'one')).toBe(81);
    kept(editor, property('three', 'pKind', { symbol: 'bL' } as never));
    expect(placeOf(editor, 'three').slice(2)).toEqual([136, 100]);
    kept(editor, {
      type: 'setInstanceOverride',
      id: 'two',
      node: 'SDot',
      props: { visible: true },
    });
    expect(widthOf(editor, 'two')).toBe(66);
    kept(editor, { type: 'setInstanceVariant', id: 'two', values: { Size: 'Large' } });
    kept(editor, { type: 'swapInstance', id: 'one', symbol: 'card' });
    expect(placeOf(editor, 'one').slice(2)).toEqual([88, 90]);
  });

  it('follows a change of the component on every page and inside other components', () => {
    const editor = open(base);
    const widths = () => ['one', 'far', 'cButton', 'hButton'].map((id) => widthOf(editor, id));
    kept(editor, typed('SLabel', 'Now '));
    expect(widths()).toEqual([85, 85, 85, 85].map(() => widthOf(editor, 'one')));
    expect(widthOf(editor, 'one')).toBeGreaterThan(60);
    const grown = widthOf(editor, 'one');
    // The card grows with its button, and with it the card in the holder and in the rows.
    expect(['card', 'hCard', 'three', 'deep'].map((id) => widthOf(editor, id))).toEqual(
      Array.from({ length: 4 }, () => grown + 28),
    );
    expect(placeOf(editor, 'near')[0]).toBe(grown + 28 + 15);
    kept(editor, {
      type: 'setLayout',
      ids: ['bS'],
      autoLayout: { padding: [4, 20, 4, 20] },
    });
    expect(widths()).toEqual(Array.from({ length: 4 }, () => grown + 24));
    // Its sizing: a component that is fixed again makes the sizing of its instances inert.
    kept(editor, { type: 'setLayout', ids: ['bS'], layoutSizing: { horizontal: 'fixed' } });
    kept(editor, typed('SLabel', 'And '));
    expect(widths()).toEqual(Array.from({ length: 4 }, () => grown + 24));
    kept(editor, { type: 'setLayout', ids: ['bS'], layoutSizing: { horizontal: 'hug' } });
    expect(widthOf(editor, 'one')).toBeGreaterThan(grown + 24);
    expect(new Set(widths()).size).toBe(1);
  });

  it('follows a key through a card and through the card of a holder', () => {
    const editor = open(base);
    kept(editor, label('three', 'A longer label', 'cButton', 'SLabel'));
    expect(widthOf(editor, 'three')).toBe(164 + 28);
    ok(editor, { type: 'setActivePage', id: 'page-2' });
    kept(editor, label('deep', 'Pay now', 'cButton', 'SLabel'));
    expect(placeOf(editor, 'near')[0]).toBe(5 + 127 + 10);
    // The holder is plain: its instance keeps its size, what is in it does not.
    const { frame } = nodeOf(editor, 'held');
    kept(editor, label('held', 'Pay now', 'hCard', 'cButton', 'SLabel'));
    expect(nodeOf(editor, 'held').frame).toEqual(frame);
  });

  it('measures an instance again whose component another measure resized (H4)', () => {
    const editor = open(stacked(both));
    const rounds = vi.spyOn(InstanceSizes.prototype, 'measure');
    expect(nodeOf(editor, 'ofWide').frame.height).toBe(38);
    kept(editor, label('inStack', 'G'));
    expect(widthOf(editor, 'wide')).toBe(129);
    expect(nodeOf(editor, 'ofWide').frame.height).toBe(28);
    const second = rounds.mock.calls.filter(([, round]) => round === 1).flatMap(([ids]) => ids);
    rounds.mockRestore();
    expect(second).toEqual(['ofWide']);
  });

  it('measures without the overrides of a layer that the edit deletes', () => {
    const editor = open(base);
    kept(editor, label('one', 'Pay now'));
    kept(editor, { type: 'deleteNodes', ids: ['SLabel'] });
    expect(nodeOf(editor, 'one')).toMatchObject({ textOverrides: {}, frame: { width: 60 } });
  });

  it('writes nothing on a load, an undo or a redo', () => {
    const stale = {
      ...base,
      nodes: { ...base.nodes, far: { ...base.nodes.far!, frame: box(0, 0, 200, 28) } },
    } as DocumentV8;
    const editor = open(stale);
    expect(widthOf(editor, 'far')).toBe(200);
    ok(editor, label('one', 'Pay now'));
    ok(editor, { type: 'undo' });
    ok(editor, { type: 'redo' });
    // Neither does an edit that does not reach it.
    expect(widthOf(editor, 'far')).toBe(200);
    ok(editor, typed('SLabel', 'Now '));
    expect(widthOf(editor, 'far')).toBe(widthOf(editor, 'two'));
  });
});

/** `nodes` on the first page of `document`, a frame before its children, laid out. */
const on = (document: DocumentV8, nodes: Record<string, object>) => {
  const top = Object.entries(nodes).filter(
    ([, node]) => (node as { parent: string }).parent === 'page-1',
  );
  const made = {
    ...document,
    pages: document.pages.map((page, index) =>
      index > 0 ? page : { ...page, children: [...page.children, ...top.map(([id]) => id)] },
    ),
    nodes: { ...document.nodes, ...nodes },
  } as DocumentV8;
  const frames = Object.entries(nodes).filter(([, node]) => 'autoLayout' in node);
  return relaid(
    loaded(made),
    Object.fromEntries(
      frames.map(([id, node]) => {
        const { autoLayout } = node as { autoLayout: object };
        return [id, { autoLayout: { ...autoLayout, gap: 10 } }];
      }),
    ),
  );
};
/** A column of a fixed width with a button that fills it and hugs its height, and a badge. */
const column = (badge: object) =>
  on(both, {
    col: row('col', 'page-1', ['fill', 'mark'], {
      autoLayout: { ...LAYOUT, direction: 'vertical' },
      layoutSizing: sized('fixed', 'hug'),
      frame: box(0, 1200, 200, 40),
    }),
    fill: hugging(both, 'fill', 'col', 'filled', [write('one two three', 'fLabel')], {
      layoutSizing: sized('fill', 'hug'),
    }),
    mark: { ...badge, id: 'mark', name: 'mark', parent: 'col', layoutPosition: 'absolute' },
  });
const resize = (editor: Editor, id: string, width: number, height?: number): DocumentCommand => {
  const { frame } = nodeOf(editor, id);
  return {
    type: 'setFrames',
    frames: [{ id, frame: { ...frame, width, height: height ?? frame.height } }],
  };
};

describe('V125-A12 inside a layout', () => {
  const badge = {
    ...both.nodes.SDot,
    visible: true,
    frame: box(190, 10, 10, 10),
    constraints: { horizontal: 'end', vertical: 'end' },
  };

  it('is as high as its label at the width a gesture gives it, live', () => {
    const editor = open(column(badge));
    expect(placeOf(editor, 'fill')).toEqual([5, 5, 190, 30]);
    const { gesture } = internalsOf(editor);
    gesture.begin();
    const seen: number[][] = [];
    for (const width of [160, 100, 88]) {
      gesture.update(resize(editor, 'col', width));
      seen.push([...placeOf(editor, 'fill').slice(2), nodeOf(editor, 'col').frame.height]);
    }
    expect(seen).toEqual([
      [150, 30, 40],
      [90, 70, 80],
      [78, 70, 80],
    ]);
    gesture.commit();
    expectKept(documentOf(editor));
    expect(placeOf(editor, 'fill').slice(2)).toEqual([78, 70]);
    ok(editor, { type: 'undo' });
    expect(placeOf(editor, 'fill').slice(2)).toEqual([190, 30]);
  });

  it('leaves the instances of a component to the commit of a gesture in it (Q6)', () => {
    const editor = open(base);
    const { gesture } = internalsOf(editor);
    gesture.begin();
    gesture.update(resize(editor, 'SIcon', 52, 12));
    expect([widthOf(editor, 'bS'), widthOf(editor, 'one')]).toEqual([100 - 6, 60]);
    gesture.commit();
    expect(widthOf(editor, 'one')).toBe(94);
    expectKept(documentOf(editor));
  });

  it('moves an absolute layer once, from its start to the final size', () => {
    const editor = open(column(badge));
    kept(editor, resize(editor, 'col', 88));
    expect(nodeOf(editor, 'col').frame).toMatchObject({ width: 88, height: 80 });
    expect(placeOf(editor, 'mark')).toEqual([78, 50, 10, 10]);
  });

  it('keeps the size of its content under a scale or a stretching constraint', () => {
    for (const horizontal of ['scale', 'startEnd'] as const) {
      const absolute = hugging(both, 'mark', 'col', 'bS');
      const document = column({ ...absolute, constraints: { horizontal, vertical: 'scale' } });
      const editor = open(document);
      kept(editor, label('mark', 'Pay now'));
      expect(placeOf(editor, 'mark').slice(2)).toEqual([99, 28]);
      kept(editor, resize(editor, 'col', 300));
      expect(placeOf(editor, 'mark').slice(2)).toEqual([99, 28]);
    }
  });

  it('keeps the top left corner of a turned and of a flipped one', () => {
    for (const place of [{ rotation: Math.PI / 2 }, { rotation: 1 }, { flipX: true as const }]) {
      const editor = open(on(both, { free: hugging(both, 'free', 'page-1', 'bS', [], place) }));
      const corner = () => {
        const { frame, rotation } = nodeOf(editor, 'free');
        const [w, h] = [frame.width / 2, frame.height / 2];
        const [cos, sin] = [Math.cos(rotation), Math.sin(rotation)];
        return [frame.x + w - w * cos + h * sin, frame.y + h - w * sin - h * cos];
      };
      const before = corner();
      kept(editor, label('free', 'Pay now'));
      expect(widthOf(editor, 'free')).toBe(99);
      corner().forEach((at, axis) => expect(at).toBeCloseTo(before[axis]!, 9));
    }
  });

  it('takes a size of 1 where nothing shows', () => {
    const bare = relaid(both, {
      bS: { autoLayout: { ...LAYOUT, padding: [0, 0, 0, 0] }, layoutLimits: undefined },
      SIcon: { visible: false },
    });
    const editor = open(on(bare, { free: hugging(bare, 'free', 'page-1', 'bS') }));
    expect(widthOf(editor, 'free')).toBe(20);
    const hide: Command = {
      type: 'setInstanceOverride',
      id: 'free',
      node: 'SLabel',
      props: { visible: false },
    };
    oneStep(editor, hide);
    expect(placeOf(editor, 'free').slice(2)).toEqual([1, 1]);
  });

  it('measures one whose old size is an invalid picture of the changed component', () => {
    // A text at the size of the instance over the component's, over 200 times its own, is too large.
    const document = relaid(both, {
      bS: { layoutLimits: undefined },
      SIcon: { frame: box(0, 0, 5000, 5000) },
      note: {
        ...both.nodes.SLabel,
        propertyRefs: undefined,
        parent: 'bS',
        sizing: 'fixed',
        layoutPosition: 'absolute',
      },
      SLabel: { visible: false },
    });
    const editor = open(on(document, { free: hugging(document, 'free', 'page-1', 'bS') }));
    const stale = nodeOf(editor, 'free');
    kept(editor, resize(editor, 'SIcon', 10, 10));
    expect(placeOf(editor, 'free').slice(2)).toEqual([26, 18]);
    const { nodes } = documentOf(editor);
    const old = { ...documentOf(editor), nodes: { ...nodes, free: stale } };
    expect(newCache().validity(old, 'free')).toMatchObject({ ok: false });
  });
});
