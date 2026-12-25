import type {
  DocumentV8,
  FrameNodeV8,
  NodeV8,
  SymbolNodeV8,
  TextNodeV8,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type DocumentCommand,
  type Editor,
} from '../../packages/editor-core/src/index.js';
import { autoLayoutOf, layoutFrame } from '../../packages/editor-core/src/auto-layout.js';
import { Draft } from '../../packages/editor-core/src/draft.js';
import { applyEdit } from '../../packages/editor-core/src/edits.js';
import {
  ExpansionCache,
  expansionFailure,
  type Expansion,
} from '../../packages/editor-core/src/expansion.js';
import { SceneProjector, projectPage } from '../../packages/editor-core/src/projector.js';
import { TextLayoutCache } from '../../packages/editor-core/src/text.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { RecordingRenderer } from '../support/p5-recording-renderer.js';
import {
  box,
  expansionOf,
  frameIn,
  geometry,
  loaded,
  measure,
  newCache,
  runsOf,
  withNodes,
  type Change,
} from '../support/v124-layout.js';
import { SOURCES, boxed, layersOf, oracle, withBox, type Box } from '../support/v125-layout.js';

// V-125 unit U2 (docs/plans/viz-v125-layout-components-contract.md): the content of an instance of
// a component with auto layout is laid out in the instance's box, and its detach. V125-A04 to A07.

const hide = (...at: string[]): Change => ({ at, visible: false });
const show = (...at: string[]): Change => ({ at, visible: true });
const write = (text: string, ...at: string[]): Change => ({ at, text });
const swap = (symbol: string, ...at: string[]): Change => ({ at, symbol });

const edited = (document: DocumentV8, changes: Record<string, object>): DocumentV8 =>
  loaded(
    withNodes(
      document,
      Object.fromEntries(
        Object.entries(changes).map(([id, change]) => [id, { ...document.nodes[id], ...change }]),
      ),
    ),
  );
const sizeOf = (source: string) => SOURCES.nodes[source]!.frame;

/** The layers that an instance shows as another object than the stored one. */
const changed = (document: DocumentV8, cache = newCache()): string[] =>
  [...expansionOf(document, cache).nodes.values()]
    .filter((node) => node !== document.nodes[node.id])
    .map(({ id }) => id);

/** Compares an instance of `source` with the oracle; how often a component's own layout ran. */
function agrees(source: string, changes: readonly Change[], place: Box, read = true): number {
  const cache = newCache();
  const probe = boxed(SOURCES, source, changes, place);
  const document = read ? withBox(SOURCES, source, changes, place) : withNodes(SOURCES, { probe });
  const shown = geometry(expansionOf(document, cache));
  expect(cache.fallbacks).toBe(0);
  expect(shown).toEqual(oracle(SOURCES, probe, changes));
  return cache.roots;
}

const PLACES: readonly Box[] = [
  {},
  { width: 40, height: 20 },
  { width: 90 },
  { height: 75 },
  { width: 333.5, height: 211, flipX: true, rotation: 1 },
  { width: 150, height: 90, flipY: true },
  { width: 150, height: 90, flipX: true, flipY: true },
];
const CASES: Record<string, readonly (readonly Change[])[]> = {
  bS: [[], [write('A longer label', 'SLabel')], [show('SDot'), hide('SIcon')]],
  bL: [[], [{ ...write('', 'LLabel'), property: 'pLabel' }]],
  filled: [[], [write('one two three', 'fLabel')], [hide('fLabel')]],
  card: [
    [],
    [show('cFoot'), { ...swap('bL', 'cButton'), property: 'pKind' }],
    [write('Pay now', 'cButton', 'SLabel'), hide('cTitle')],
    [swap('bL', 'cButton'), show('cButton', 'LDot'), { ...write('T', 'cTitle') }],
  ],
  chips: [[], [write('a very long chip', 'w2')], [hide('w3'), hide('w1')]],
  badge: [[], [write('A long mail', 'aWord')], [hide('aIcon'), hide('aBar')], [hide('aPane')]],
  framed: [[], [hide('pSide')], [write('ab cd ef gh', 'pText')]],
  turned: [[], [write('Turned', 't2')], [hide('t1')]],
  grouped: [[], [write('Tags', 'gLabel'), write('bbb', 'gB')], [hide('gDot'), hide('gA')]],
  holder: [[], [write('Pay', 'hCard', 'cButton', 'SLabel')], [swap('bL', 'hButton')]],
  full: [[], [write('Filled', 'uLabel')]],
  tall: [[], [hide('l1')], [hide('l3')]],
};

/** Seeded random instances of the components. */
function generator(seed: number) {
  let state = seed;
  const random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
  const words = ['', 'a', 'Go', 'Label text', 'aaaa bbbb', 'one two three four five', '한글 글자'];
  /** By the property the layer follows for `field`, half of the times it follows one. */
  const bound = (change: Change, field: string): Change => {
    const refs = (SOURCES.nodes[change.at[0]!] as { propertyRefs?: Record<string, string> })
      .propertyRefs;
    const property = change.at.length === 1 && random() < 0.5 ? refs?.[field] : undefined;
    return property === undefined ? change : { ...change, property };
  };
  const changesOf = (symbol: string, above: readonly string[] = []): Change[] =>
    layersOf(SOURCES, symbol).flatMap((node) => {
      const at = [...above, node.id];
      const out: Change[] = [];
      if (random() < 0.15) out.push(bound({ at, visible: !node.visible }, 'visible'));
      if (node.type === 'text' && random() < 0.35) {
        out.push(bound({ at, text: pick(words) }, 'text'));
      }
      if (node.type !== 'instance') return out;
      let component = node.symbol;
      if (component === 'bS' && random() < 0.4) {
        component = pick(['bL', 'filled']);
        out.push(bound({ at, symbol: component }, 'symbol'));
      }
      return random() < 0.6 ? [...out, ...changesOf(component, at)] : out;
    });
  const placeOf = (source: string): Box => {
    const size = sizeOf(source);
    const along = (own: number) =>
      pick([own, own, own * 0.6, own * 1.5, own + 13, own * 2.25, own * 4]);
    return {
      width: along(size.width),
      height: along(size.height),
      ...(random() < 0.2 ? { rotation: pick([1, Math.PI / 2]) } : {}),
      ...(random() < 0.25 ? { flipX: true } : {}),
      ...(random() < 0.25 ? { flipY: true } : {}),
    };
  };
  return { pick, changesOf, placeOf };
}

describe('V125-A04 the content is laid out in the box of the instance', () => {
  it('keeps the padding, the gap and the sizes of a stretched and of a narrow button', () => {
    const cache = newCache();
    // 8 + 12 + 6 + 20 + 8, its label centred on the other axis.
    const wide = expansionOf(withBox(SOURCES, 'bS', [], { width: 200, height: 60 }), cache);
    expect(frameIn(wide, 'SIcon')).toEqual([8, 24, 12, 12]);
    expect(frameIn(wide, 'SLabel')).toEqual([26, 20, 20, 20]);
    const narrow = expansionOf(withBox(SOURCES, 'bS', [], { width: 40, height: 20 }), cache);
    expect(frameIn(narrow, 'SLabel')).toEqual([26, 0, 20, 20]);
    expect((narrow.nodes.get('SLabel') as { runs: unknown }).runs).toEqual(runsOf('Go'));
    // The centred and end-aligned one: 90 of content in 172.
    const large = expansionOf(withBox(SOURCES, 'bL', [], { width: 200, height: 60 }), cache);
    expect(frameIn(large, 'LIcon')).toEqual([60, 31, 20, 20]);
    expect(frameIn(large, 'LLabel')).toEqual([90, 31, 50, 20]);
    expect([cache.roots, cache.layouts, cache.fallbacks]).toEqual([3, 3, 0]);
  });

  it('gives the room to a child that fills an axis the component hugs', () => {
    const wide = expansionOf(withBox(SOURCES, 'filled', [], { width: 300 }));
    expect(frameIn(wide, 'fLabel')).toEqual([23, 5, 272, 20]);
    const narrow = expansionOf(withBox(SOURCES, 'filled', [], { width: 78, height: 90 }));
    // 50 wide it needs two lines.
    expect(frameIn(narrow, 'fLabel')).toEqual([23, 5, 50, 40]);
    // Also at the component's own size (X2 (3)): the component keeps its line at 40.
    const own = expansionOf(withBox(SOURCES, 'card'));
    expect(frameIn(own, 'cLine')).toEqual([16, 74, 60, 2]);
    expect(own.nodes.get('cTitle')).toEqual(SOURCES.nodes.cTitle);
  });

  it('breaks the lines of a wrapping row for the width it has', () => {
    const rows = (width: number) => {
      const shown = expansionOf(withBox(SOURCES, 'chips', [], { width }));
      return ['w1', 'w2', 'w3', 'w4', 'w5'].map((id) => frameIn(shown, id)[1]);
    };
    expect(new Set(rows(400)).size).toBe(1);
    // The third, whose smallest share is 1, has room beside the fourth.
    expect(rows(60)).toEqual([3, 30, 57, 57, 90]);
  });

  it('places the absolute children once, from the stored size to the final one', () => {
    const { width, height } = sizeOf('badge');
    const [x, y] = Object.values(SOURCES.nodes.aBadge!.frame);
    const changes = [write('Longer mail\nin two', 'aPane', 'aWord')].map((change) => ({
      ...change,
      at: ['aWord'],
    }));
    const shown = expansionOf(
      withBox(SOURCES, 'badge', changes, { width: width + 60, height: height + 40 }),
    );
    expect(frameIn(shown, 'aBadge')).toEqual([x! + 60, y, 10, 10]);
    // The pane gets 60 more width from the root and 20 more height from its text.
    expect(frameIn(shown, 'aPane')).toEqual([26, 6, 110, 52]);
    const [markX, markY] = Object.values(SOURCES.nodes.aMark!.frame);
    expect(frameIn(shown, 'aMark')).toEqual([markX! + 60, markY! + 20, 6, 6]);
  });

  it('measures a changed text that is a direct child, and one in a direct child group', () => {
    const cache = newCache();
    const box = { width: 200 };
    const button = expansionOf(withBox(SOURCES, 'bS', [write('Go on', 'SLabel')], box), cache);
    expect(frameIn(button, 'SLabel')[2]).toBe(45);
    const tag = expansionOf(withBox(SOURCES, 'grouped', [write('Longer tag', 'gLabel')]), cache);
    const [, , words] = frameIn(tag, 'gLabel');
    // The column keeps its width and its children their right end.
    expect(frameIn(tag, 'gGroup')).toEqual([32 - words!, 2, words, 35]);
    expect(cache.measures).toBe(2);
    // An absolute one is not read.
    const free = edited(SOURCES, { SLabel: { layoutPosition: 'absolute' } });
    const other = newCache();
    const shown = expansionOf(withBox(free, 'bS', [write('Go on', 'SLabel')], box), other);
    expect([frameIn(shown, 'SLabel')[2], other.measures]).toEqual([20, 0]);
  });

  it('closes up at the component size round a layer hidden by an override or a property', () => {
    for (const property of [undefined, 'pIcon']) {
      const change = { ...hide('SIcon'), ...(property === undefined ? {} : { property }) };
      const shown = expansionOf(withBox(SOURCES, 'bS', [change]));
      expect(frameIn(shown, 'SLabel')).toEqual([8, 4, 20, 20]);
    }
  });

  it('keeps every frame where every participant is hidden, and scales nothing', () => {
    const changes = [hide('SIcon'), hide('SLabel')];
    const place = { width: 120, height: 56 };
    const shown = expansionOf(withBox(SOURCES, 'bS', changes, place));
    for (const id of ['SIcon', 'SLabel', 'SDot']) {
      expect(shown.nodes.get(id)!.frame).toEqual(SOURCES.nodes[id]!.frame);
    }
  });

  it('turns the laid-out content over in a flipped instance', () => {
    const shown = expansionOf(withBox(SOURCES, 'bS', [], { width: 200, height: 28, flipX: true }));
    expect(frameIn(shown, 'SIcon')).toEqual([180, 8, 12, 12]);
    expect(frameIn(shown, 'SLabel')).toEqual([154, 4, 20, 20]);
    expect(shown.nodes.get('SLabel')).toMatchObject({ flipX: true });
  });

  it('lays out a nested instance in the box that the level above gives it', () => {
    // A plain component maps its button's box; the button's content is not scaled.
    const { width, height } = sizeOf('holder');
    const shown = expansionOf(
      withBox(SOURCES, 'holder', [], { width: width * 2, height: height * 2 }),
    );
    expect(frameIn(shown, 'hButton')).toEqual([40, 20, 120, 56]);
    expect(frameIn(shown, 'hButton', 'SIcon')).toEqual([8, 22, 12, 12]);
    expect(frameIn(shown, 'hCard', 'cButton', 'SLabel')).toEqual([26, 4, 20, 20]);
    expect(frameIn(shown, 'hBack')).toEqual([0, 0, 200, 100]);
    // Unresized, only the filling line of the card moves.
    expect(changed(withBox(SOURCES, 'holder'))).toEqual([]);
  });

  it('closes a gap inside a nested instance where nothing else is pending', () => {
    const base = edited(SOURCES, { cLine: { layoutSizing: undefined } });
    const cache = newCache();
    const shown = expansionOf(withBox(base, 'card', [hide('cButton', 'SIcon')]), cache);
    expect(frameIn(shown, 'cButton', 'SLabel')).toEqual([8, 4, 20, 20]);
    expect(frameIn(shown, 'cButton')).toEqual([16, 38, 60, 28]);
    expect(cache.fallbacks).toBe(0);
  });

  it('keeps the objects of the component where nothing is pending, also over stale frames', () => {
    const stale = edited(SOURCES, { SLabel: { frame: { x: 33, y: 1, width: 20, height: 20 } } });
    const cache = newCache();
    for (const document of [withBox(SOURCES, 'bS'), withBox(stale, 'bS')]) {
      const shown = expansionOf(document, cache);
      for (const [id, node] of shown.nodes) expect(node).toBe(document.nodes[id]);
    }
    // A colour and a layer hidden before and after wake nothing.
    const coloured = withBox(stale, 'bS', [hide('SDot')]);
    const painted = edited(coloured, {
      probe: { overrides: { SIcon: { opacity: 0.5 }, SDot: { visible: false } } },
    });
    expect(frameIn(expansionOf(painted, cache), 'SLabel')).toEqual([33, 1, 20, 20]);
    // Nor does an absolute child that the instance shows.
    const free = edited(stale, { SDot: { layoutPosition: 'absolute' } });
    expect(changed(withBox(free, 'bS', [show('SDot')]), cache)).toEqual(['SDot']);
    // Nor a hidden nested instance that takes the size of another component.
    const tucked = edited(SOURCES, {
      cTitle: { frame: box(22, 10, 50, 20) },
      cButton: { visible: false },
      cLine: { layoutSizing: undefined },
    });
    const swapped = expansionOf(withBox(tucked, 'card', [swap('bL', 'cButton')]), cache);
    expect(frameIn(swapped, 'cButton').slice(2)).toEqual([108, 38]);
    expect(frameIn(swapped, 'cTitle')).toEqual([22, 10, 50, 20]);
    expect([cache.roots, cache.layouts]).toEqual([0, 0]);
    expect(frameIn(expansionOf(withBox(stale, 'bS', [], { width: 61 })), 'SLabel')[0]).toBe(26);
  });

  for (const [source, lists] of Object.entries(CASES)) {
    it(`agrees with an equal frame: ${source}`, () => {
      for (const changes of lists) for (const place of PLACES) agrees(source, changes, place);
    });
  }

  it('agrees in 2,000 random runs', () => {
    const { pick, changesOf, placeOf } = generator(125);
    let roots = 0;
    for (let round = 0; round < 2000; round += 1) {
      const source = pick(Object.keys(CASES));
      const changes = changesOf(source);
      const place = placeOf(source);
      try {
        if (agrees(source, changes, place, false) > 0) roots += 1;
      } catch (error) {
        throw new Error(`round ${round}: ${source} ${JSON.stringify({ changes, place })}`, {
          cause: error,
        });
      }
    }
    expect(roots).toBeGreaterThan(1200);
  }, 60_000);
});

/** `document` with `id` as the component it was before V-125: without auto layout. */
function plainComponents(document: DocumentV8): DocumentV8 {
  const nodes = Object.entries(document.nodes).map(([id, node]) => {
    if (node.type !== 'symbol') return [id, node];
    const { autoLayout: _layout, layoutSizing: _sizing, layoutLimits: _limits, ...rest } = node;
    void [_layout, _sizing, _limits];
    return [id, rest];
  });
  return { ...document, nodes: Object.fromEntries(nodes) as Record<string, NodeV8> };
}

describe('V125-A05 validity and the fallback', () => {
  it('judges every instance as before, whatever its layout', () => {
    const { pick, changesOf, placeOf } = generator(5);
    let refused = 0;
    for (let round = 0; round < 400; round += 1) {
      const source = pick(Object.keys(CASES));
      const place = { ...placeOf(source), ...pick([{}, {}, { width: 0 }, { height: 300_000 }]) };
      const probe = boxed(SOURCES, source, changesOf(source), place);
      const document = withNodes(SOURCES, { probe });
      const cache = newCache();
      const result = cache.validity(document, 'probe')!;
      const before = new ExpansionCache().validity(plainComponents(document), 'probe')!;
      expect(result.ok).toBe(before.ok);
      if (result.ok && before.ok) {
        expect(geometry(result.expansion)).toEqual(geometry(before.expansion));
      } else {
        expect(result).toEqual(before);
        expect(cache.expand(document, 'probe')).toEqual(before);
        refused += 1;
      }
      expect(expansionFailure(document, cache)?.code).toBe(
        before.ok ? undefined : 'editor.invalid-expansion',
      );
      expect([cache.layouts, cache.measures]).toEqual([0, 0]);
    }
    expect(refused).toBeGreaterThan(50);
  });

  it('shows the plain result whole where the laid-out one is invalid', () => {
    // A row 50,000 wide whose last child fills it: an instance of a component of 1 by 1 with a text
    // of size 20, which 50,000 times the width scales past the largest text size.
    const base = loaded({
      ...SOURCES,
      pages: [{ ...SOURCES.pages[0]!, children: [...SOURCES.pages[0]!.children, 'dot', 'row'] }],
      nodes: {
        ...SOURCES.nodes,
        dot: {
          ...SOURCES.nodes.framed,
          id: 'dot',
          name: 'dot',
          children: ['word'],
          autoLayout: undefined,
          frame: box(0, 0, 1, 1),
        },
        word: {
          ...SOURCES.nodes.pText,
          id: 'word',
          parent: 'dot',
          sizing: 'fixed',
          frame: box(0, 0, 1, 1),
        },
        row: {
          ...SOURCES.nodes.framed,
          id: 'row',
          children: ['beside', 'last'],
          frame: box(0, 0, 50_000, 11),
        },
        beside: {
          ...SOURCES.nodes.pSide,
          id: 'beside',
          parent: 'row',
          frame: box(5, 5, 49_875, 1),
        },
        last: {
          ...SOURCES.nodes.hButton,
          id: 'last',
          parent: 'row',
          symbol: 'dot',
          frame: box(49_885, 5, 110, 1),
          layoutSizing: { horizontal: 'fill', vertical: 'fixed' },
        },
      },
    });
    const document = withBox(base, 'row', [hide('beside')]);
    expect(expansionFailure(document, newCache())).toBeNull();
    const cache = newCache();
    const shown = expansionOf(document, cache);
    expect([cache.roots, cache.fallbacks]).toEqual([1, 1]);
    expect(frameIn(shown, 'last')).toEqual([49_885, 5, 110, 1]);
    expect(expansionOf(document, cache)).toBe(shown);
    expect(cache.fallbacks).toBe(1);
    const narrower = withBox(base, 'row', [hide('beside')], { width: 20_000 });
    expect(frameIn(expansionOf(narrower, cache), 'last')).toEqual([5, 5, 19_990, 1]);
    expect(cache.fallbacks).toBe(1);

    // The same with a plain frame there, which fills both axes and scales the text in it: the root
    // layout itself makes a text invalid, and does not send it to the layouter.
    const scale = { horizontal: 'scale', vertical: 'scale' };
    const paned = withNodes(base, {
      row: { ...base.nodes.row, frame: box(0, 0, 50_000, 5_010), children: ['beside', 'pane'] },
      pane: {
        ...SOURCES.nodes.aBack,
        id: 'pane',
        parent: 'row',
        children: ['words'],
        layoutPosition: undefined,
        layoutSizing: { horizontal: 'fill', vertical: 'fill' },
        frame: box(49_885, 5, 110, 1),
      },
      words: {
        ...SOURCES.nodes.pText,
        id: 'words',
        parent: 'pane',
        sizing: 'autoWidth',
        constraints: scale,
        frame: box(0, 0, 110, 1),
      },
      last: { ...base.nodes.last, parent: 'page-1' },
    });
    const free = loaded({
      ...paned,
      pages: [{ ...base.pages[0]!, children: [...base.pages[0]!.children, 'last'] }],
    });
    const other = newCache();
    const kept = expansionOf(withBox(free, 'row', [hide('beside')]), other);
    expect([other.roots, other.fallbacks, other.measures]).toEqual([1, 1, 0]);
    expect(frameIn(kept, 'pane')).toEqual([49_885, 5, 110, 1]);
    expect(frameIn(kept, 'words')).toEqual([0, 0, 110, 1]);
  });

  it('checks what the root layout changed', () => {
    // The scaled label is larger than 20, so only the laid-out one is refused.
    const cache = new ExpansionCache((node) => {
      const label = node as TextNodeV8;
      return node.id === 'fLabel' && node.frame.width > 250 && label.runs[0]!.size === 20
        ? { code: 'editor.invalid-command', path: '/' }
        : null;
    });
    const document = withBox(SOURCES, 'filled', [], { width: 300 });
    const plain = cache.validity(document, 'probe')!;
    if (!plain.ok) throw new Error('no plain expansion');
    expect(expansionOf(document, cache)).toBe(plain.expansion);
    expect([cache.roots, cache.fallbacks]).toEqual([1, 1]);
  });
});

describe('V125-A06 the text layouter and reuse', () => {
  it('lays out without a layouter and measures nothing', () => {
    const cache = new ExpansionCache();
    const changes = [write('one two three', 'fLabel'), hide('fIcon')];
    const shown = expansionOf(withBox(SOURCES, 'filled', changes, { width: 60 }), cache);
    expect(frameIn(shown, 'fLabel')).toEqual([5, 5, 50, 20]);
    expect([cache.roots, cache.measures, cache.fallbacks]).toEqual([1, 0, 0]);
  });

  it('expands again what measured a text, in a new generation', () => {
    let generation = 1;
    let factor = 1;
    const cacheOf = () =>
      new ExpansionCache(undefined, {
        layout: (node) => ({ ...measure(node), height: measure(node).height * factor }),
        generation: () => generation,
      });
    const cache = cacheOf();
    // The first measures only in the root layout, in a text it does not change; the second none.
    const document = withNodes(SOURCES, {
      one: { ...boxed(SOURCES, 'filled', [], { width: 78 }), id: 'one' },
      two: { ...boxed(SOURCES, 'bS', [], { width: 78 }), id: 'two' },
      three: { ...boxed(SOURCES, 'holder', [write('Pay', 'hButton', 'SLabel')]), id: 'three' },
    });
    const ids = ['one', 'two', 'three'];
    const first = ids.map((id) => expansionOf(document, cache, id));
    expect(frameIn(first[0]!, 'fLabel')).toEqual([23, 5, 50, 40]);
    expect(ids.map((id) => expansionOf(document, cache, id))).toEqual(first);
    generation = 2;
    factor = 2;
    const second = ids.map((id) => expansionOf(document, cache, id));
    expect(frameIn(second[0]!, 'fLabel')).toEqual([23, 5, 50, 80]);
    expect(second[1]).toBe(first[1]);
    expect(second.map(geometry)).toEqual(
      ids.map((id) => geometry(expansionOf(document, cacheOf(), id))),
    );
  });

  it('recomputes the children an override names, and the root layout once', () => {
    const cache = newCache();
    const counts = () => [cache.computed, cache.layouts, cache.roots, cache.measures];
    const step = (changes: readonly Change[], place: Box) => {
      const before = counts();
      expansionOf(withNodes(SOURCES, { probe: boxed(SOURCES, 'badge', changes, place) }), cache);
      return counts().map((count, i) => count - before[i]!);
    };
    const place = { width: 200 };
    expect(step([], place)).toEqual([4, 2, 1, 0]);
    const text = write('Mails', 'aWord');
    // The pane by its step, then the root and the pane in it.
    expect(step([text], place)).toEqual([1, 3, 1, 1]);
    // Its step holds while other children, the size or the flips change (X8).
    expect(step([text, hide('aIcon')], place)).toEqual([1, 2, 1, 0]);
    expect(step([text, hide('aIcon')], { width: 220 })).toEqual([4, 2, 1, 0]);
    expect(step([text, hide('aIcon')], { width: 220, flipX: true })).toEqual([4, 2, 1, 0]);
    // An equal instance, as after a move.
    expect(step([text, hide('aIcon')], { width: 220, flipX: true })).toEqual([0, 2, 1, 0]);
  });

  it('gives what a new cache gives after any changes of the instance and its component', () => {
    const { pick, changesOf, placeOf } = generator(68);
    for (const source of ['bS', 'badge', 'grouped', 'card', 'holder']) {
      const cache = newCache();
      let base = SOURCES;
      let probe = boxed(base, source, []);
      for (let round = 0; round < 60; round += 1) {
        const kind = pick(['changes', 'place', 'source', 'layer'] as const);
        if (kind === 'changes')
          probe = { ...boxed(base, source, changesOf(source)), frame: probe.frame };
        else if (kind === 'place') {
          const { frame, flipX, flipY } = boxed(base, source, [], placeOf(source));
          const { flipX: _x, flipY: _y, ...rest } = probe;
          void [_x, _y];
          probe = { ...rest, frame, ...(flipX ? { flipX } : {}), ...(flipY ? { flipY } : {}) };
        } else if (kind === 'source') {
          const id = pick([source, 'bS', 'card']);
          const {
            autoLayout: _layout,
            layoutSizing: _s,
            layoutLimits: _l,
            ...rest
          } = base.nodes[id] as NodeV8 & Record<string, unknown>;
          void [_layout, _s, _l];
          base = withNodes(base, { [id]: pick([rest, SOURCES.nodes[id]!]) });
        } else {
          const layer = pick(layersOf(SOURCES, source));
          base = withNodes(base, { [layer.id]: { ...layer, visible: pick([true, false]) } });
        }
        const document = withNodes(base, { probe });
        expect(geometry(expansionOf(document, cache)), `${source} ${round}`).toEqual(
          geometry(expansionOf(document)),
        );
      }
    }
  });
});

describe('V125-A07 detach', () => {
  type Layer = readonly [name: string, look: unknown];
  // The first layout of the frame can change the last bit beside a rotated layer.
  const look = ({ frame, visible, rotation }: NodeV8) => ({
    frame: Object.values(frame).map((at) => Number(at.toFixed(9))),
    visible,
    rotation,
  });
  /** The layers an expansion shows, in paint order. */
  const content = (document: DocumentV8, { nodes, nested }: Expansion): Layer[] =>
    [...nodes.values()].flatMap((node): Layer[] => {
      const inner = nested.get(node.id);
      return [[node.name, look(node)], ...(inner === undefined ? [] : content(document, inner))];
    });
  /** The same of the layers below `id`, of which some instances may be frames now. */
  const below = (document: DocumentV8, id: string): Layer[] => {
    const node = document.nodes[id]!;
    if (!('children' in node)) return [];
    return node.children.flatMap((child): Layer[] => {
      const layer = document.nodes[child]!;
      const inside =
        layer.type === 'instance'
          ? content(document, expansionOf(document, undefined, child))
          : below(document, child);
      return [[layer.name, look(layer)], ...inside];
    });
  };
  const open = (document: DocumentV8): Editor =>
    createEditor({
      document,
      ids: createCounterIdSource('n'),
      textLayout: createFakeTextLayout(),
    });
  const run = (editor: Editor, command: Command): DocumentV8 => {
    const result = editor.execute(command);
    if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
    return editor.getSnapshot().document;
  };
  const EMPTY = loaded({
    schemaVersion: 8,
    id: 'other',
    pages: [{ id: 'page-1', name: 'Page 1', children: [] }],
    nodes: {},
  });
  /** `probe` detached by the command, by deleting its component and by a paste elsewhere. */
  const detaches = (document: DocumentV8, source: string): (readonly [DocumentV8, string])[] => {
    const from = open(document);
    run(from, { type: 'copy', ids: ['probe'] });
    const text = from.query({ type: 'clipboard' }) as string;
    const pasted = run(open(EMPTY), { type: 'paste', text });
    return [
      [run(open(document), { type: 'detachInstances', ids: ['probe'] }), 'probe'],
      [run(open(document), { type: 'deleteNodes', ids: [source] }), 'probe'],
      [pasted, pasted.pages[0]!.children[0]!],
    ];
  };
  /** Whether laying out every auto-layout frame again changes nothing but a last bit. */
  const settled = (document: DocumentV8): void => {
    const draft = new Draft(document);
    for (const [id, node] of Object.entries(document.nodes).reverse()) {
      if (autoLayoutOf(node) === null) continue;
      layoutFrame({ tree: draft, measure }, id);
    }
    for (const [id, node] of Object.entries(document.nodes)) {
      expect(look(draft.node(id)!), id).toEqual(look(node));
    }
  };

  it('keeps the auto layout, the picture and the order of the layers', () => {
    for (const [source, lists] of Object.entries(CASES)) {
      if (source === 'full') continue;
      for (const changes of lists) {
        for (const place of [{}, { width: 150, height: 90 }, { width: 40, rotation: 1 }]) {
          const document = withBox(SOURCES, source, changes, place);
          const wanted = content(document, expansionOf(document));
          const symbol = SOURCES.nodes[source] as SymbolNodeV8;
          for (const [after, id] of detaches(document, source)) {
            const frame = after.nodes[id] as FrameNodeV8;
            expect(frame.type).toBe('frame');
            expect(frame.autoLayout).toEqual(symbol.autoLayout);
            expect(frame.layoutSizing).toBeUndefined();
            expect(frame.layoutLimits).toBeUndefined();
            expect([frame.frame.width, frame.frame.height]).toEqual([
              document.nodes.probe!.frame.width,
              document.nodes.probe!.frame.height,
            ]);
            expect(below(after, id), `${source} ${JSON.stringify({ changes, place })}`).toEqual(
              wanted,
            );
            if (id !== 'probe') settled(after);
          }
        }
      }
    }
  });

  it('keeps the place of a copy that is detached in turn', () => {
    const document = withBox(SOURCES, 'card', [hide('cLine')], { width: 150 });
    const wanted = content(document, expansionOf(document));
    const after = run(open(document), { type: 'deleteNodes', ids: ['buttons', 'card'] });
    const children = (after.nodes.probe as FrameNodeV8).children.map((id) => after.nodes[id]!);
    expect(children.map(({ name, type }) => [name, type])).toEqual([
      ['cTitle', 'text'],
      ['cButton', 'frame'],
      ['cLine', 'rectangle'],
      ['cFoot', 'rectangle'],
    ]);
    expect(below(after, 'probe')).toEqual(wanted);
  });

  it('gives up the layout of a flipped instance and keeps its picture', () => {
    for (const source of ['bS', 'badge', 'filled']) {
      const document = withBox(SOURCES, source, [], { width: 150, flipX: true });
      const wanted = content(document, expansionOf(document));
      for (const [after, id] of detaches(document, source)) {
        expect(after.nodes[id]).toMatchObject({ type: 'frame' });
        expect(after.nodes[id]).not.toHaveProperty('autoLayout');
        expect(below(after, id)).toEqual(wanted);
      }
    }
  });

  it('keeps the place of a hidden layer in an inner frame of a plain component too', () => {
    const base = edited(plainComponents(SOURCES), { gA: { visible: false } });
    const document = withBox(base, 'grouped');
    const after = run(open(document), { type: 'detachInstances', ids: ['probe'] });
    const names = below(after, 'probe').map(([name]) => name);
    expect(names).toEqual(['gGroup', 'gLabel', 'gDot', 'gRow', 'gA', 'gB', 'gEnd']);
  });

  it.each([
    ['a layout component', {}, true],
    ['a flipped one', { flipX: true }, true],
    ['a plain component', {}, false],
  ] as const)('of the limits of the instance keeps those its size meets, %s', (_n, flip, laid) => {
    const base = laid ? SOURCES : plainComponents(SOURCES);
    const layoutLimits = { minWidth: 200, maxWidth: 400, minHeight: 10, maxHeight: 20 };
    const probe = { ...boxed(base, 'bS', [], { width: 150, ...flip }), layoutLimits };
    const document = loaded(withNodes(base, { probe }));
    for (const [after, id] of detaches(document, 'bS')) {
      expect((after.nodes[id] as FrameNodeV8).layoutLimits).toEqual(
        laid ? { maxWidth: 400, minHeight: 10 } : layoutLimits,
      );
      expect(after.nodes[id]!.frame).toMatchObject({ width: 150, height: 28 });
    }
    const none = { ...probe, layoutLimits: { minWidth: 200 } };
    const [after] = detaches(loaded(withNodes(base, { probe: none })), 'bS')[0]!;
    if (laid) expect(after.nodes.probe).not.toHaveProperty('layoutLimits');
  });

  it('keeps the sizing and the size of an instance that fills its row', () => {
    const bar = SOURCES.nodes.bar!.frame;
    const document = loaded(
      edited(SOURCES, {
        copy: {
          layoutSizing: { horizontal: 'fill', vertical: 'fixed' },
          frame: box(155, 5, 140, 30),
        },
        full: { frame: box(5, 5, 140, 30) },
        uLabel: { frame: box(95, 5, 40, 20) },
      }),
    );
    const after = run(open(document), { type: 'detachInstances', ids: ['copy'] });
    expect(after.nodes.copy).toMatchObject({
      type: 'frame',
      frame: box(155, 5, 140, 30),
      layoutSizing: { horizontal: 'fill', vertical: 'fixed' },
      autoLayout: { primaryAlign: 'spaceBetween' },
    });
    expect(after.nodes.bar!.frame).toEqual(bar);
  });
});

describe('V125 the scene of an instance of a layout component', () => {
  it('follows its size, its component and a new text layout generation as a new projection', () => {
    const port = createFakeTextLayout();
    const layouts = new TextLayoutCache(port);
    let factor = 1;
    const layout = (node: TextNodeV8) => {
      const result = layouts.layout(node);
      return { ...result, height: result.height * factor };
    };
    const text = { layout, generation: () => port.generation };
    const cacheOf = () => new ExpansionCache(undefined, text);
    const probe = boxed(SOURCES, 'holder', [], { width: 400, height: 200 });
    const more = { ...boxed(SOURCES, 'filled', [], { width: 78 }), id: 'more' };
    let document = loaded(withNodes(SOURCES, { probe, more }));
    const expansions = cacheOf();
    const renderer = new RecordingRenderer('supported', {
      paints: 'image',
      groupOpacity: 'supported',
      textNodes: 'supported',
    });
    const custom = () => null;
    const projector = new SceneProjector(renderer, custom, () => {}, expansions, layout);
    projector.replace(document, 'page-1');
    const expectFresh = () => {
      const [images, none] = [undefined, new Set<string>()];
      const page = projectPage(
        document,
        'page-1',
        custom,
        none,
        images,
        cacheOf(),
        undefined,
        layout,
      );
      const scene = renderer.mirror.readRetainedScene()!;
      expect(scene.nodes.length).toBe(page.nodes.size);
      for (const [id, snapshot] of page.nodes) expect(scene.getNode(id)).toEqual(snapshot);
    };
    const run = (command: DocumentCommand) => {
      const ids = createCounterIdSource('n');
      const result = applyEdit(document, command, {
        ids,
        activePage: 'page-1',
        expansions,
        layout,
      });
      if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
      document = result.document;
      projector.change(document, 'page-1', result.touched);
      expectFresh();
    };
    expectFresh();
    run({ type: 'setFrames', frames: [{ id: 'probe', frame: box(0, 1300, 300, 300) }] });
    run({ type: 'setFrames', frames: [{ id: 'more', frame: box(0, 1700, 60, 80) }] });
    run({ type: 'setLayout', ids: ['bS'], autoLayout: { gap: 20 } });
    run({ type: 'setNodeProps', id: 'SIcon', props: { visible: false } });
    run({ type: 'removeAutoLayout', ids: ['bS'] });
    run({ type: 'addAutoLayout', ids: ['bS'] });
    run({ type: 'removeAutoLayout', ids: ['filled'] });
    run({ type: 'addAutoLayout', ids: ['filled'] });
    run({ type: 'setFrames', frames: [{ id: 'more', frame: box(0, 1700, 75, 80) }] });
    // The label, which the instance does not change, is higher in the new generation.
    const label = SOURCES.nodes.fLabel as TextNodeV8;
    run({ type: 'setLayout', ids: ['fLabel'], layoutSizing: label.layoutSizing! });
    const before = expansionOf(document, expansions, 'more').nodes.get('fLabel')!.frame;
    factor = 3;
    port.bump();
    projector.relayout(document);
    expectFresh();
    const after = expansionOf(document, expansions, 'more').nodes.get('fLabel')!.frame;
    expect(after.height).toBe(before.height * 3);
  });
});
