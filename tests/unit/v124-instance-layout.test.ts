import type { DocumentV8, NodeV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { createEditor } from '../../packages/editor-core/src/index.js';
import { ExpansionCache, expansionFailure } from '../../packages/editor-core/src/expansion.js';
import { applyEdit } from '../../packages/editor-core/src/edits.js';
import { SceneProjector, projectPage } from '../../packages/editor-core/src/projector.js';
import type { DocumentCommand } from '../../packages/editor-core/src/index.js';
import { RecordingRenderer } from '../support/p5-recording-renderer.js';
import { build, instance, symbol } from '../support/v122-nested.js';
import {
  SOURCES,
  box,
  expansionOf,
  frameIn,
  geometry,
  inSource,
  loaded,
  measure,
  newCache,
  probe,
  readsText,
  runsOf,
  withNodes,
  withProbe,
  type Change,
  type Place,
} from '../support/v124-layout.js';

// V-124 unit U1 (docs/plans/viz-v124-instance-auto-layout-contract.md, sections 3 and 8): the
// layout step of an instance's expansion. A01 to A06; the oracle is described in section 7.

const hide = (...at: string[]): Change => ({ at, visible: false });
const show = (...at: string[]): Change => ({ at, visible: true });
const write = (text: string, ...at: string[]): Change => ({ at, text });
const swap = (symbol: string, ...at: string[]): Change => ({ at, symbol });

/** The layers of `source` that the instance shows as another object than the stored one. */
function changed(document: DocumentV8, cache = newCache()): string[] {
  const { nodes } = expansionOf(document, cache);
  return [...nodes.values()].filter((node) => node !== document.nodes[node.id]).map(({ id }) => id);
}

/** `document` with the fields of some nodes changed, every other node object kept. */
const edited = (document: DocumentV8, changes: Record<string, object>): DocumentV8 =>
  withNodes(
    document,
    Object.fromEntries(
      Object.entries(changes).map(([id, change]) => [id, { ...document.nodes[id], ...change }]),
    ),
  );

describe('V124-A01 seeds and the pass', () => {
  it('closes the gap of a hidden layer, by an override and by a property', () => {
    for (const property of [undefined, 'pIcon']) {
      const document = withProbe(SOURCES, 'stack', [
        { ...hide('icon'), ...(property === undefined ? {} : { property }) },
      ]);
      const cache = newCache();
      const shown = expansionOf(document, cache);
      // The row: 8 + 50 + 5 + 16 + 4 wide, the label the tallest layer left. The column keeps its
      // width of its children, the row at its right end: 10 + 83 + 10.
      expect(frameIn(shown, 'label')).toEqual([8, 2, 50, 20]);
      expect(frameIn(shown, 'badge')).toEqual([63, 4, 16, 16]);
      expect(frameIn(shown, 'row')).toEqual([10, 28, 83, 28]);
      expect(frameIn(shown, 'title')).toEqual([33, 10, 60, 10]);
      expect(frameIn(shown, 'col')).toEqual([5, 5, 103, 66]);
      // The row, then the column above it, each once.
      expect(cache.layouts).toBe(2);
      expect(cache.measures).toBe(0);
    }
  });

  it('makes room for a layer that is shown', () => {
    const cache = newCache();
    const shown = expansionOf(withProbe(SOURCES, 'stack', [show('extra')]), cache);
    expect(frameIn(shown, 'extra')).toEqual([109, 2, 8, 30]);
    expect(frameIn(shown, 'row')).toEqual([10, 28, 121, 38]);
    expect(frameIn(shown, 'col')).toEqual([5, 5, 141, 76]);
    expect(cache.layouts).toBe(2);
    // The same by a property, on an icon that the component hides.
    const hidden = inSource(SOURCES, 'stack', [hide('icon')]);
    const change = { ...show('icon'), property: 'pIcon' };
    const bound = newCache();
    const drawn = geometry(expansionOf(withProbe(hidden, 'stack', [change]), bound));
    expect(bound.layouts).toBe(2);
    expect(drawn).toEqual(geometry(expansionOf(inSource(hidden, 'stack', [change]))));
  });

  it('lays out the deepest frame first, and each frame once', () => {
    // Both the row and the column above it are seeded.
    const cache = newCache();
    const changes = [hide('icon'), hide('title')];
    const shown = expansionOf(withProbe(SOURCES, 'stack', changes), cache);
    expect(cache.layouts).toBe(2);
    expect(frameIn(shown, 'col')).toEqual([5, 5, 103, 48]);
  });

  it('moves the neighbours of a swapped nested instance', () => {
    const cache = newCache();
    const shown = expansionOf(withProbe(SOURCES, 'card', [swap('bL', 'btn')]), cache);
    expect(frameIn(shown, 'btn')).toEqual([42, 5, 130, 60]);
    expect(frameIn(shown, 'cend')).toEqual([179, 29, 12, 12]);
    expect(frameIn(shown, 'crow')).toEqual([6, 6, 233, 70]);
    expect(cache.layouts).toBe(1);
  });

  it('follows a rotated layer whose placement changes and whose box width does not', () => {
    // At a quarter turn the box of `t2` is as wide as its line is high, whatever its text is.
    const document = withProbe(SOURCES, 'turned', [write('Turnedaround', 't2')]);
    const cache = newCache();
    const shown = expansionOf(document, cache);
    // The row is 120 high inside its paddings, and as wide as before.
    expect(frameIn(shown, 'trow')[3]).toBe(124);
    expect(frameIn(shown, 'trow')[2]).toBeCloseTo(SOURCES.nodes.trow!.frame.width, 9);
    expect(frameIn(shown, 't4')[1]).toBe(91);
    expect(cache.layouts).toBe(1);
  });

  it('changes no other layer when nothing is seeded', () => {
    const cases: readonly (readonly [string, Change, string])[] = [
      ['grouped', hide('gdot'), 'a layer of a group'],
      ['absolute', hide('amark'), 'an absolute child'],
      ['stack', hide('loose'), 'a direct child of the source'],
    ];
    for (const [source, change, why] of cases) {
      const cache = newCache();
      expect(changed(withProbe(SOURCES, source, [change]), cache), why).toEqual(change.at);
      expect(cache.layouts, why).toBe(0);
    }
    const cache = newCache();
    // A child hidden before and after, of another size.
    const button = { ...instance('bS'), ...SOURCES.nodes.btn, visible: false } as object;
    const hidden = edited(SOURCES, { btn: button });
    expect(changed(withProbe(hidden, 'card', [swap('bL', 'btn')]), cache)).toEqual(['btn']);
    // A colour, and a layer under a plain frame.
    const painted = withProbe(SOURCES, 'stack', []);
    const coloured = edited(painted, {
      probe: { overrides: { icon: { opacity: 0.5 }, badge: { fills: [] } } },
    });
    expect(changed(coloured, cache)).toEqual(['icon', 'badge']);
    const under = edited(SOURCES, {
      pframe: { children: ['pin'] },
      pin: { autoLayout: undefined, layoutSizing: undefined },
    });
    const document = withProbe(under, 'plain', [hide('picon')]);
    expect(changed(document, cache)).toEqual(['picon']);
    expect(cache.layouts).toBe(0);
  });

  it('places the absolute children of a frame that changed size', () => {
    const shown = expansionOf(withProbe(SOURCES, 'absolute', [hide('aicon')]));
    // The row is 25 narrower: the mark keeps its right offset, the pane both.
    expect(frameIn(shown, 'arow')).toEqual([10, 10, 52, 32]);
    expect(frameIn(shown, 'amark')).toEqual([35, -4, 10, 10]);
    expect(frameIn(shown, 'apane')).toEqual([5, 2, 15, 20]);
  });

  it('neither measures an absolute text nor lays out the frame around an absolute child', () => {
    const free = edited(SOURCES, { alabel: { layoutPosition: 'absolute' } });
    const cache = newCache();
    const text = expansionOf(withProbe(free, 'absolute', [write('A long mail', 'alabel')]), cache);
    expect([cache.measures, cache.layouts]).toEqual([0, 0]);
    expect(frameIn(text, 'alabel')).toEqual([31, 6, 40, 20]);
    // The pane hugs its lower content; the row keeps a stored frame its layout would change.
    const stale = edited(SOURCES, {
      aicon: { frame: box(7, 9, 20, 20) },
      apic: { frame: box(0, 0, 6, 26) },
      apane: { frame: box(5, 2, 40, 26) },
    });
    const pane = newCache();
    const shown = expansionOf(withProbe(stale, 'absolute', [hide('apic')]), pane);
    expect(frameIn(shown, 'apane')).toEqual([5, 2, 40, 20]);
    expect(frameIn(shown, 'aicon')).toEqual([7, 9, 20, 20]);
    expect(pane.layouts).toBe(1);
  });

  it('places absolute children from the outer frames in', () => {
    // The pane holds an absolute child of its own. Its text makes it 20 higher before the row,
    // which gets narrower, resizes it.
    const nested = edited(SOURCES, {
      apic: {
        frame: box(30, 0, 6, 6),
        layoutPosition: 'absolute',
        constraints: { horizontal: 'end', vertical: 'end' },
      },
      aword: { frame: box(0, 0, 10, 20) },
    });
    const changes = [hide('aicon'), write('x\ny', 'aword')];
    const shown = expansionOf(withProbe(nested, 'absolute', changes));
    expect(frameIn(shown, 'apane')).toEqual([5, 2, 15, 40]);
    expect(frameIn(shown, 'apic')).toEqual([5, 20, 6, 6]);
    expect(geometry(shown)).toEqual(geometry(expansionOf(inSource(nested, 'absolute', changes))));
  });
});

/** The changes of an instance of `source` against the oracle. */
function agrees(source: string, changes: readonly Change[], place: Place, read = true): number {
  const cache = newCache();
  // `read` checks the whole document, which the random runs leave out for its time.
  const document = read
    ? withProbe(SOURCES, source, changes, place)
    : withNodes(SOURCES, { probe: probe(SOURCES, source, changes, place) });
  const shown = geometry(expansionOf(document, cache));
  expect(cache.fallbacks).toBe(0);
  const wanted = geometry(expansionOf(inSource(SOURCES, source, changes, place)));
  expect(shown).toEqual(wanted);
  return cache.layouts;
}

const PLACES: readonly Place[] = [
  {},
  { sx: 2, sy: 2 },
  { sx: 0.75, sy: 1.5 },
  { flipX: true },
  { flipY: true, sx: 1.25, sy: 3 },
];

describe('V124-A02 an instance lays out as its source would', () => {
  const cases: Record<string, readonly (readonly Change[])[]> = {
    stack: [
      [write('A longer label', 'label')],
      [write('', 'label')],
      [{ ...write('Property', 'label'), property: 'pLabel' }],
      [write('Not measured', 'loose')],
      [hide('icon'), hide('label'), hide('badge')],
      [hide('row')],
    ],
    column: [
      [write('aaaa bbbb cccc dddd eeee', 'para')],
      [{ ...write('aa', 'para'), property: 'pPara' }],
      [{ ...hide('foot'), property: 'pFoot' }],
    ],
    chips: [[{ ...hide('c2'), property: 'pChip' }], [write('a long chip', 'c3')], [hide('c5')]],
    shares: [[hide('s2')], [show('s7')], [write('abc def ghi jkl', 's3')], [hide('s1')]],
    absolute: [[write('A long mail', 'alabel')], [write('wide', 'aword')], [hide('apic')]],
    turned: [[write('Turned', 't2'), write('T', 't3')], [swap('bL', 't5')], [hide('t1')]],
    grouped: [
      [write('A long group', 'glabel')],
      [write('Inner text', 'gdeep')],
      [hide('grp')],
      [hide('gin'), write('G', 'glabel')],
    ],
    plain: [[write('Deeper', 'plabel')], [hide('picon'), hide('p1')]],
    card: [
      [write('Pay now', 'btn', 'SLabel')],
      [swap('bL', 'btn'), show('btn', 'LDot')],
      [{ ...swap('bL', 'btn'), property: 'pKind' }, write('Go on', 'btn', 'LLabel')],
      [hide('cfill', 'icon'), write('Long title', 'cfill', 'label')],
      [hide('btn')],
    ],
  };
  for (const [source, lists] of Object.entries(cases)) {
    it(source, () => {
      for (const changes of lists) for (const place of PLACES) agrees(source, changes, place);
    });
  }

  it('gives a longer label its room, inside the button of a card too', () => {
    const label = expansionOf(withProbe(SOURCES, 'stack', [write('Labels', 'label')]));
    expect(frameIn(label, 'label')).toEqual([33, 2, 60, 20]);
    expect(frameIn(label, 'badge')).toEqual([98, 4, 16, 16]);
    const card = withProbe(SOURCES, 'card', [write('Pay', 'btn', 'SLabel')]);
    const shown = expansionOf(card);
    expect(frameIn(shown, 'btn', 'SRow')).toEqual([2, 3, 54, 28]);
    // The button's own box does not follow (section 1), so the card's row stays.
    expect(frameIn(shown, 'btn')).toEqual([42, 15, 80, 40]);
    expect(changed(card)).toEqual(['btn']);
    const lines = withProbe(SOURCES, 'column', [write('aaaa bbbb cccc dddd eeee', 'para')]);
    expect(frameIn(expansionOf(lines), 'para')).toEqual([5, 5, 100, 60]);
    expect(frameIn(expansionOf(lines), 'foot')).toEqual([5, 81, 40, 12]);
  });

  it('leaves a text whose box no layout frame reads as it was (V124-Q7)', () => {
    const { width } = SOURCES.nodes.glabel!.frame;
    for (const changes of [
      [write('A long group', 'glabel'), hide('grp')],
      [write('A long group', 'glabel'), hide('glabel')],
      [write('A long free text', 'loose')],
    ]) {
      const source = changes[0]!.at[0] === 'loose' ? 'stack' : 'grouped';
      const cache = newCache();
      const shown = expansionOf(withProbe(SOURCES, source, changes), cache);
      const id = changes[0]!.at[0]!;
      expect(frameIn(shown, id)[2]).toBe(id === 'loose' ? 40 : width);
      expect(cache.measures).toBe(0);
    }
  });

  it('agrees in 2,000 random runs', () => {
    let state = 124;
    const random = () => {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
    const sources = Object.keys(cases);
    const words = [
      '',
      'a',
      'Go',
      'Label text',
      'aaaa bbbb',
      'one two three four five',
      '한글 글자',
    ];
    const layers = (id: string): string[] => {
      const node = SOURCES.nodes[id]!;
      return 'children' in node ? node.children.flatMap((c) => [c, ...layers(c)]) : [];
    };
    /** The property a top-level layer follows for `field`. */
    const bound = (at: readonly string[], field: string) => {
      const refs = (SOURCES.nodes[at[0]!] as { propertyRefs?: Record<string, string> })
        .propertyRefs;
      return at.length === 1 && random() < 0.5 ? refs?.[field] : undefined;
    };
    const withProperty = (change: Change, field: string): Change => {
      const property = bound(change.at, field);
      return property === undefined ? change : { ...change, property };
    };
    let laidOut = 0;
    for (let round = 0; round < 2000; round += 1) {
      const source = pick(sources);
      const changes: Change[] = [];
      const shown = new Map<string, NodeV8>();
      const visit = (symbolId: string, above: readonly string[]) => {
        const ids = layers(symbolId);
        for (const id of ids) {
          let node = SOURCES.nodes[id]!;
          if (random() < 0.2) {
            node = { ...node, visible: !node.visible };
            changes.push(withProperty({ at: [...above, id], visible: node.visible }, 'visible'));
          }
          shown.set(id, node);
        }
        for (const id of ids) {
          const node = shown.get(id)!;
          if (node.type === 'text' && random() < 0.35) {
            // Only texts that L2 measures, and direct children of the source, which nothing reads.
            if (node.parent !== symbolId && !readsText((key) => shown.get(key), id)) continue;
            changes.push(withProperty({ at: [...above, id], text: pick(words) }, 'text'));
          }
          if (node.type !== 'instance') continue;
          let component = node.symbol;
          if (component === 'bS' && random() < 0.4) {
            component = 'bL';
            changes.push(withProperty({ at: [...above, id], symbol: component }, 'symbol'));
          }
          if (random() < 0.6) visit(component, [...above, id]);
        }
      };
      visit(source, []);
      const size = pick([1, 1, 0.5, 1.5, 2, 3.25]);
      const place: Place = {
        sx: size,
        sy: random() < 0.6 ? size : pick([0.8, 1, 2.5]),
        ...(random() < 0.25 ? { flipX: true } : {}),
        ...(random() < 0.25 ? { flipY: true } : {}),
      };
      try {
        if (agrees(source, changes, place, false) > 0) laidOut += 1;
      } catch (error) {
        throw new Error(`round ${round}: ${source} ${JSON.stringify({ changes, place })}`, {
          cause: error,
        });
      }
    }
    expect(laidOut).toBeGreaterThan(1000);
  }, 60_000);
});

describe('V124-A03 frames that nothing seeds', () => {
  it('keep their stored child frames where these disagree with the layout', () => {
    const stale = edited(SOURCES, {
      badge: { frame: box(70, 1, 16, 16) },
      apic: { frame: box(3, 3, 6, 6) },
    });
    const document = withProbe(stale, 'stack', [hide('title')]);
    const shown = expansionOf(document);
    expect(shown.nodes.get('badge')).toBe(document.nodes.badge);
    expect(frameIn(shown, 'row')).toEqual([10, 10, 108, 28]);
    // Without any change the copies are the stored nodes.
    const bare = withProbe(stale, 'stack', []);
    expect(changed(bare)).toEqual([]);
  });
});

/**
 * A row of 50,000 with a layer of 49,900 and an instance that fills the rest, of a 1 × 1 component
 * with a text of size 20. Beside the row a group holds an instance to swap.
 */
function wide(siblingVisible: boolean): DocumentV8 {
  const text = {
    type: 'text',
    frame: box(0, 0, 1, 1),
    runs: runsOf('x'),
    align: 'left',
    letterSpacing: 0,
    lineHeight: 1,
    sizing: 'fixed',
  };
  const document = build({
    dot: symbol({ word: text }, { frame: box(0, 0, 1, 1) }),
    small: symbol({}, { frame: box(0, 0, 10, 10) }),
    large: symbol({}, { frame: box(0, 0, 40, 30) }),
    source: symbol(
      {
        row: {
          type: 'frame',
          frame: box(0, 0, 50000, 1),
          autoLayout: {
            direction: 'horizontal',
            gap: 0,
            padding: [0, 0, 0, 0],
            primaryAlign: 'start',
            counterAlign: 'start',
          },
          children: {
            beside: { frame: box(0, 0, 49900, 1), visible: siblingVisible },
            fill: instance('dot', {
              frame: siblingVisible ? box(49900, 0, 100, 1) : box(0, 0, 50000, 1),
              layoutSizing: { horizontal: 'fill', vertical: 'fixed' },
            }),
          },
        },
        group: {
          type: 'group',
          frame: box(0, 50, 10, 10),
          children: { inner: instance('small', { frame: box(0, 0, 10, 10) }) },
        },
      },
      { frame: box(0, 0, 100, 100) },
    ),
  });
  // `build` gives texts fills and a stroke, which they do not have.
  const {
    fills: _fills,
    stroke: _stroke,
    ...word
  } = document.nodes.word as unknown as Record<string, unknown>;
  void _fills;
  void _stroke;
  return { ...document, nodes: { ...document.nodes, word: word as unknown as NodeV8 } };
}

/**
 * A hugging frame 10 wide that is 90 with its hidden layer shown, and an absolute text in it that
 * scales with it: of size 60 then, which an instance 100 times the size passes the bound with.
 */
function scaling(): DocumentV8 {
  const { apane: _pane, apic: _pic, aword: _word, ...nodes } = SOURCES.nodes;
  void [_pane, _pic, _word];
  return edited(
    { ...SOURCES, nodes },
    {
      arow: {
        frame: box(0, 0, 10, 10),
        children: ['aicon', 'amark', 'alabel'],
        autoLayout: {
          direction: 'horizontal',
          gap: 0,
          padding: [0, 0, 0, 0],
          primaryAlign: 'start',
          counterAlign: 'start',
        },
      },
      aicon: { frame: box(0, 0, 10, 10) },
      amark: {
        frame: box(10, 0, 80, 10),
        visible: false,
        layoutPosition: undefined,
        constraints: { horizontal: 'start', vertical: 'start' },
      },
      alabel: {
        frame: box(0, 0, 10, 10),
        sizing: 'fixed',
        layoutPosition: 'absolute',
        constraints: { horizontal: 'scale', vertical: 'scale' },
      },
    },
  );
}

describe('V124-A04 validity and the fallback', () => {
  const plainOf = (document: DocumentV8) => {
    const result = new ExpansionCache().validity(document, 'probe');
    if (result === null || !result.ok) throw new Error('no plain expansion');
    return geometry(result.expansion);
  };

  it('shows the plain result where a nested level of the laid-out one is invalid', () => {
    const base = wide(true);
    const document = withProbe(base, 'source', [hide('beside'), swap('large', 'inner')]);
    // The document loads.
    expect(expansionFailure(document, newCache())).toBeNull();
    createEditor({ document });
    const cache = newCache();
    const shown = expansionOf(document, cache);
    expect(cache.fallbacks).toBe(1);
    expect(geometry(shown)).toEqual(plainOf(document));
    // As before V-124: nothing in the row moved, and the group fits its swapped layer.
    expect(frameIn(shown, 'fill')).toEqual([49900, 0, 100, 1]);
    expect(frameIn(shown, 'group')).toEqual([0, 50, 40, 30]);
    expect(expansionOf(document, cache)).toBe(shown);
    expect(cache.fallbacks).toBe(1);
    // Moving the instance makes a new choice; it is the same.
    const moved = edited(document, { probe: { frame: box(9, 9, 100, 100) } });
    expect(geometry(expansionOf(moved, cache))).toEqual(geometry(shown));
    expect(cache.fallbacks).toBe(2);

    // A narrower row makes the laid-out result valid.
    const narrower = edited(document, { row: { frame: box(0, 0, 20000, 1) } });
    const after = expansionOf(narrower, cache);
    expect(cache.fallbacks).toBe(2);
    expect(frameIn(after, 'fill')).toEqual([0, 0, 20000, 1]);
    expect(geometry(after)).toEqual(geometry(expansionOf(narrower)));
    // And back.
    expect(geometry(expansionOf(document, cache))).toEqual(geometry(shown));
  });

  it('shows the plain result where the map of a larger instance is invalid', () => {
    const place = { sx: 100, sy: 100 };
    const document = withProbe(scaling(), 'absolute', [show('amark')], place);
    expect(expansionFailure(document, newCache())).toBeNull();
    const cache = newCache();
    const shown = expansionOf(document, cache);
    expect(cache.fallbacks).toBe(1);
    expect(geometry(shown)).toEqual(plainOf(document));
    // At the source's size the same change lays out.
    const small = withProbe(scaling(), 'absolute', [show('amark')]);
    const laid = expansionOf(small, cache);
    expect(cache.fallbacks).toBe(1);
    expect(frameIn(laid, 'arow')).toEqual([0, 0, 90, 10]);
    expect(frameIn(laid, 'alabel')).toEqual([0, 0, 90, 10]);
    expect(geometry(laid)).toEqual(geometry(expansionOf(small)));
  });

  it('shows the plain result where the step itself makes a text invalid', () => {
    // Showing a layer makes the frame 5,000 by 5,000, which scales the text of size 20 in the frame past the bound.
    for (const sizing of ['fixed', 'autoWidth']) {
      const base = edited(scaling(), {
        amark: { frame: box(10, 0, 4990, 5000) },
        alabel: { sizing },
      });
      const document = withProbe(base, 'absolute', [show('amark')]);
      expect(expansionFailure(document, newCache())).toBeNull();
      const cache = newCache();
      const shown = expansionOf(document, cache);
      // The invalid text is not sent to the layouter.
      expect([cache.fallbacks, cache.measures], sizing).toEqual([1, 0]);
      expect(geometry(shown)).toEqual(plainOf(document));
    }
  });

  it('refuses an instance that only the laid-out result would make valid', () => {
    // The nested instance is stored 10,000 wide; 16 times that is too wide for its text, although
    // the layer the instance shows would leave it 100.
    const base = edited(wide(false), {
      row: { frame: box(0, 0, 10000, 1) },
      beside: { frame: box(0, 0, 9900, 1) },
      fill: {
        frame: box(0, 0, 10000, 1),
        constraints: { horizontal: 'scale', vertical: 'start' },
      },
    });
    const large = withProbe(base, 'source', [show('beside')], { sx: 16 });
    const wanted = { ok: false, code: 'editor.invalid-expansion', path: '/nodes/probe' };
    const cache = newCache();
    expect(expansionFailure(large, cache)).toEqual(wanted);
    expect(cache.expand(large, 'probe')).toMatchObject(wanted);
    expect(cache.layouts).toBe(0);
    expect(() => createEditor({ document: large })).toThrow('editor.invalid-expansion');
    const editor = createEditor({ document: withProbe(base, 'source', [show('beside')]) });
    const frame = { ...large.nodes.probe!.frame };
    expect(editor.execute({ type: 'setFrames', frames: [{ id: 'probe', frame }] })).toEqual(wanted);
    // The laid-out result would be valid: with the stored frames it stands for, it is.
    const agreeing = edited(large, {
      beside: { visible: true },
      fill: { frame: box(9900, 0, 100, 1) },
      probe: { overrides: undefined },
    });
    expect(expansionFailure(loaded(agreeing), newCache())).toBeNull();
  });

  it('expands an instance with nothing pending once', () => {
    const cache = newCache();
    expansionOf(withProbe(SOURCES, 'stack', [hide('loose')]), cache);
    expect(cache.computed).toBe(2);
    expect(cache.layouts).toBe(0);
  });
});

describe('V124-A05 the text layouter and its generation', () => {
  it('without a layouter closes the gap and measures nothing', () => {
    const cache = new ExpansionCache();
    const document = withProbe(SOURCES, 'shares', [
      hide('s2'),
      write('abc def ghi jkl mno pqr', 's3'),
    ]);
    const shown = expansionOf(document, cache);
    // The width of the text is its share of the row (182 less three gaps... of 3, in three parts,
    // the first held to 50); its height stays.
    const stored = SOURCES.nodes.s3!.frame;
    const [, , width, height] = frameIn(shown, 's3');
    expect(width).toBe((182 - 6 - 50) / 2);
    expect(height).toBe(stored.height);
    expect([cache.measures, cache.fallbacks]).toEqual([0, 0]);
    const label = withProbe(SOURCES, 'stack', [hide('icon'), write('A longer label', 'label')]);
    expect(frameIn(expansionOf(label, cache), 'label')).toEqual([8, 2, 50, 20]);
  });

  it('expands an instance that measured a text again in a new generation', () => {
    let generation = 1;
    let factor = 1;
    const cacheOf = () =>
      new ExpansionCache(undefined, {
        layout: (node) => {
          const result = measure(node);
          return { ...result, width: result.width * factor };
        },
        generation: () => generation,
      });
    const cache = cacheOf();
    // `same` has the runs of the source, so its measure leaves nothing pending.
    const document = loaded(
      withNodes(SOURCES, {
        probe: probe(SOURCES, 'stack', [write('Longer', 'label')]),
        same: { ...probe(SOURCES, 'stack', [write('Label', 'label')]), id: 'same' },
        card1: { ...probe(SOURCES, 'card', [write('Pay', 'btn', 'SLabel')]), id: 'card1' },
        plain1: { ...probe(SOURCES, 'stack', [hide('icon')]), id: 'plain1' },
      }),
    );
    const ids = ['probe', 'same', 'card1', 'plain1'];
    const first = ids.map((id) => expansionOf(document, cache, id));
    expect(frameIn(first[1]!, 'label')[2]).toBe(50);
    expect(cache.computed).toBeGreaterThan(0);
    const computed = cache.computed;
    expect(ids.map((id) => expansionOf(document, cache, id))).toEqual(first);
    expect(cache.computed).toBe(computed);

    generation = 2;
    factor = 2;
    const second = ids.map((id) => expansionOf(document, cache, id));
    expect(second.map(geometry)).toEqual(
      ids.map((id) => geometry(expansionOf(document, cacheOf(), id))),
    );
    expect(frameIn(second[0]!, 'label')[2]).toBe(120);
    expect(frameIn(second[1]!, 'label')[2]).toBe(100);
    expect(frameIn(second[2]!, 'btn', 'SLabel')[2]).toBe(60);
    // The one that measured nothing keeps its result.
    expect(second[3]).toBe(first[3]);
  });
});

describe('V124-A06 reuse', () => {
  it('lays out nothing without a seed', () => {
    const cache = newCache();
    for (const source of ['stack', 'chips', 'card', 'turned', 'plain']) {
      for (const place of PLACES) expansionOf(withProbe(SOURCES, source, [], place), cache);
    }
    expect([cache.layouts, cache.measures]).toEqual([0, 0]);
  });

  it('recomputes in each run only the direct children an override names', () => {
    const cache = newCache();
    let document = withProbe(SOURCES, 'grouped', []);
    const next = (overrides: object) => {
      document = edited(document, { probe: { overrides } });
      const before = cache.computed;
      const shown = expansionOf(document, cache);
      expect(geometry(shown)).toEqual(geometry(expansionOf(document)));
      return cache.computed - before;
    };
    expansionOf(document, cache);
    expect(cache.computed).toBe(2);
    // The first laid-out run expands both children, the plain run the one the override names.
    expect(next({ g1: { visible: false } })).toBe(3);
    expect(next({ g1: { visible: false }, g2: { opacity: 0.5 } })).toBe(2);
    expect(next({ g1: { visible: false }, gfree: { opacity: 0.5 } })).toBe(4);
    expect(next({ g1: { visible: false }, gfree: { opacity: 0.25 } })).toBe(2);
    // Nothing pending any more: one run, and the next laid-out one starts over.
    expect(next({ g2: { opacity: 0.5 } })).toBe(2);
    expect(next({ g1: { visible: false }, g2: { opacity: 0.5 } })).toBe(3);

    // A command that touches no instance and no source expands nothing.
    const { computed, layouts } = cache;
    const shown = expansionOf(document, cache);
    const elsewhere = edited(document, { column: { name: 'Another name' } });
    expect(expansionOf(elsewhere, cache)).toBe(shown);
    const moved = edited(elsewhere, { probe: { frame: box(1, 2, 200, 120) } });
    expect(geometry(expansionOf(moved, cache))).toEqual(geometry(shown));
    expect([cache.computed, cache.layouts]).toEqual([computed, layouts]);
  });

  it('checks a document without laying anything out', () => {
    const cache = newCache();
    const document = withProbe(SOURCES, 'card', [write('Pay', 'btn', 'SLabel'), hide('cpic')]);
    expect(expansionFailure(document, cache)).toBeNull();
    expect([cache.layouts, cache.measures]).toEqual([0, 0]);
  });
});

describe('V124 the scene', () => {
  it('follows a seeded change, its undo, and a change of the source under it', () => {
    // Every scoped change is also run against the whole page
    // (`tests/setup/e26-scoped-projection-check.ts`).
    const start = withProbe(SOURCES, 'card', []);
    const expansions = newCache();
    const renderer = new RecordingRenderer('supported', {
      paints: 'image',
      groupOpacity: 'supported',
      textNodes: 'supported',
    });
    const custom = () => null;
    const projector = new SceneProjector(renderer, custom, () => {}, expansions, measure);
    projector.replace(start, 'page-1');
    let document = start;
    const expectFresh = () => {
      const fresh = projectPage(
        document,
        'page-1',
        custom,
        new Set(),
        undefined,
        newCache(),
        undefined,
        measure,
      );
      const scene = renderer.mirror.readRetainedScene()!;
      expect(scene.nodes.length).toBe(fresh.nodes.size);
      for (const [id, snapshot] of fresh.nodes) expect(scene.getNode(id)).toEqual(snapshot);
    };
    const run = (command: DocumentCommand) => {
      const result = applyEdit(document, command, {
        ids: () => 'new',
        activePage: 'page-1',
        expansions,
      });
      if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
      document = result.document;
      projector.change(document, 'page-1', result.touched);
      expectFresh();
    };
    expectFresh();
    const bare = document;
    run({ type: 'setInstanceOverride', id: 'probe', node: 'cpic', props: { visible: false } });
    expect(frameIn(expansionOf(document, expansions), 'btn')[0]).toBe(5);
    // A command that touches no instance and no source expands nothing (A06).
    run({ type: 'createRectangle', frame: box(0, 1200, 10, 10) });
    const { computed, layouts } = expansions;
    run({ type: 'setFrames', frames: [{ id: 'new', frame: box(5, 1200, 10, 10) }] });
    expect([expansions.computed, expansions.layouts]).toEqual([computed, layouts]);
    run({ type: 'setInstanceOverride', id: 'probe', node: 'btn', props: { symbol: 'bL' } });
    run({ type: 'setLayout', ids: ['crow'], autoLayout: { gap: 11 } });
    run({ type: 'setFrames', frames: [{ id: 'probe', frame: box(0, 900, 520, 180) }] });
    run({ type: 'resetInstanceOverrides', id: 'probe' });
    projector.change(bare, 'page-1', ['new', 'probe', 'crow', 'btn', 'cend', 'cfill', 'cpic']);
    document = bare;
    expectFresh();
  });
});
