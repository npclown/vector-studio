import type {
  DocumentV8,
  FrameNodeV8,
  InstanceNodeV8,
  NodeV8,
  SymbolNodeV8,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { applyEdit } from '../../packages/editor-core/src/edits.js';
import { createCounterIdSource } from '../../packages/editor-core/src/index.js';
import { ExpansionCache, expansionFailure } from '../../packages/editor-core/src/expansion.js';
import { detachedFrame } from '../../packages/editor-core/src/symbols.js';
import {
  TEXT,
  box,
  expansionOf,
  frameIn,
  geometry,
  loaded,
  runsOf,
  measure,
  newCache,
  withNodes,
  type Change,
} from '../support/v124-layout.js';
import { below, content, detaches, open, run } from '../support/v125-detach.js';
import {
  CASES,
  HUG,
  HUGGING,
  SOURCES,
  boxed,
  edited,
  generator,
  hide,
  hugsOf,
  layersOf,
  oracle,
  oracleSize,
  relaid,
  sized,
  swap,
  withBox,
  write,
  type Box,
} from '../support/v125-layout.js';

// V-125 unit U3 (docs/plans/viz-v125-layout-components-contract.md): instances that hug, in every
// expansion and in a detach. V125-A09 to A11. Nothing keeps the stored size yet (U4), so the tests
// write `hug` and the sizes into the documents.

const both = HUGGING.both!;
const filling = HUGGING.filling!;
const sizingIn = (document: DocumentV8, at: string, cache?: ExpansionCache) =>
  (expansionOf(document, cache).nodes.get(at) as InstanceNodeV8).layoutSizing;

/** Numbers to a millionth of a unit: turned frames anchored in one step or in several. */
const rounded = (value: unknown): unknown =>
  JSON.parse(
    JSON.stringify(value, (_key, at: unknown) =>
      typeof at === 'number' ? Number(at.toFixed(6)) : at,
    ),
  );

describe('V125-A09 the content of an instance that hugs', () => {
  it('makes a button as wide as its label, within the limits of its component alone', () => {
    const change = write('A longer label', 'SLabel');
    const limits = { minWidth: 400, maxHeight: 10 };
    const probe = {
      ...boxed(SOURCES, 'bS', [change], { layoutSizing: HUG }),
      layoutLimits: limits,
    };
    const document = loaded(withNodes(SOURCES, { probe }));
    const shown = expansionOf(document);
    // 12 characters of 10 and 2 spaces of 5, which is 130.
    expect(frameIn(shown, 'SLabel')).toEqual([26, 4, 130, 20]);
    expect(shown.size).toEqual({ width: 8 + 12 + 6 + 130 + 8, height: 28 });
    expect(document.nodes.probe!.frame).toMatchObject({ width: 60, height: 28 });
    // Without its icon 36, held to the component's 60.
    const small = expansionOf(withBox(SOURCES, 'bS', [hide('SIcon')], { layoutSizing: HUG }));
    expect(small.size).toEqual({ width: 60, height: 28 });
    expect(frameIn(small, 'SLabel')).toEqual([8, 4, 20, 20]);
  });

  it('keeps a filling child inert on an axis that hugs and gives it the room on a fixed one', () => {
    const card = (h: 'hug' | 'fixed') =>
      expansionOf(withBox(SOURCES, 'card', [], { layoutSizing: sized(h, 'hug') }));
    expect(frameIn(card('hug'), 'cLine')).toEqual(Object.values(SOURCES.nodes.cLine!.frame));
    expect(frameIn(card('fixed'), 'cLine')).toEqual([16, 74, 60, 2]);
    expect([card('hug').size, card('fixed').size]).toEqual([undefined, { width: 88, height: 90 }]);
  });

  it('is inert where the component does not hug', () => {
    // A plain component maps its content, and `chips` has a fixed width.
    const plain = withBox(SOURCES, 'holder', [], { width: 520, layoutSizing: HUG });
    expect(frameIn(expansionOf(plain), 'hBack')).toEqual([0, 0, 200, 50]);
    expect(expansionOf(plain)).not.toHaveProperty('size');
    const chips = expansionOf(withBox(SOURCES, 'chips', [], { width: 60, layoutSizing: HUG }));
    expect(chips.size!.width).toBe(60);
    expect(chips.size!.height).toBeGreaterThan(SOURCES.nodes.chips!.frame.height);
  });

  it.each([
    ['a label by its path', [write('Pay now', 'cButton', 'SLabel')], [16, 38, 99, 28]],
    ['an icon by its path', [hide('cButton', 'SIcon')], [16, 38, 60, 28]],
    ['a component', [swap('bL', 'cButton')], [16, 38, 108, 38]],
    [
      'a component by a property and a label in it',
      [{ ...swap('bL', 'cButton'), property: 'pKind' }, write('A', 'cButton', 'LLabel')],
      [16, 38, 68, 38],
    ],
  ] as const)('sizes the button of a card that changes %s', (_name, changes, frame) => {
    for (const cache of [newCache(), newCache()]) {
      const shown = expansionOf(withBox(both, 'card', changes, { layoutSizing: HUG }), cache);
      expect(frameIn(shown, 'cButton')).toEqual(frame);
      expect(shown.size!.width).toBe(28 + frame[2]);
      expect(cache.fallbacks).toBe(0);
    }
  });

  it('sizes a changed button inside a plain component too', () => {
    const shown = expansionOf(withBox(both, 'holder', [write('Pay now', 'hButton', 'SLabel')]));
    expect(frameIn(shown, 'hButton')).toEqual([20, 10, 99, 28]);
    expect(frameIn(shown, 'hButton', 'SLabel')).toEqual([26, 4, 65, 20]);
    expect(frameIn(shown, 'hBack')).toEqual([0, 0, 100, 50]);
    // Held by neither size limit of its own.
    const held = edited(both, { hButton: { layoutLimits: { maxWidth: 70 } } });
    const wide = expansionOf(withBox(held, 'holder', [write('Pay now', 'hButton', 'SLabel')]));
    expect(frameIn(wide, 'hButton')).toEqual([20, 10, 99, 28]);
  });

  it('refits a group around a button that grows, and turns it about its top left corner', () => {
    const { placed } = HUGGING;
    const shown = expansionOf(withBox(placed!, 'grouped', [write('Pay now', 'gCopy', 'SLabel')]));
    expect(frameIn(shown, 'gCopy').slice(2)).toEqual([99, 28]);
    const [x, , width] = frameIn(shown, 'gCopy');
    expect(frameIn(shown, 'gGroup')[2]).toBe(x! + width!);
    const corner = (node: NodeV8) => {
      const { x: left, y: top, width: w, height: h } = node.frame;
      const [cos, sin] = [Math.cos(node.rotation), Math.sin(node.rotation)];
      return [left + w / 2 - (cos * w - sin * h) / 2, top + h / 2 - (sin * w + cos * h) / 2].map(
        (at) => Number(at.toFixed(6)),
      );
    };
    const turned = expansionOf(withBox(placed!, 'holder', [write('Pay now', 'hButton', 'SLabel')]));
    expect(frameIn(turned, 'hButton').slice(2)).toEqual([99, 28]);
    expect(corner(turned.nodes.get('hButton')!)).toEqual(corner(placed!.nodes.hButton!));
  });

  it('measures a copy at the width its row gives it', () => {
    const height = (width: number) =>
      frameIn(expansionOf(withBox(filling, 'card', [], { width })), 'cButton').slice(2);
    expect(height(228)).toEqual([200, 30]);
    // 78 wide its label has 50 and takes two lines.
    expect(height(106)).toEqual([78, 50]);
    // The card itself follows in its height.
    const hugging = expansionOf(
      withBox(filling, 'card', [], { width: 106, layoutSizing: sized('fixed', 'hug') }),
    );
    expect(hugging.size).toEqual({ width: 106, height: filling.nodes.card!.frame.height + 20 });
  });

  it('draws a stored size that disagrees unscaled, from the top left corner', () => {
    const cache = newCache();
    for (const width of [20, 200]) {
      const document = withBox(SOURCES, 'bS', [], { width, layoutSizing: HUG });
      const shown = expansionOf(document, cache);
      // The frames of the component, though the plain result scales them.
      for (const [id, node] of shown.nodes) expect(node).toBe(document.nodes[id]);
      expect(shown.size).toEqual({ width: 60, height: 28 });
      const changed = [write('Go on', 'SLabel')];
      const longer = withBox(SOURCES, 'bS', changed, { width, layoutSizing: HUG });
      expect(frameIn(expansionOf(longer, cache), 'SLabel')).toEqual([26, 4, 45, 20]);
      // Turned over in the stored box.
      const flipped = withBox(SOURCES, 'bS', [], { width, flipX: true, layoutSizing: HUG });
      expect(frameIn(expansionOf(flipped, cache), 'SIcon')).toEqual([width - 20, 8, 12, 12]);
    }
    // Also where those frames disagree with the layout of the component.
    const label = SOURCES.nodes.SLabel!;
    const moved = withNodes(SOURCES, { SLabel: { ...label, frame: { ...label.frame, x: 33 } } });
    const kept = expansionOf(withBox(moved, 'bS', [], { width: 90, layoutSizing: HUG }), cache);
    expect(frameIn(kept, 'SLabel')).toEqual([33, 4, 20, 20]);
    expect(cache.fallbacks).toBe(0);
    // A copy that nothing changes keeps its stored size, its content unscaled.
    const stale = edited(both, { hButton: { frame: box(20, 10, 90, 28) } });
    const holder = expansionOf(withBox(stale, 'holder'), cache);
    expect(frameIn(holder, 'hButton')).toEqual([20, 10, 90, 28]);
    expect(frameIn(holder, 'hButton', 'SLabel')).toEqual([26, 4, 20, 20]);
    // One that the instance changes takes the right one.
    const right = expansionOf(withBox(stale, 'holder', [hide('hButton', 'SDot')]), cache);
    expect(frameIn(right, 'hButton')).toEqual([20, 10, 60, 28]);
  });

  it('shows a button fixed in a resized plain component, laid out in the mapped box', () => {
    const { width, height } = both.nodes.holder!.frame;
    const document = withBox(both, 'holder', [], { width: width * 2, height: height * 2 });
    const shown = expansionOf(document);
    expect(frameIn(shown, 'hButton')).toEqual([40, 20, 120, 56]);
    expect(frameIn(shown, 'hButton', 'SIcon')).toEqual([8, 22, 12, 12]);
    expect(frameIn(shown, 'hBack')).toEqual([0, 0, 200, 100]);
    expect(sizingIn(document, 'hButton')).toBeUndefined();
    // On both axes, whichever the map changes.
    expect(
      sizingIn(withBox(both, 'holder', [], { height: height * 2 }), 'hButton'),
    ).toBeUndefined();
    expect(sizingIn(withBox(both, 'holder'), 'hButton')).toEqual(HUG);
    // An inert one is left as it is.
    const inert = edited(both, { hButton: { symbol: 'framed' } });
    expect(sizingIn(withBox(inert, 'holder', [], { width: 520 }), 'hButton')).toEqual(HUG);
  });

  it('swaps between plain components and those with auto layout (H9)', () => {
    const swapped = (base: DocumentV8, symbol: string, change: object = {}) => {
      const document = edited(base, { hButton: change });
      const { nodes } = expansionOf(withBox(document, 'holder', [swap(symbol, 'hButton')]));
      const { frame, layoutSizing } = nodes.get('hButton') as InstanceNodeV8;
      return [frame.width, frame.height, layoutSizing];
    };
    const plain = { symbol: 'gone', frame: box(20, 10, 50, 40), layoutSizing: undefined };
    const {
      autoLayout: _layout,
      layoutSizing: _sizing,
      ...rest
    } = SOURCES.nodes.framed as unknown as Record<string, unknown>;
    void [_layout, _sizing];
    const added = {
      ...rest,
      id: 'gone',
      children: [],
      parent: 'page-1',
      frame: box(0, 1300, 50, 40),
    };
    const base = loaded(withNodes(both, { gone: added }));
    // Unresized, it takes the size of the other one and hugs where that one does.
    expect(swapped(base, 'bL', plain)).toEqual([108, 38, HUG]);
    expect(swapped(base, 'chips', plain)).toEqual([130, 61, sized('fixed', 'hug')]);
    expect(swapped(base, 'bL', { ...plain, layoutSizing: sized('fill', 'fixed') })).toEqual([
      108,
      38,
      sized('fill', 'hug'),
    ]);
    // A stored `hug` that turns inert stays; it is no size of its own that keeps it resized.
    expect(swapped(base, 'gone')).toEqual([50, 40, HUG]);
    expect(swapped(base, 'bL', { frame: box(20, 10, 95, 28) })).toEqual([108, 38, HUG]);
    // Nor is a size that its label gives it, whatever the other one's sizing is.
    const labelled = {
      frame: box(20, 10, 99, 28),
      textOverrides: { SLabel: { runs: runsOf('Pay now') } },
    };
    expect(swapped(base, 'framed', labelled).slice(0, 2)).toEqual([100, 40]);
    expect(swapped(base, 'chips', labelled).slice(0, 2)).toEqual([130, 61]);
    // Resized, it keeps its size and sizing.
    const wide = { frame: box(20, 10, 95, 28), layoutSizing: sized('fixed', 'hug') };
    expect(swapped(base, 'filled', wide).slice(0, 1)).toEqual([95]);
    expect(swapped(base, 'filled', wide)[2]).toEqual(sized('fixed', 'hug'));
    expect(swapped(base, 'bL', { ...plain, frame: box(20, 10, 51, 40) })).toEqual([
      51,
      40,
      undefined,
    ]);
  });

  it('gives a size of 1 where nothing shows, which is a valid one', () => {
    const bare = relaid(both, {
      bS: {
        autoLayout: {
          ...(SOURCES.nodes.bS as FrameNodeV8).autoLayout,
          padding: [0, 0, 0, 0],
        },
        layoutLimits: undefined,
      },
      hButton: { frame: box(20, 10, 38, 20) },
      cButton: { frame: box(16, 38, 38, 20) },
    });
    const none = ['SIcon', 'SLabel'];
    const nested = none.map((id) => hide('hButton', id));
    const cache = newCache();
    const inside = withBox(bare, 'holder', nested);
    expect(frameIn(expansionOf(inside, cache), 'hButton')).toEqual([20, 10, 1, 1]);
    const document = withBox(
      bare,
      'bS',
      none.map((id) => hide(id)),
      { width: 1, height: 1, layoutSizing: HUG },
    );
    expect(expansionFailure(document, cache)).toBeNull();
    expect(expansionOf(document, cache).size).toEqual({ width: 0, height: 0 });
    expect(cache.fallbacks).toBe(0);
  });

  it('agrees with an equal frame in 2,000 random runs', () => {
    let measured = 0;
    let hugging = 0;
    const own = [undefined, HUG, HUG, sized('hug', 'fixed'), sized('fixed', 'hug')];
    for (const [name, base] of Object.entries(HUGGING)) {
      const { pick, changesOf, placeOf } = generator(125, base);
      // A constraint resizes these copies. The engine keeps the size of an equal frame with
      // nothing in it there, where an instance has its padding (V125-X1): they keep a label.
      const constrained = ['aCopy', 'aInner', 'bCopy'];
      const kept = ({ at, visible }: Change) =>
        visible !== false || !constrained.includes(at[0]!) || !at.at(-1)!.endsWith('Label');
      for (let round = 0; round < 500; round += 1) {
        const source = pick(Object.keys(CASES));
        const changes = changesOf(source).filter(kept);
        const layoutSizing = pick([...own, sized('fill', 'hug')]);
        const place: Box = {
          ...placeOf(source),
          ...(layoutSizing === undefined ? {} : { layoutSizing }),
        };
        const cache = newCache();
        const probe = boxed(base, source, changes, place);
        const compare = name === 'placed' ? rounded : (value: unknown) => value;
        const at = `${name} ${round}: ${source} ${JSON.stringify({ changes, place })}`;
        const shown = expansionOf(withNodes(base, { probe }), cache);
        expect(compare(geometry(shown)), at).toEqual(compare(oracle(base, probe, changes)));
        expect(cache.fallbacks, at).toBe(0);
        measured += cache.sizes;
        if (!hugsOf(base, probe).includes(true)) {
          expect(shown.size, at).toBeUndefined();
        } else if (shown.size !== undefined) {
          expect(compare(shown.size), at).toEqual(compare(oracleSize(base, probe, changes)));
          hugging += 1;
        }
      }
    }
    expect(measured).toBeGreaterThan(400);
    expect(hugging).toBeGreaterThan(400);
  }, 60_000);

  it('holds no size limit of an instance in its row on an axis that hugs (H1)', () => {
    const row = { ...boxed(SOURCES, 'bS', [], { layoutSizing: HUG }), parent: 'bar' };
    const document = relaid(SOURCES, {
      probe: { ...row, layoutLimits: { minWidth: 200, maxHeight: 10 } },
    });
    expect(document.nodes.probe!.frame).toMatchObject({ width: 60, height: 28 });
    const inert = relaid(SOURCES, {
      probe: { ...row, layoutSizing: undefined, layoutLimits: { minWidth: 200, maxHeight: 10 } },
    });
    expect(inert.nodes.probe!.frame).toMatchObject({ width: 200, height: 10 });
  });
});

describe('V125-A10 what is measured and kept', () => {
  const LEVELS = 8;
  /** `level0` holds an instance of `level1`, and so on; the last one holds the button. */
  const chain = (() => {
    const nodes: Record<string, object> = {};
    for (let level = 0; level < LEVELS - 1; level += 1) {
      const inner = level === LEVELS - 2 ? 'bS' : `level${level + 1}`;
      const pad = 2 * (LEVELS - 1 - level);
      nodes[`level${level}`] = {
        ...SOURCES.nodes.bS,
        id: `level${level}`,
        parent: 'page-1',
        variant: undefined,
        layoutLimits: undefined,
        frame: box(0, 1300 + 100 * level, 60 + pad, 28 + pad),
        autoLayout: { ...(SOURCES.nodes.bS as FrameNodeV8).autoLayout, padding: [1, 1, 1, 1] },
        children: [`in${level}`],
      };
      nodes[`in${level}`] = {
        ...both.nodes.hButton,
        id: `in${level}`,
        parent: `level${level}`,
        symbol: inner,
        frame: box(1, 1, 60 + pad - 2, 28 + pad - 2),
      };
    }
    const document = withNodes(both, nodes);
    const page = document.pages[0]!;
    const children = page.children.filter((id) => !id.startsWith('in'));
    return loaded({ ...document, pages: [{ ...page, children }] });
  })();
  const path = Array.from({ length: LEVELS - 1 }, (_, level) => `in${level}`);

  it('measures each level of a path once', () => {
    const cache = newCache();
    const change = write('Pay now', ...path, 'SLabel');
    const document = withBox(chain, 'level0', [change], { layoutSizing: HUG });
    const shown = expansionOf(document, cache);
    expect(frameIn(shown, ...path).slice(2)).toEqual([99, 28]);
    expect(shown.size).toEqual({ width: 99 + 14, height: 28 + 14 });
    // Every level but the outermost, whose own layout is the eighth.
    expect([cache.sizes, cache.roots, cache.measures]).toEqual([LEVELS - 1, LEVELS, 1]);
    const before = [cache.sizes, cache.roots, cache.computed];
    expect(expansionOf(document, cache)).toBe(shown);
    expect([cache.sizes, cache.roots, cache.computed]).toEqual(before);
  });

  it('measures again when only what a copy reaches changes', () => {
    const cache = newCache();
    const at = (
      document: DocumentV8,
      source: string,
      changes: readonly Change[],
      place: Box,
      copy = 'cButton',
    ) => {
      const probe = boxed(document, source, changes, place);
      const made = withNodes(document, { probe });
      const shown = expansionOf(made, cache);
      expect(geometry(shown)).toEqual(geometry(expansionOf(made)));
      return frameIn(shown, copy).slice(2);
    };
    // Every other node stays the same object, which is what the cache compares.
    const fixedIn = (document: DocumentV8, id: string) =>
      withNodes(document, { [id]: { ...document.nodes[id], layoutSizing: undefined } });
    // The component is set to Hug at an unchanged size.
    const fixed = fixedIn(both, 'bS');
    const longer = [write('Pay now', 'cButton', 'SLabel')];
    expect(at(fixed, 'card', longer, {})).toEqual([60, 28]);
    expect(at(both, 'card', longer, {})).toEqual([99, 28]);
    // So is the target of a swap.
    const large = [swap('bL', 'cButton'), write('A longer label', 'cButton', 'LLabel')];
    expect(at(fixedIn(both, 'bL'), 'card', large, {})).toEqual([108, 38]);
    expect(at(both, 'card', large, {})).toEqual([188, 38]);
    // A fixed copy at its component's size hugs only once the target of its swap does.
    const plainCopy = relaid(both, { cButton: { layoutSizing: undefined } });
    expect(at(fixedIn(plainCopy, 'bL'), 'card', large, {})).toEqual([108, 38]);
    expect(at(plainCopy, 'card', large, {})).toEqual([188, 38]);
    // The target of a swap two levels down, which the card between them is measured by.
    const deep = [
      swap('bL', 'hCard', 'cButton'),
      write('A longer label', 'hCard', 'cButton', 'LLabel'),
    ];
    expect(at(both, 'holder', deep, {}, 'hCard')[0]).toBe(216);
    expect(at(fixedIn(both, 'bL'), 'holder', deep, {}, 'hCard')[0]).toBe(136);
    // A layer in it changes.
    const swapped = [swap('filled', 'cButton'), write('Pay', 'cButton', 'fLabel')];
    expect(at(both, 'card', swapped, {})).toEqual([98, 30]);
    const padded = relaid(both, { fIcon: { visible: false } });
    expect(at(padded, 'card', swapped, {})).toEqual([80, 30]);
    // A copy that only its row resizes, by a longer label of its component.
    const narrow = { width: 106 };
    expect(at(filling, 'card', [], narrow)).toEqual([78, 50]);
    const label = filling.nodes.fLabel as { runs: readonly object[] };
    const runs = [{ ...label.runs[0], text: 'Save it all now' }];
    const longerLabel = withNodes(filling, { fLabel: { ...filling.nodes.fLabel, runs } });
    expect(at(longerLabel, 'card', [], narrow)).toEqual([78, 90]);
    expect(at(filling, 'card', [], narrow)).toEqual([78, 50]);
  });

  it('gives what a new cache gives after any changes of the instance and its components', () => {
    for (const [name, base] of Object.entries(HUGGING)) {
      const { pick, changesOf, placeOf } = generator(6, base);
      const sizings = [undefined, HUG, sized('hug', 'fixed'), sized('fill', 'hug')];
      for (const source of ['card', 'holder', 'badge', 'grouped']) {
        const cache = newCache();
        let document = base;
        let probe = boxed(base, source, []);
        for (let round = 0; round < 60; round += 1) {
          const kind = pick(['changes', 'place', 'source', 'layer', 'copy'] as const);
          if (kind === 'changes') {
            probe = { ...boxed(base, source, changesOf(source)), frame: probe.frame };
          } else if (kind === 'place') {
            const { frame } = boxed(base, source, [], placeOf(source));
            probe = { ...probe, frame, layoutSizing: pick(sizings) } as InstanceNodeV8;
          } else if (kind === 'source') {
            const id = pick(['bS', 'bL', 'card', 'filled']);
            document = withNodes(document, {
              [id]: { ...base.nodes[id], layoutSizing: pick([HUG, HUG, sized('fixed', 'hug')]) },
            });
          } else if (kind === 'layer') {
            const layer = pick([...layersOf(base, 'bS'), ...layersOf(base, 'filled')]);
            document = withNodes(document, {
              [layer.id]: { ...layer, visible: pick([true, false]) },
            });
          } else {
            const id = pick(['cButton', 'hButton', 'hCard']);
            document = withNodes(document, {
              [id]: { ...base.nodes[id], layoutSizing: pick(sizings) },
            });
          }
          const made = withNodes(document, { probe });
          const at = `${name} ${source} ${round}`;
          // Sizes that no longer fit can make the plain result invalid.
          const valid = newCache().validity(made, 'probe')!;
          if (!valid.ok) {
            expect(cache.expand(made, 'probe'), at).toEqual(valid);
            continue;
          }
          const [kept, fresh] = [expansionOf(made, cache), expansionOf(made)];
          expect(geometry(kept), at).toEqual(geometry(fresh));
          expect(kept.size, at).toEqual(fresh.size);
          for (const [id, node] of fresh.nodes) expect(kept.nodes.get(id), at).toEqual(node);
        }
      }
    }
  }, 60_000);

  it('measures a copy again in a new text layout generation', () => {
    let generation = 1;
    let factor = 1;
    const cache = new ExpansionCache(undefined, {
      layout: (node) => ({ ...measure(node), height: measure(node).height * factor }),
      generation: () => generation,
    });
    const document = withBox(both, 'holder', [write('Pay now', 'hButton', 'SLabel')]);
    expect(frameIn(expansionOf(document, cache), 'hButton')).toEqual([20, 10, 99, 28]);
    generation = 2;
    factor = 2;
    expect(frameIn(expansionOf(document, cache), 'hButton')).toEqual([20, 10, 99, 48]);
  });

  it('measures nothing for a document without hug', () => {
    const { pick, changesOf, placeOf } = generator(3);
    const cache = newCache();
    for (let round = 0; round < 100; round += 1) {
      const source = pick(['bS', 'card', 'badge']);
      const changes = changesOf(source).filter(({ symbol }) => symbol === undefined);
      const probe = boxed(SOURCES, source, changes, placeOf(source));
      expect(expansionOf(withNodes(SOURCES, { probe }), cache)).not.toHaveProperty('size');
    }
    expect([cache.sizes, cache.sizesReused]).toEqual([0, 0]);
  });
});

describe('V125-A11 detach', () => {
  const frameOf = (document: DocumentV8, id: string) => document.nodes[id] as FrameNodeV8;

  it('keeps hug, takes the limits of the component and starts at the content size', () => {
    for (const source of ['bS', 'filled', 'card', 'badge', 'grouped']) {
      const { layoutLimits } = SOURCES.nodes[source] as FrameNodeV8;
      for (const changes of CASES[source]!) {
        for (const place of [{}, { width: 40, height: 200, rotation: 1 }]) {
          const probe = {
            ...boxed(both, source, changes, { ...place, layoutSizing: HUG }),
            layoutLimits: { minWidth: 500, maxHeight: 3 },
          };
          const document = loaded(withNodes(both, { probe }));
          const expansion = expansionOf(document);
          const { width, height } = expansion.size ?? probe.frame;
          for (const [after, id] of detaches(document, source)) {
            const frame = frameOf(after, id);
            const at = `${source} ${JSON.stringify({ changes, place })}`;
            expect([frame.type, frame.layoutSizing], at).toEqual(['frame', HUG]);
            expect(frame.layoutLimits, at).toEqual(layoutLimits);
            expect(rounded([frame.frame.width, frame.frame.height]), at).toEqual(
              rounded([width, height]),
            );
            expect(below(after, id), at).toEqual(content(document, expansion));
          }
        }
      }
    }
  });

  it('places an absolute child once from a stale size', () => {
    const document = withBox(SOURCES, 'badge', [write('A long mail', 'aWord')], {
      width: 300,
      layoutSizing: HUG,
    });
    const shown = expansionOf(document);
    const badge = frameIn(shown, 'aBadge');
    expect(badge[0]).toBe(shown.size!.width - 22);
    for (const [after, id] of detaches(document, 'badge')) {
      const names = Object.fromEntries(
        frameOf(after, id).children.map((child) => [after.nodes[child]!.name, child]),
      );
      expect(Object.values(after.nodes[names.aBadge!]!.frame)).toEqual(badge);
      expect(after.nodes[id]!.frame).toMatchObject({ x: 50, y: 900, ...shown.size });
    }
  });

  it('is fixed on an axis where hug is inert, and keeps the limits its size meets there', () => {
    const limits = { minWidth: 20, maxWidth: 50, minHeight: 400 };
    const probe = {
      ...boxed(SOURCES, 'chips', [], { width: 60, layoutSizing: HUG }),
      layoutLimits: limits,
    };
    for (const [after, id] of detaches(loaded(withNodes(SOURCES, { probe })), 'chips')) {
      expect(frameOf(after, id).layoutSizing).toEqual(sized('fixed', 'hug'));
      expect(frameOf(after, id).layoutLimits).toEqual({ minWidth: 20 });
    }
    const plain = withBox(both, 'holder', [], { layoutSizing: HUG });
    for (const [after, id] of detaches(plain, 'holder')) {
      expect(after.nodes[id]).not.toHaveProperty('layoutSizing');
    }
  });

  it('gives up the layout of a flipped one in its stored box', () => {
    const document = withBox(SOURCES, 'bS', [], { width: 90, flipX: true, layoutSizing: HUG });
    for (const [after, id] of detaches(document, 'bS')) {
      const frame = frameOf(after, id);
      expect(frame).not.toHaveProperty('autoLayout');
      expect(frame).not.toHaveProperty('layoutSizing');
      expect(frame.frame).toMatchObject({ width: 90, height: 28 });
      expect(below(after, id)).toEqual(content(document, expansionOf(document)));
    }
  });

  it('keeps the stored size where the plain result is shown', () => {
    // An extension refuses the laid-out label and not the scaled one.
    const cache = new ExpansionCache(
      (node) =>
        node.id === 'SLabel' && node.frame.width === 45 && node.frame.x === 26
          ? { code: 'editor.invalid-command', path: '/' }
          : null,
      TEXT,
    );
    const changes = [write('Go on', 'SLabel')];
    const document = withBox(SOURCES, 'bS', changes, { width: 90, layoutSizing: HUG });
    const shown = expansionOf(document, cache);
    expect([cache.fallbacks, shown.size]).toEqual([1, undefined]);
    const frame = detachedFrame(
      document.nodes.probe as InstanceNodeV8,
      SOURCES.nodes.bS as SymbolNodeV8,
      'probe',
      'page-1',
      [],
      shown.size,
    );
    expect(frame).toMatchObject({ frame: { width: 90 }, layoutSizing: HUG });
  });

  it('keeps hug on the copies, and fixes those that the map of a plain component resized', () => {
    const copies = (after: DocumentV8, id: string) =>
      Object.fromEntries(
        frameOf(after, id).children.map((child) => [after.nodes[child]!.name, after.nodes[child]!]),
      ) as Record<string, FrameNodeV8>;
    for (const [place, sizing] of [
      [{}, HUG],
      [{ width: 400 }, undefined],
    ] as const) {
      const document = withBox(both, 'holder', [], place);
      const shown = content(document, expansionOf(document));
      const [after] = detaches(document, 'holder')[0]!;
      const { hButton, hCard } = copies(after, 'probe');
      expect([hButton!.type, hButton!.layoutSizing]).toEqual(['instance', sizing]);
      expect(hCard!.layoutSizing).toEqual(sizing);
      expect(below(after, 'probe')).toEqual(shown);
      // Detached in turn, its component gone too.
      const both2 = run(open(document), { type: 'deleteNodes', ids: ['holder', 'buttons'] });
      const inTurn = copies(both2, 'probe').hButton!;
      expect([inTurn.type, inTurn.layoutSizing]).toEqual(['frame', sizing]);
      expect(inTurn.autoLayout).toBeDefined();
      expect(below(both2, 'probe')).toEqual(shown);
    }
  });
});

describe('V125 hug between units U3 and U4', () => {
  it('is set by setLayout, drawn, and changes no stored size', () => {
    const document = withBox(SOURCES, 'bS', [write('Go on', 'SLabel')]);
    const result = applyEdit(
      document,
      { type: 'setLayout', ids: ['probe'], layoutSizing: HUG },
      { ids: createCounterIdSource('n'), activePage: 'page-1', layout: measure },
    );
    if (!result.ok) throw new Error(result.code);
    expect(result.document.nodes.probe).toMatchObject({
      layoutSizing: HUG,
      frame: { width: 60, height: 28 },
    });
    expect(expansionOf(result.document).size).toEqual({ width: 79, height: 28 });
  });
});
