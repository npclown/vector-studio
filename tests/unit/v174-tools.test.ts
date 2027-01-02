import type { DocumentV8, NodeV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { dropAdoption } from '../../packages/editor-core/src/adopt.js';
import { boundsOf } from '../../packages/editor-core/src/hit-test.js';
import type { Editor } from '../../packages/editor-core/src/index.js';
import { mulberry32 } from '../support/boolean-oracle.js';
import { documentOf, nodeOf, ok, symbol } from '../support/v122-nested.js';
import { box, close, corners, fill, stroke } from '../support/v129-documents.js';
import { at, depths, drag, mods, press, select, selection, send } from '../support/v145-input.js';
import { BLUE, blend, documentWith, frame, paint, RED, rect } from '../support/v153-colours.js';
import { randomDocument } from '../support/v155-random-documents.js';
import { makeAsset } from '../support/v32-images.js';
import { dropAdoption as baseAdoption } from '../support/v174-base-adoption.js';
import {
  expectOracle,
  PLACES,
  placesDocument,
  section,
  toolEditor,
} from '../support/v174-sections.js';

// V-174 contract (docs/plans/viz-v174-sections-contract.md), unit U2, through the pointer input of
// the editor: resizing (A10), what joins and leaves a section (A11), and the tool and the marquee
// inside a section (A12). `PLACES` says where its layers lie.

const parentOf = (editor: Editor, id: string) => nodeOf(editor, id).parent;
const pageBox = (editor: Editor, id: string) => boundsOf(documentOf(editor), [id]);
/** The layers in and under `outer`, whose places a resize of it keeps. */
const HELD = ['card', 'inside', 'dot', 'inner', 'leaf'];
const unmoved = (editor: Editor, before: DocumentV8, ids: readonly string[] = HELD) => {
  for (const id of ids) close(corners(documentOf(editor), id), corners(before, id));
};
const DRESSED = {
  fills: [paint(blend(RED, BLUE)), fill(0.4)],
  stroke: stroke(4, { sides: { top: 6, right: 0, bottom: 0, left: 1 } }),
};

describe('V174-A10 a resize changes the box alone (E6)', () => {
  /** From a handle of `outer`, 300..700 by 200..500, to a point, and the box after. */
  const DRAGS: readonly (readonly [string, readonly number[], readonly number[]])[] = [
    ['nw', [300, 200, 280, 230], [280, 230, 420, 270]],
    ['n', [500, 200, 540, 260], [300, 260, 400, 240]],
    ['ne', [700, 200, 650, 150], [300, 150, 350, 350]],
    ['e', [700, 350, 400, 300], [300, 200, 100, 300]],
    ['se', [700, 500, 730, 640], [300, 200, 430, 440]],
    ['s', [500, 500, 450, 300], [300, 200, 400, 100]],
    ['sw', [300, 500, 350, 520], [350, 200, 350, 320]],
    ['w', [300, 350, 180, 320], [180, 200, 520, 300]],
    ['se through nw', [700, 500, 200, 100], [200, 100, 100, 100]],
    ['e through w', [700, 350, 250, 350], [250, 200, 50, 300]],
    ['se through nw to the old size', [700, 500, -100, -100], [-100, -100, 400, 300]],
  ];
  it.each(DRAGS)('by the handle %s', (_name, [fromX, fromY, toX, toY], [x, y, width, height]) => {
    const editor = toolEditor(placesDocument({ outer: DRESSED }));
    const before = documentOf(editor);
    select(editor, 'outer');
    drag(editor, at(fromX!, fromY!), at(toX!, toY!));
    const held = nodeOf(editor, 'outer');
    expect({ ...held, frame: null }).toEqual({ ...before.nodes.outer, frame: null });
    const { frame: after } = held;
    close([after.x, after.y, after.width, after.height], [x!, y!, width!, height!]);
    unmoved(editor, before);
    expect(depths(editor)).toEqual([1, 0]);
    expectOracle(documentOf(editor));
  });

  it('there and back in one drag changes nothing in it', () => {
    const editor = toolEditor(placesDocument({ outer: DRESSED }));
    const before = documentOf(editor);
    select(editor, 'outer');
    send(editor, 'pointerdown', at(300, 200));
    for (const to of [at(800, 700), at(100, 50), at(300, 200)]) send(editor, 'pointermove', to);
    send(editor, 'pointerup', at(300, 200));
    expect(documentOf(editor).nodes).toEqual(before.nodes);
  });

  it('with Shift and Alt as a rectangle does', () => {
    const editor = toolEditor(placesDocument());
    const before = documentOf(editor);
    select(editor, 'outer');
    drag(editor, at(700, 500), at(740, 500), mods('shift', 'alt'));
    const plain = toolEditor(documentWith({ alone: rect(RED, box(300, 200, 400, 300)) }));
    select(plain, 'alone');
    drag(plain, at(700, 500), at(740, 500), mods('shift', 'alt'));
    expect(nodeOf(editor, 'outer').frame).toEqual(nodeOf(plain, 'alone').frame);
    expect(nodeOf(editor, 'outer').frame.width).toBeGreaterThan(400);
    unmoved(editor, before);
  });

  it('by setFrames with another size, and of a nested section', () => {
    const editor = toolEditor(placesDocument({ outer: DRESSED, inner: DRESSED }));
    const before = documentOf(editor);
    const { frame: larger } = box(250, 260, 500, 300);
    ok(editor, { type: 'setFrames', frames: [{ id: 'outer', frame: larger }] });
    expect(nodeOf(editor, 'outer')).toEqual({ ...before.nodes.outer, frame: larger });
    unmoved(editor, before);
    const { frame: smaller } = box(20, 30, 60, 50);
    ok(editor, { type: 'setFrames', frames: [{ id: 'inner', frame: smaller }] });
    expect(nodeOf(editor, 'inner')).toMatchObject({ ...DRESSED, frame: smaller });
    unmoved(editor, before, ['card', 'inside', 'dot', 'leaf']);
  });

  it('a move and a setFrames of the old size take the content along (E2)', () => {
    const editor = toolEditor(placesDocument());
    const before = documentOf(editor);
    const shifted = (dx: number, dy: number) => {
      for (const id of ['outer', ...HELD]) {
        const wanted = corners(before, id).map((value, n) => value + (n % 2 === 0 ? dx : dy));
        close(corners(documentOf(editor), id), wanted);
      }
    };
    ok(editor, {
      ...{ type: 'setFrames' as const },
      frames: [{ id: 'outer', frame: box(330, 190, 400, 300).frame }],
    });
    shifted(30, -10);
    ok(editor, { type: 'undo' });
    drag(editor, at(310, 490), at(345, 530));
    shifted(35, 40);
  });

  it('beside a turned node, where the nodes are mapped one by one', () => {
    for (const [to, wanted] of [
      [at(425, 325), [150, 100, 200, 150]],
      [at(-850, -650), [-700, -500, 400, 300]],
    ] as const) {
      const turned = rect(RED, { ...box(800, 600, 50, 50), rotation: Math.PI / 2 });
      const editor = toolEditor(documentWith({ ...PLACES({ outer: DRESSED }), turned }));
      const before = documentOf(editor);
      select(editor, 'free', 'outer', 'turned');
      drag(editor, at(850, 650), to);
      const { frame: after, ...rest } = nodeOf(editor, 'outer');
      close([after.x, after.y, after.width, after.height], wanted);
      expect({ ...rest, frame: null }).toEqual({ ...before.nodes.outer, frame: null });
      unmoved(editor, before);
      expectOracle(documentOf(editor));
    }
  });

  it('among three selected nodes, also mirrored', () => {
    for (const [to, wanted] of [
      [at(425, 325), [150, 100, 200, 150]],
      [at(-850, -650), [-700, -500, 400, 300]],
    ] as const) {
      const editor = toolEditor(
        documentWith({ ...PLACES({ outer: DRESSED }), far: rect(RED, box(800, 600, 50, 50)) }),
      );
      const before = documentOf(editor);
      select(editor, 'free', 'outer', 'far');
      drag(editor, at(850, 650), to);
      const { frame: after, ...rest } = nodeOf(editor, 'outer');
      const { frame: old, ...kept } = before.nodes.outer!;
      void old;
      expect(rest).toEqual(kept);
      close([after.x, after.y, after.width, after.height], wanted);
      unmoved(editor, before);
      expect(nodeOf(editor, 'free').frame.width).toBe(50 * (wanted[2] / 400));
      expectOracle(documentOf(editor));
    }
  });
});

describe('V174-A10 no rotation and no scale by the pointer (E7)', () => {
  /** A drag from empty canvas beside the selection is the marquee, as with nothing selected. */
  const marquee = (editor: Editor, x: number, y: number) => {
    send(editor, 'pointerdown', at(x, y));
    send(editor, 'pointermove', at(x + 90, y + 90));
    const kind = editor.getSnapshot().overlay?.kind;
    send(editor, 'pointerup', at(x + 90, y + 90));
    return kind === 'marquee';
  };

  it('a press beside a corner starts no rotation', () => {
    for (const ids of [['outer'], ['free', 'outer']]) {
      const editor = toolEditor(placesDocument());
      const before = documentOf(editor);
      select(editor, ...ids);
      expect(marquee(editor, 712, 512)).toBe(true);
      expect(documentOf(editor)).toBe(before);
    }
    // The same press turns a rectangle.
    const editor = toolEditor(documentWith({ alone: rect(RED, box(300, 200, 400, 300)) }));
    select(editor, 'alone');
    drag(editor, at(712, 512), at(600, 600));
    expect(nodeOf(editor, 'alone').rotation).not.toBe(0);
  });

  it('the scale tool shows no handles and scales nothing', () => {
    const editor = toolEditor(placesDocument());
    const before = documentOf(editor);
    for (const ids of [['outer'], ['free', 'outer']]) {
      select(editor, ...ids);
      expect(editor.query({ type: 'handles' })!.handles).toHaveLength(8);
      ok(editor, { type: 'setTool', tool: 'scale' });
      select(editor, ...ids);
      expect(editor.query({ type: 'handles' })!.handles).toEqual([]);
      // On the corner, just outside the box and its stroke: on them the press moves the section.
      expect(marquee(editor, 704, 504)).toBe(true);
      expect(documentOf(editor)).toBe(before);
      ok(editor, { type: 'setTool', tool: 'select' });
    }
  });
});

describe('V174-A11 without a section a drop answers what it did (E5)', () => {
  const CASES = 500;
  it(`over ${CASES} random drops`, { timeout: 60_000 }, () => {
    const seen = { adopted: 0, scoped: 0, several: 0 };
    const into: Record<string, number> = {};
    for (let n = 0; n < CASES; n += 1) {
      const next = mulberry32(174_200 + n);
      const document = randomDocument(next);
      const nodes: NodeV8[] = Object.values(document.nodes);
      const pick = <T>(from: readonly T[]): T => from[Math.floor(next() * from.length)]!;
      const page = pick(document.pages).id;
      const ids = [
        ...new Set(Array.from({ length: 1 + Math.floor(next() * 3) }, () => pick(nodes).id)),
      ];
      const inner = nodes.filter((node) => 'children' in node && !ids.includes(node.id));
      const holders = inner.length > 0 ? inner : nodes;
      const scope = next() < 0.25 && inner.length > 0 ? pick(inner).id : null;
      // Most of the points lie in some container, half of these in a frame.
      const frames = holders.filter(({ type }) => type === 'frame');
      const point = () => {
        const over = boundsOf(document, [
          pick(next() < 0.5 && frames.length > 0 ? frames : holders).id,
        ]);
        const around = next() < 0.8 && over !== null ? over : box(-50, -50, 900, 700).frame;
        return at(around.x + next() * around.width, around.y + next() * around.height);
      };
      const [to, from] = [point(), point()];
      const old = baseAdoption(document, page, scope, ids, to, from);
      const now = dropAdoption(document, page, scope, ids, to, from);
      expect(now, `case ${n}`).toEqual(old === null ? [] : [old]);
      if (old === null) continue;
      seen.adopted += 1;
      if (scope !== null) seen.scoped += 1;
      if (old.ids.length > 1) seen.several += 1;
      const kind = document.nodes[old.parent]?.type ?? 'page';
      into[kind] = (into[kind] ?? 0) + 1;
    }
    expect(seen.adopted).toBeGreaterThan(50);
    expect(seen.scoped).toBeGreaterThan(3);
    expect(seen.several).toBeGreaterThan(3);
    expect(into.page).toBeGreaterThan(10);
    expect(into.frame).toBeGreaterThan(10);
  });
});

/**
 * `PLACES` with more on the page: `board`, a frame 800..1000 by 0..200; `chip`, a rectangle
 * 20..40 by 100..120; `poster`, a frame 20..80 by 200..240; `lone`, a component 20..60 by 300..340;
 * `area`, a section 20..120 by 400..460 with the component `part` 30..50 by 410..430.
 */
const YARD = (more: Parameters<typeof PLACES>[0] = {}): DocumentV8 =>
  documentWith({
    ...PLACES(more),
    board: frame({ note: rect(RED, box(10, 10, 30, 30)) }, box(800, 0, 200, 200)),
    chip: rect(RED, box(20, 100, 20, 20)),
    poster: frame({}, { ...box(20, 200, 60, 40), fills: [fill(1)] }),
    lone: symbol({}, { ...box(20, 300, 40, 40), fills: [fill(1)] }),
    area: section(
      { part: symbol({}, { ...box(10, 10, 20, 20), fills: [fill(1)] }) },
      { ...box(20, 400, 100, 60), fills: [fill(0.6)] },
    ),
  });

describe('V174-A11 what joins and leaves a section (E5)', () => {
  /** Drags the layer, from a point on it by a vector, and checks that it lands there. */
  const moved = (editor: Editor, id: string, from: readonly number[], by: readonly number[]) => {
    const { x, y, width, height } = pageBox(editor, id)!;
    const [undoDepth] = depths(editor);
    select(editor);
    drag(editor, at(from[0]!, from[1]!), at(from[0]! + by[0]!, from[1]! + by[1]!));
    expect(selection(editor)).toEqual([id]);
    expect(pageBox(editor, id)).toEqual({ x: x + by[0]!, y: y + by[1]!, width, height });
    expect(depths(editor)).toEqual([undoDepth! + 1, 0]);
    expectOracle(documentOf(editor));
    return parentOf(editor, id);
  };

  it('a rectangle goes in, moves within and goes out', () => {
    const editor = toolEditor(YARD());
    expect(moved(editor, 'chip', [30, 110], [290, 360])).toBe('outer');
    expect(moved(editor, 'chip', [320, 470], [30, 0])).toBe('outer');
    expect(moved(editor, 'chip', [350, 470], [200, -30])).toBe('inner');
    expect(moved(editor, 'chip', [550, 440], [0, -50])).toBe('leaf');
    expect(moved(editor, 'chip', [550, 390], [-500, -100])).toBe('page-1');
  });

  it('a frame in a section takes a rectangle where it hangs out of the section', () => {
    const editor = toolEditor(YARD({ card: box(350, 20, 120, 100) }));
    expect(moved(editor, 'chip', [30, 110], [725, 140])).toBe('card');
  });

  it('a rectangle joins the section that covers a frame of the page', () => {
    const editor = toolEditor(YARD());
    ok(editor, {
      ...{ type: 'setFrames' as const },
      frames: [{ id: 'area', frame: box(900, 100, 200, 200).frame }],
    });
    expect(moved(editor, 'chip', [30, 110], [920, 40])).toBe('area');
    expect(moved(editor, 'chip', [950, 150], [-100, 0])).toBe('board');
  });

  it('a frame enters only when wholly inside', () => {
    const editor = toolEditor(YARD());
    // Across the edge of the section: on the page.
    expect(moved(editor, 'poster', [30, 210], [255, 200])).toBe('page-1');
    expect(moved(editor, 'poster', [285, 410], [55, 30])).toBe('outer');
    // From one section into another, and out again.
    expect(moved(editor, 'poster', [340, 440], [-275, -25])).toBe('area');
    expect(moved(editor, 'poster', [65, 415], [0, 200])).toBe('page-1');
  });

  it('a frame dragged out of a frame joins the section under the pointer', () => {
    const editor = toolEditor(YARD());
    ok(editor, { type: 'moveNodes', ids: ['poster'], parent: 'card', index: 0 });
    // 'card' is where it lay on the page, so its box hangs across the edge of 'outer'.
    ok(editor, { type: 'setScope', id: 'card' });
    ok(editor, {
      ...{ type: 'setFrames' as const },
      frames: [{ id: 'poster', frame: box(50, 50, 60, 40).frame }],
    });
    expect(moved(editor, 'poster', [420, 300], [-100, 180])).toBe('outer');
  });

  it('a section nests in a section when wholly inside, and enters no frame', () => {
    const editor = toolEditor(YARD());
    expect(moved(editor, 'area', [110, 450], [830, -350])).toBe('page-1');
    expect(moved(editor, 'area', [940, 100], [-610, 340])).toBe('page-1');
    expect(moved(editor, 'area', [330, 440], [70, 30])).toBe('outer');
    expect(moved(editor, 'area', [400, 470], [-320, 100])).toBe('page-1');
  });

  it('a component enters and leaves a section and never a frame', () => {
    const editor = toolEditor(YARD());
    expect(moved(editor, 'lone', [40, 320], [300, 150])).toBe('outer');
    // Over the frame in that section: it stays in the section.
    expect(moved(editor, 'lone', [340, 470], [20, -200])).toBe('outer');
    expect(moved(editor, 'lone', [360, 270], [500, -200])).toBe('page-1');
  });

  it('a component in a section joins a set under the pointer, and a set enters a frame', () => {
    const made = toolEditor(
      documentWith({
        a: symbol({}, { ...box(0, 0, 40, 40), fills: [fill(1)] }),
        b: symbol({}, { ...box(60, 0, 40, 40), fills: [fill(1)] }),
        area: section(
          { part: symbol({}, { ...box(10, 10, 20, 20), fills: [fill(1)] }) },
          { ...box(0, 300, 100, 100), fills: [fill(0.5)] },
        ),
        board: frame({}, { ...box(500, 0, 400, 400), fills: [fill(1)] }),
      }),
    );
    const [set] = ok(made, { type: 'combineAsVariants', ids: ['a', 'b'] });
    const over = pageBox(made, set!)!;
    const to = at(over.x + over.width / 2, over.y + over.height / 2);
    drag(made, at(20, 320), to);
    expect(parentOf(made, 'part')).toBe(set);
    expect(nodeOf(made, 'area')).toMatchObject({ children: [] });
    const all = pageBox(made, set!)!;
    select(made, set!);
    drag(made, at(all.x + all.width / 2, all.y + all.height / 2), at(700, 200));
    expect(parentOf(made, set!)).toBe('board');
  });

  it('one drop gives two parents in one undo step', () => {
    const editor = toolEditor(YARD());
    const before = documentOf(editor);
    select(editor, 'chip', 'area');
    drag(editor, at(30, 110), at(850, 100));
    expect([parentOf(editor, 'chip'), parentOf(editor, 'area')]).toEqual(['board', 'page-1']);
    ok(editor, { type: 'undo' });
    expect(documentOf(editor)).toEqual(before);
    // A section that leaves a section for the page, beside a rectangle that enters a frame.
    ok(editor, { type: 'moveNodes', ids: ['area'], parent: 'outer', index: 0 });
    const [undoDepth] = depths(editor);
    for (const other of ['area', 'part']) {
      const held = documentOf(editor);
      select(editor, 'chip', other);
      const places = ['chip', other].map((id) => pageBox(editor, id)!);
      drag(editor, at(30, 110), at(850, 100));
      expect([parentOf(editor, 'chip'), parentOf(editor, other)]).toEqual(['board', 'page-1']);
      ['chip', other].forEach((id, n) => {
        const { x, y } = places[n]!;
        expect(pageBox(editor, id)).toMatchObject({ x: x + 820, y: y - 10 });
      });
      expect(nodeOf(editor, 'board')).toMatchObject({ children: ['note', 'chip'] });
      expect(documentOf(editor).pages[0]!.children.at(-1)).toBe(other);
      expect(depths(editor)).toEqual([undoDepth! + 1, 0]);
      ok(editor, { type: 'undo' });
      expect(documentOf(editor)).toEqual(held);
    }
  });

  it('what is drawn in a section is its child, and a frame in it takes what is over it', () => {
    const editor = toolEditor(YARD());
    const draw = (x: number, y: number) => {
      ok(editor, { type: 'setTool', tool: 'rectangle' });
      drag(editor, at(x, y), at(x + 20, y + 10));
      const [id] = selection(editor);
      expect(pageBox(editor, id!)).toEqual(box(x, y, 20, 10).frame);
      return parentOf(editor, id!);
    };
    expect(draw(310, 450)).toBe('outer');
    expect(draw(620, 450)).toBe('inner');
    expect(draw(390, 290)).toBe('card');
    expect(draw(300, 600)).toBe('page-1');
    expect(moved(editor, 'chip', [30, 110], [370, 200])).toBe('card');
    const place = { at: at(330, 400), assets: [makeAsset(1)] };
    const [image] = ok(editor, { type: 'insertImages', ...place });
    expect(parentOf(editor, image!)).toBe('outer');
    const { x, y, width, height } = pageBox(editor, image!)!;
    expect([x + width / 2, y + height / 2]).toEqual([330, 400]);
  });

  it('a locked or hidden section takes nothing, and none does without adoptIntoFrames', () => {
    for (const outer of [{ locked: true }, { visible: false }]) {
      const editor = toolEditor(YARD({ outer }));
      expect(moved(editor, 'chip', [30, 110], [290, 360])).toBe('page-1');
    }
    const editor = toolEditor(YARD(), { adoptIntoFrames: false });
    expect(moved(editor, 'chip', [30, 110], [290, 360])).toBe('page-1');
  });
});

describe('V174-A12 the tool (C6)', () => {
  const THREE = () =>
    documentWith({
      one: frame({ in: rect() }, { ...box(100, 100, 50, 50), fills: [fill(1)] }),
      two: frame({}, { ...box(200, 100, 50, 50), fills: [fill(1)] }),
      three: frame({}, { ...box(300, 100, 50, 50), fills: [fill(1)] }),
      hidden: rect(RED, { ...box(110, 160, 10, 10), visible: false }),
      locked: rect(RED, { ...box(130, 160, 10, 10), locked: true }),
      edge: rect(RED, box(80, 160, 10, 20)),
    });
  const KEY = { key: 'S', code: 'KeyS' };
  const begin = (document = THREE(), more = {}) => {
    const editor = toolEditor(document, more);
    press(editor, KEY, 'shift');
    expect(editor.getSnapshot().tool).toBe('section');
    return editor;
  };

  it('takes what lies wholly in the box, and one undo step brings all back', () => {
    const editor = begin();
    const before = documentOf(editor);
    drag(editor, at(80, 80), at(320, 180));
    const [made] = selection(editor);
    expect(selection(editor)).toHaveLength(1);
    expect(nodeOf(editor, made!)).toMatchObject({
      ...{ type: 'section', name: 'Section', parent: 'page-1' },
      ...{ frame: box(80, 80, 240, 100).frame, children: ['one', 'two', 'edge'] },
    });
    const { children } = documentOf(editor).pages[0]!;
    expect(children).toEqual(['three', 'hidden', 'locked', made]);
    unmoved(editor, before, Object.keys(before.nodes));
    expect(editor.getSnapshot().tool).toBe('select');
    expect(depths(editor)).toEqual([1, 0]);
    expectOracle(documentOf(editor));
    ok(editor, { type: 'undo' });
    expect(documentOf(editor)).toEqual(before);
  });

  it('shows the box while it is drawn, and takes nothing before the release', () => {
    const editor = begin();
    send(editor, 'pointerdown', at(80, 80));
    for (const x of [200, 320]) {
      send(editor, 'pointermove', at(x, 180));
      const made = Object.values(documentOf(editor).nodes).find(({ type }) => type === 'section');
      expect(made).toMatchObject({ frame: { width: x - 80, height: 100 }, children: [] });
    }
    send(editor, 'pointercancel', at(320, 180));
    expect(documentOf(editor)).toEqual(THREE());
  });

  it('without adoptIntoFrames it holds nothing and sits on the page', () => {
    for (const document of [THREE(), placesDocument()]) {
      const editor = begin(document, { adoptIntoFrames: false });
      // Over two frames of the first document, and over one in a section of the other.
      drag(editor, at(80, 80), at(320, 180));
      const [made] = selection(editor);
      expect(nodeOf(editor, made!)).toMatchObject({ parent: 'page-1', children: [] });
      ok(editor, { type: 'setTool', tool: 'section' });
      drag(editor, at(310, 210), at(480, 340));
      const [second] = selection(editor);
      expect(second).not.toBe(made);
      expect(nodeOf(editor, second!)).toMatchObject({ parent: 'page-1', children: [] });
    }
  });

  it('from a frame in a section it sits in that section', () => {
    const editor = begin(placesDocument());
    drag(editor, at(510, 360), at(600, 440));
    const [made] = selection(editor);
    expect(nodeOf(editor, made!)).toMatchObject({
      ...{ parent: 'inner', children: ['leaf'], frame: box(10, 10, 90, 80).frame },
    });
    expect(pageBox(editor, 'leaf')).toEqual(box(510, 360, 50, 50).frame);
  });

  it('from an open scope it is drawn on the ground and leaves the scope', () => {
    const editor = toolEditor(placesDocument());
    ok(editor, { type: 'setScope', id: 'card' });
    ok(editor, { type: 'setTool', tool: 'section' });
    drag(editor, at(325, 225), at(480, 345));
    const [made] = selection(editor);
    expect(nodeOf(editor, made!)).toMatchObject({ type: 'section', parent: 'outer' });
    expect(editor.query({ type: 'scope' })).toBeNull();
  });

  it('a click makes nothing', () => {
    const editor = begin();
    const before = documentOf(editor);
    drag(editor, at(80, 80), at(80, 80));
    expect(documentOf(editor)).toBe(before);
    expect(depths(editor)).toEqual([0, 0]);
  });
});

describe('V174-A12 presses in a section (E1, E4)', () => {
  const CTRL = mods('ctrl');

  it('a press on a frame in the selected section drags that frame alone', () => {
    const editor = toolEditor(placesDocument());
    select(editor, 'outer');
    drag(editor, at(430, 310), at(440, 330));
    expect(selection(editor)).toEqual(['card']);
    expect(pageBox(editor, 'card')).toEqual(box(330, 240, 120, 100).frame);
    expect(nodeOf(editor, 'outer').frame).toEqual(box(300, 200, 400, 300).frame);
  });

  it('Mod and a drag from the background is a marquee', () => {
    const editor = toolEditor(placesDocument());
    const before = documentOf(editor);
    ok(editor, { type: 'setScope', id: 'card' });
    drag(editor, at(670, 490), at(730, 340), CTRL);
    expect(selection(editor)).toEqual(['dot']);
    expect(editor.query({ type: 'scope' })).toBeNull();
    // From the background of the inner section, and with Shift in addition.
    drag(editor, at(640, 460), at(505, 355), mods('ctrl', 'shift'));
    expect([...selection(editor)].sort()).toEqual(['dot', 'leaf']);
    expect(documentOf(editor)).toBe(before);
    expect(depths(editor)).toEqual([0, 0]);
    // It shows its rectangle as it goes.
    send(editor, 'pointerdown', at(670, 490), CTRL);
    send(editor, 'pointermove', at(600, 480), CTRL);
    expect(editor.getSnapshot().overlay).toMatchObject({ kind: 'marquee' });
    send(editor, 'pointerup', at(600, 480), CTRL);
  });

  it('Mod and a drag from a layer in it drags as before', () => {
    const editor = toolEditor(placesDocument());
    drag(editor, at(350, 250), at(360, 255), CTRL);
    expect(pageBox(editor, 'inside')).not.toEqual(pageBox(toolEditor(placesDocument()), 'inside'));
  });

  it('Mod and a click selects the section', () => {
    const editor = toolEditor(placesDocument());
    drag(editor, at(640, 460), at(640, 460), CTRL);
    expect(selection(editor)).toEqual(['inner']);
    drag(editor, at(670, 490), at(671, 491), CTRL);
    expect(selection(editor)).toEqual(['outer']);
  });
});
