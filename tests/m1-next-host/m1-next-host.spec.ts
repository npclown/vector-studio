import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Command, Editor, EditorEvent, SelectionHandles } from '@vector-studio/editor-core';
import { parseDocument, type DocumentV8, type NodeV8 } from '@vector-studio/model';
import { expect, test, type Page } from '@playwright/test';
import { expectLayoutBudget } from '../support/m8-n3-budget.js';

// M1-U5 (MVP M1 contract, section 8): M1-A12, the next-host page renders the M1 containers
// fixture (two pages, a rotated frame with clipped children and a border, a mask group and an
// arrow line) and edits it through EditorCanvas (create with every drawing tool, group, move,
// resize, undo) in headed Chrome and Edge. Rendering is checked by sampling presented pixels
// well inside regions whose colour the clip, the mask and the line decide, and by the backend
// recording no warning or error; rendering precision stays outside this spec (P3 A04). The
// `chromium-swiftshader` smoke project (playwright.m1-next-host.config.ts) skips both rendering
// checks: SwiftShader in the cloud container loses its device on the first canvas present.

declare global {
  interface Window {
    /** The next-host page's test hook, present with `?test=1` (apps/next-host/app/page.tsx). */
    __p5Host?: Readonly<{ editor: Editor; events: readonly EditorEvent[] }>;
    /** The renderer's test hook, present with `?test=1` (apps/next-host/src/webgpu-renderer.ts). */
    __nextHostRenderer?: Readonly<{
      capture: () => Promise<
        Readonly<{ width: number; height: number; devicePixelRatio: number; rgba: Uint8Array }>
      >;
      diagnostics: readonly Readonly<{ code: string; severity: string; message: string }>[];
    }>;
  }
}

type Point = Readonly<{ x: number; y: number }>;
type Rgb = readonly [number, number, number];

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
// The page loads the v2 fixture `m1-model/containers.json`; since M4-U1 the editor holds its
// committed v6 migration, which differs in the version and the M4-M1 stroke keys (M6a contract,
// sections 2.1 and 9; M4 contract, section 2.1).
// V-35: the editor holds the v8 migration of that v6 file, so the spec compares with it.
const parsedFixture = parseDocument(
  readFileSync(path.join(root, 'tests/fixtures/m4-appearance/migrated/containers.v6.json'), 'utf8'),
);
if (!parsedFixture.ok) throw new Error(`containers.v6.json: ${parsedFixture.code}`);
const FIXTURE: DocumentV8 = parsedFixture.document;
const FIXTURE_LINE_STROKE = (FIXTURE.nodes.l1 as Extract<NodeV8, { type: 'line' }>).stroke!;
/** The page's fixture camera (apps/next-host/app/page.tsx): css = (page - position) * zoom. */
const CAMERA = { x: -20, y: -20, zoom: 2 };

/** A node's local point in its parent's space (M1 contract, section 5 transform). */
function place(node: NodeV8, x: number, y: number): Point {
  const { frame, rotation } = node;
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const hw = frame.width / 2;
  const hh = frame.height / 2;
  const e = frame.x + hw - (hw * cos - hh * sin);
  const f = frame.y + hh - (hw * sin + hh * cos);
  return { x: cos * x - sin * y + e, y: sin * x + cos * y + f };
}

const f1 = FIXTURE.nodes.f1!;
const mg1 = FIXTURE.nodes.mg1!;
const inFrame = (x: number, y: number) => place(f1, x, y);
const inMask = (x: number, y: number) => {
  const local = place(mg1, x, y);
  return inFrame(local.x, local.y);
};

/** Fixture sample points in page space, each well inside one colour region. */
const SAMPLES = {
  // r1 spans x -20..60 in f1; the frame's rect clip keeps only x >= 0.
  visibleChild: inFrame(30, 40),
  clippedChild: inFrame(-10, 40),
  frameBackground: inFrame(180, 20),
  // mg1's red rectangle shows only inside the triangle mask source (0.5,0)-(1,1)-(0,1).
  insideMask: inMask(30, 45),
  outsideMask: inMask(6, 15),
  // l1 runs from (150, 230) to (270, 200) with width 2; its end has a triangle head.
  lineMiddle: { x: 210, y: 215 },
  // Inside the triangle head off the line's axis, and just beyond its tip T = (270, 200).
  arrowInterior: { x: 264.66, y: 203.4 },
  beyondTip: { x: 272.91, y: 199.27 },
  // Inside f1 just above its bottom edge (local y = 150), and outside just below it.
  insideBorder: inFrame(100, 146),
  outsideBorder: inFrame(100, 154),
  emptyCanvas: { x: 440, y: 280 },
} as const;

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?test=1&fixture=containers');
  await page.waitForFunction(() => window.__p5Host !== undefined);
  const status = page.getByTestId('status');
  // The renderer attaches in the canvas effect after WebGPU initializes; nothing runs before.
  await expect(status).toHaveAttribute('data-renderer', 'ready', { timeout: 30_000 });
  await expect(status).toHaveAttribute('data-fixture', 'loaded');
  await expect(page.getByTestId('error')).toHaveCount(0);
  // M8-N3 (M8-U6): the layout budget against the 17a2b0a measurement of this project.
  await expectLayoutBudget(page);
  // Snapping is on by default since M2-U3 (M2 contract, section 4.2); the exact M1 values below
  // are raw drag deltas, so it is turned off through the session command (M2-U3 note 10).
  await page.evaluate(() =>
    window.__p5Host!.editor.execute({ type: 'setSnapping', enabled: false }),
  );
  // The canvas content box, inside its border, is where page points are measured.
  const origin = await page.evaluate(() => {
    const canvas = document.querySelector('canvas')!;
    const rect = canvas.getBoundingClientRect();
    return { x: rect.left + canvas.clientLeft, y: rect.top + canvas.clientTop };
  });
  // Pointer events land on whole CSS pixels; the exact frame assertions below assume the
  // content box starts on one, so page points map to whole or half page units at zoom 2.
  expect(
    Number.isInteger(origin.x) && Number.isInteger(origin.y),
    `canvas content-box origin ${JSON.stringify(origin)} is not a whole CSS pixel`,
  ).toBe(true);
  const screen = (p: Point): Point => ({
    x: origin.x + (p.x - CAMERA.x) * CAMERA.zoom,
    y: origin.y + (p.y - CAMERA.y) * CAMERA.zoom,
  });
  return { errors, status, screen };
}

async function readDocument(page: Page): Promise<DocumentV8> {
  const text = await page.evaluate(() =>
    JSON.stringify(window.__p5Host!.editor.query({ type: 'document' })),
  );
  return JSON.parse(text) as DocumentV8;
}

async function readHandles(page: Page): Promise<SelectionHandles | null> {
  const text = await page.evaluate(() =>
    JSON.stringify(window.__p5Host!.editor.query({ type: 'handles' })),
  );
  return JSON.parse(text) as SelectionHandles | null;
}

/**
 * Canvas pixels at page points, read from the next presented frame through the page's E10 frame
 * capture hook (apps/next-host/src/webgpu-renderer.ts), so the check sees what WebGPU drew.
 */
async function pixels(page: Page, points: readonly Point[]): Promise<Rgb[]> {
  const at = points.map((p) => [(p.x - CAMERA.x) * CAMERA.zoom, (p.y - CAMERA.y) * CAMERA.zoom]);
  return page.evaluate(async (at) => {
    const frame = await window.__nextHostRenderer!.capture();
    return at.map(([x, y]) => {
      const px = Math.floor(x! * frame.devicePixelRatio);
      const py = Math.floor(y! * frame.devicePixelRatio);
      const offset = (py * frame.width + px) * 4;
      return [frame.rgba[offset]!, frame.rgba[offset + 1]!, frame.rgba[offset + 2]!] as const;
    });
  }, at);
}

function distance(a: Rgb, b: Rgb): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function nearest(colour: Rgb, references: Readonly<Record<string, Rgb>>): string {
  let best = '';
  let bestDistance = Infinity;
  for (const [name, reference] of Object.entries(references)) {
    const d = distance(colour, reference);
    if (d < bestDistance) {
      best = name;
      bestDistance = d;
    }
  }
  return best;
}

/**
 * The canvas clears to opaque black, which the fixture also uses for l1, f1's border and r2, so
 * the spec recolours those three through commands right after the load (`RECOLOURS`, undone
 * last) and classifies against colours that differ from the measured clear colour.
 */
const MAGENTA = { r: 1, g: 0, b: 1, a: 1 };
const GREEN = { r: 0, g: 1, b: 0, a: 1 };
const ORANGE = { r: 1, g: 0.5, b: 0, a: 1 };
const RECOLOURS: readonly Command[] = [
  { type: 'setNodeProps', id: 'l1', props: { stroke: { ...FIXTURE_LINE_STROKE, color: MAGENTA } } },
  {
    type: 'setNodeProps',
    id: 'f1',
    props: {
      stroke: { color: GREEN, width: 1, cap: 'butt', join: 'round', miterLimit: 4, dash: null },
    },
  },
  // r2 is on page 2, which is not active: setNodeProps takes a node of any page by ID.
  { type: 'setNodeProps', id: 'r2', props: { fill: ORANGE } },
];
/** The fixture after `RECOLOURS`, as the document reads before they are undone. */
const RECOLOURED = (() => {
  const document = structuredClone(FIXTURE) as unknown as {
    nodes: Record<string, Record<string, unknown>>;
  };
  for (const command of RECOLOURS) {
    if (command.type !== 'setNodeProps') continue;
    // `fill` is the command's shorthand for the paint of the only fill (V-35).
    const { fill, ...props } = command.props as Record<string, unknown>;
    const node = document.nodes[command.id]!;
    Object.assign(node, props);
    if (fill !== undefined) {
      node.fills = [{ ...(node.fills as readonly object[])[0], paint: fill }];
    }
  }
  return document as unknown as DocumentV8;
})();
/** Reference colours in bytes; `canvas` and `white` are measured per check. */
const PAINTS: Readonly<Record<string, Rgb>> = {
  blue: [51, 102, 204],
  red: [255, 0, 0],
  magenta: [255, 0, 255],
  green: [0, 255, 0],
  orange: [255, 128, 0],
  fill: [43, 138, 62],
};

/** References for a classification: each must differ from the measured clear colour. */
function referencesWith(canvas: Rgb, extra: Readonly<Record<string, Rgb>> = {}) {
  const references: Record<string, Rgb> = { canvas, ...PAINTS, ...extra };
  for (const [name, colour] of Object.entries(references)) {
    if (name === 'canvas') continue;
    expect(
      distance(colour, canvas),
      `reference ${name} ${JSON.stringify(colour)} is too close to the canvas ${JSON.stringify(canvas)}`,
    ).toBeGreaterThan(32);
  }
  return references;
}

/** Each fixture sample's colour is nearest to the paint the clip and the mask leave there. */
async function expectFixturePixels(page: Page) {
  const names = Object.keys(SAMPLES) as (keyof typeof SAMPLES)[];
  const values = await pixels(
    page,
    names.map((name) => SAMPLES[name]),
  );
  const sample = Object.fromEntries(names.map((name, index) => [name, values[index]!])) as Record<
    keyof typeof SAMPLES,
    Rgb
  >;
  // The canvas clear colour and the frame's white fill are measured; the rest are the paints.
  const references = referencesWith(sample.emptyCanvas, { white: sample.frameBackground });
  const classes = Object.fromEntries(
    names.map((name) => [name, nearest(sample[name], references)]),
  );
  expect(classes, JSON.stringify(sample)).toEqual({
    visibleChild: 'blue',
    clippedChild: 'canvas',
    frameBackground: 'white',
    insideMask: 'red',
    outsideMask: 'white',
    lineMiddle: 'magenta',
    arrowInterior: 'magenta',
    beyondTip: 'canvas',
    insideBorder: 'white',
    outsideBorder: 'canvas',
    emptyCanvas: 'canvas',
  });
  // The border: a scan of about 5 CSS px (2.5 page units at zoom 2) across f1's bottom edge at
  // local x = 100 meets the green stroke; the pixel closest to green is nearest green.
  const scan = Array.from({ length: 11 }, (_, i) => inFrame(100, 147.5 + i * 0.5));
  const across = await pixels(page, scan);
  const greenest = across.reduce((a, b) =>
    distance(a, PAINTS.green!) <= distance(b, PAINTS.green!) ? a : b,
  );
  expect(nearest(greenest, references), JSON.stringify(across)).toBe('green');
  return sample;
}

async function drag(page: Page, from: Point, to: Point) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
}

async function click(page: Page, at: Point, shift = false) {
  if (shift) await page.keyboard.down('Shift');
  await page.mouse.click(at.x, at.y);
  if (shift) await page.keyboard.up('Shift');
}

/** The IDs `after` adds to page-1's children. */
function added(before: DocumentV8, after: DocumentV8): string[] {
  const old = new Set(before.pages[0]!.children);
  return after.pages[0]!.children.filter((id) => !old.has(id));
}

function expectClose(actual: Point, expected: Point, digits = 6) {
  expect(actual.x).toBeCloseTo(expected.x, digits);
  expect(actual.y).toBeCloseTo(expected.y, digits);
}

test('M1-A12: the next-host page renders the M1 fixture and edits it', async ({ page }) => {
  const rendering = test.info().project.name !== 'chromium-swiftshader';
  if (!rendering) {
    test.info().annotations.push({
      type: 'not checked',
      description: 'presented pixels and backend diagnostics (SwiftShader smoke run)',
    });
  }
  const { errors, status, screen } = await open(page);
  const fixture = await readDocument(page);
  expect(fixture).toEqual(FIXTURE);
  await expect(status).toHaveAttribute('data-page', 'page-1');
  await expect(status).toHaveAttribute('data-nodes', '4');

  // Recolour the black paints (see RECOLOURS), three undoable commands.
  // Commands cross the page boundary as JSON text, as in the P5 spec.
  const recoloured = await page.evaluate(
    (script: string) =>
      (JSON.parse(script) as Command[]).map(
        (command) => window.__p5Host!.editor.execute(command).ok,
      ),
    JSON.stringify(RECOLOURS),
  );
  expect(recoloured).toEqual([true, true, true]);
  expect(await readDocument(page)).toEqual(RECOLOURED);

  // Rendering: the clip, the mask, the frame background and the arrow line are on the canvas.
  if (rendering) await expectFixturePixels(page);

  // Pages: the switcher lists both pages and switches the projected page, outside history.
  await expect(page.getByTestId('pages').getByRole('button')).toHaveCount(2);
  await page.getByTestId('page-page-2').click();
  await expect(status).toHaveAttribute('data-page', 'page-2');
  await expect(status).toHaveAttribute('data-nodes', '1');
  // Page 2 holds only r2 at the origin, so the fixture's blue child is gone from the canvas.
  if (rendering) {
    const [blank, empty, r2] = await pixels(page, [
      SAMPLES.visibleChild,
      SAMPLES.emptyCanvas,
      { x: 5, y: 5 },
    ]);
    const references = referencesWith(empty!);
    expect(nearest(blank!, { blue: references.blue!, canvas: empty! })).toBe('canvas');
    // Page 2's own content: r2, recoloured orange, at (0, 0) with size 10.
    expect(nearest(r2!, { orange: references.orange!, canvas: empty! })).toBe('orange');
  }
  await page.getByTestId('page-page-1').click();
  await expect(status).toHaveAttribute('data-page', 'page-1');
  await expect(page.getByTestId('page-page-1')).toHaveAttribute('aria-pressed', 'true');

  // Create: one node with each drawing tool, at the page root in the empty right-hand column.
  const created: Record<string, string> = {};
  const draw = async (tool: string, from: Point, to: Point) => {
    const before = await readDocument(page);
    await page.getByTestId(`tool-${tool}`).click();
    await drag(page, screen(from), screen(to));
    const after = await readDocument(page);
    const ids = added(before, after);
    expect(ids).toHaveLength(1);
    created[tool] = ids[0]!;
    return after.nodes[ids[0]!]!;
  };
  const rectangle = await draw('rectangle', { x: 360, y: 30 }, { x: 440, y: 70 });
  expect(rectangle).toMatchObject({
    type: 'rectangle',
    parent: 'page-1',
    frame: { x: 360, y: 30, width: 80, height: 40 },
    rotation: 0,
  });
  const ellipse = await draw('ellipse', { x: 360, y: 90 }, { x: 440, y: 130 });
  expect(ellipse).toMatchObject({
    type: 'ellipse',
    parent: 'page-1',
    frame: { x: 360, y: 90, width: 80, height: 40 },
  });
  const line = await draw('line', { x: 360, y: 160 }, { x: 440, y: 180 });
  expect(line).toMatchObject({
    type: 'line',
    parent: 'page-1',
    frame: { x: 360, y: 160, width: 80, height: 20 },
    points: [0, 0, 1, 1],
  });
  const frame = await draw('frame', { x: 360, y: 200 }, { x: 440, y: 250 });
  expect(frame).toMatchObject({
    type: 'frame',
    parent: 'page-1',
    frame: { x: 360, y: 200, width: 80, height: 50 },
    children: [],
  });
  await expect(status).toHaveAttribute('data-nodes', '8');
  if (rendering) {
    // The new rectangle has the default fill (V-60).
    const [clear, filled] = await pixels(page, [SAMPLES.emptyCanvas, { x: 400, y: 50 }]);
    const references = referencesWith(clear!);
    expect(nearest(filled!, { fill: references.fill!, canvas: clear! })).toBe('fill');
    filled!.forEach((channel, index) => {
      expect(Math.abs(channel - PAINTS.fill![index]!), String(filled)).toBeLessThanOrEqual(6);
    });
  }

  // Group: the rectangle and the ellipse, selected by click and shift-click.
  await page.getByTestId('tool-select').click();
  await click(page, screen({ x: 400, y: 50 }));
  await click(page, screen({ x: 400, y: 110 }), true);
  await expect(status).toHaveAttribute('data-selected', '2');
  const beforeGroup = await readDocument(page);
  await page.getByTestId('group').click();
  const grouped = await readDocument(page);
  const [groupId] = added(beforeGroup, grouped);
  const group = grouped.nodes[groupId!]!;
  expect(group).toMatchObject({
    type: 'group',
    parent: 'page-1',
    children: [created.rectangle, created.ellipse],
    frame: { x: 360, y: 30, width: 80, height: 100 },
  });
  expect(grouped.nodes[created.rectangle!]!.frame).toEqual({ x: 0, y: 0, width: 80, height: 40 });
  await expect(status).toHaveAttribute('data-selected', '1');

  // Move: the group by a page-root drag, then r1 inside the rotated frame by a page delta that
  // the select tool turns into f1's space.
  await drag(page, screen({ x: 400, y: 50 }), screen({ x: 390, y: 60 }));
  const moved = await readDocument(page);
  expect(moved.nodes[groupId!]!.frame).toEqual({ x: 350, y: 40, width: 80, height: 100 });
  expect(moved.nodes[created.rectangle!]!.frame).toEqual({ x: 0, y: 0, width: 80, height: 40 });
  const child = SAMPLES.visibleChild;
  await drag(page, screen(child), screen({ x: child.x + 10, y: child.y }));
  const nested = await readDocument(page);
  expect(nested.nodes.r1!.parent).toBe('f1');
  expectClose(nested.nodes.r1!.frame, {
    x: FIXTURE.nodes.r1!.frame.x + 10 * Math.cos(-0.25),
    y: FIXTURE.nodes.r1!.frame.y + 10 * Math.sin(-0.25),
  });
  // The overlay draws the nested node's rotated box in page space, from the handles query.
  const r1Handles = (await readHandles(page))!;
  expect(r1Handles.rotation).toBe(0.25);
  await expectOverlay(page, r1Handles);

  // Resize: the rotated frame from its bottom-right handle along its own x axis, then the group.
  await click(page, screen(SAMPLES.frameBackground));
  const frameHandles = (await readHandles(page))!;
  expect(frameHandles.rotation).toBe(0.25);
  await expectOverlay(page, frameHandles);
  const corner = frameHandles.corners[2];
  const widened = { x: corner.x + 20 * Math.cos(0.25), y: corner.y + 20 * Math.sin(0.25) };
  await drag(page, screen(corner), screen(widened));
  const resized = await readDocument(page);
  expect(resized.nodes.f1!.rotation).toBe(0.25);
  // Pointer events land on whole CSS pixels: half a page unit at zoom 2.
  expect(Math.abs(resized.nodes.f1!.frame.width - 220)).toBeLessThan(1);
  expect(Math.abs(resized.nodes.f1!.frame.height - 150)).toBeLessThan(1);

  await click(page, screen({ x: 390, y: 60 }));
  await expect(status).toHaveAttribute('data-selected', '1');
  const groupHandles = (await readHandles(page))!;
  expect(groupHandles.rotation).toBe(0);
  const groupCorner = groupHandles.corners[2];
  await drag(page, screen(groupCorner), screen({ x: groupCorner.x + 10, y: groupCorner.y + 10 }));
  const scaled = await readDocument(page);
  expect(scaled.nodes[groupId!]!.frame).toEqual({ x: 350, y: 40, width: 90, height: 110 });

  // Undo: the 9 edits back to the recoloured fixture (checked on the canvas while its paints
  // still differ from the clear colour), then the 3 recolours back to the fixture.
  const history = await page.evaluate(() => window.__p5Host!.editor.query({ type: 'history' }));
  expect(history.undoDepth).toBe(12);
  for (let i = 0; i < 9; i += 1) await page.getByTestId('undo').click();
  expect(await readDocument(page)).toEqual(RECOLOURED);
  await expect(status).toHaveAttribute('data-nodes', '4');
  if (rendering) await expectFixturePixels(page);
  for (let i = 0; i < 3; i += 1) await page.getByTestId('undo').click();
  await expect(page.getByTestId('undo')).toBeDisabled();
  expect(await readDocument(page)).toEqual(FIXTURE);

  const diagnostics = await page.evaluate(() =>
    window.__p5Host!.events.filter((event) => event.type === 'diagnostic'),
  );
  expect(diagnostics).toEqual([]);
  if (rendering) {
    const backend = await page.evaluate(() =>
      window.__nextHostRenderer!.diagnostics.filter((entry) => entry.severity !== 'info'),
    );
    expect(backend).toEqual([]);
  }
  await expect(page.getByTestId('error')).toHaveCount(0);
  expect(errors).toEqual([]);
  await page.locator('canvas').screenshot({ path: test.info().outputPath('m1-next-host.png') });
});

/** The overlay polygon sits on the query's corners, with eight handles. */
async function expectOverlay(page: Page, handles: SelectionHandles) {
  const selection = page.getByTestId('selection');
  await expect(selection).toHaveCount(1);
  await expect(page.getByTestId('handle')).toHaveCount(8);
  const drawn = ((await selection.getAttribute('points')) ?? '')
    .split(' ')
    .map((pair) => pair.split(',').map(Number));
  // The overlay is drawn in CSS pixels relative to the canvas: (page - position) * zoom.
  expect(drawn).toHaveLength(4);
  handles.corners.forEach((corner, index) => {
    expectClose(
      { x: drawn[index]![0]!, y: drawn[index]![1]! },
      { x: (corner.x - CAMERA.x) * CAMERA.zoom, y: (corner.y - CAMERA.y) * CAMERA.zoom },
      3,
    );
  });
}
