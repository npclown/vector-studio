import path from 'node:path';
import type {
  Gradient,
  GradientKind,
  GradientOverlay,
  PagePoint,
  SceneAffine,
} from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import { paintColorAt } from '../../packages/editor-core/src/eyedropper.js';
import { decodeFrame, invert, multiply, transformPoint } from '../support/p4-clip-oracle.js';
import {
  box,
  documentOf,
  home,
  ok,
  open,
  paint,
  pointAt,
  read,
  ready,
  WHITE,
  type Fields,
  type Hook,
} from '../v129-editable-booleans/support.js';
import { exportFile, pixels } from '../v30-export/support.js';

// V-133 contract (docs/plans/viz-v133-angular-diamond-gradients-contract.md), V133-A12: angular and
// diamond gradients chosen in the studio's panel and placed on its canvas, the presented canvas
// read against the eyedropper's `paintColorAt` with A04's left-out probes. Runs in
// playwright.v133-gradients.config.ts (headed Chrome and Edge, or the headless smoke project).
// V133_SHOTS names a folder for the screenshots.

const LIMIT = 2;
/** What A04 leaves out around the jumps and the edges, and around an angular centre, in px. */
const EDGE = 2;
const CENTRE = 4;
/** Where `home` puts the page's origin in the canvas. */
const ORIGIN = 40;
const HARD = 0.4;
const STOPS: Gradient['stops'] = [
  { offset: 0.1, color: { r: 1, g: 0.1, b: 0, a: 1 } },
  { offset: HARD, color: { r: 0.2, g: 0.9, b: 0.4, a: 1 } },
  { offset: HARD, color: { r: 1, g: 0.9, b: 0, a: 1 } },
  { offset: 0.9, color: { r: 0, g: 0.2, b: 1, a: 1 } },
];
const PRESET: SceneAffine = [0.5, 0, 0, 0.5, 0.5, 0.5];
const PLACED: SceneAffine = [0.4, 0.2, -0.15, 0.5, 0.45, 0.6];
const BLACK = { r: 0, g: 0, b: 0, a: 1 };
const gradient = (kind: GradientKind, transform: SceneAffine, stops = STOPS): Gradient => ({
  kind,
  transform,
  stops,
  spread: 'pad',
});
const NAMES = { angular: 'Angular gradient', diamond: 'Diamond gradient' } as const;
type Kind = keyof typeof NAMES;
const KINDS = ['angular', 'diamond'] as const satisfies readonly Kind[];

const FRAMES = {
  fill: box(20, 20, 240, 160),
  stroke: box(300, 40, 200, 120),
  text: box(20, 220, 300, 110),
} as const;
type Place = keyof typeof FRAMES;
const PLACES = ['fill', 'stroke', 'text'] as const satisfies readonly Place[];

const strokeOf = (color: unknown) => ({
  color,
  width: 36,
  cap: 'butt',
  join: 'miter',
  miterLimit: 4,
  dash: null,
});
/** A black board with a layer for each place, each painted with `of(place)`. */
function board(of: (place: Place) => unknown) {
  const { add, document } = documentOf(['board']);
  add('board', 'page', 'frame', box(0, 0, 540, 360), {
    children: [...PLACES],
    ...paint(BLACK),
  });
  add('fill', 'board', 'rectangle', FRAMES.fill, {
    cornerRadii: [0, 0, 0, 0],
    ...paint(WHITE),
    fills: [{ paint: of('fill'), visible: true, opacity: 1, blendMode: 'normal' }],
  });
  add('stroke', 'board', 'ellipse', FRAMES.stroke, { fills: [], stroke: strokeOf(of('stroke')) });
  add('text', 'board', 'text', FRAMES.text, {
    align: 'left',
    lineHeight: 1.2,
    letterSpacing: 0,
    sizing: 'fixed',
    runs: [{ text: 'HEMI', family: 'Arial', size: 90, weight: 700, color: of('text') }],
  });
  return document;
}

type Image = Readonly<{ width: number; height: number; at: (x: number, y: number) => number[] }>;
/** The presented canvas, or null while there is none. */
async function presented(page: Page): Promise<Image | null> {
  const frame = await page.evaluate(async () => {
    type Frame = Readonly<{ width: number; height: number; rgba: Uint8Array }>;
    const hooks = window as unknown as {
      __nextHostRenderer?: Readonly<{ capture: () => Promise<Frame> }>;
    };
    const seen = await hooks.__nextHostRenderer?.capture().catch(() => null);
    if (seen === null || seen === undefined) return null;
    let text = '';
    for (let at = 0; at < seen.rgba.length; at += 0x8000) {
      text += String.fromCharCode(...seen.rgba.subarray(at, at + 0x8000));
    }
    return { width: seen.width, height: seen.height, bytes: btoa(text) };
  });
  if (frame === null) return null;
  const data = decodeFrame(frame.bytes);
  const at = (x: number, y: number) => {
    const from = (y * frame.width + x) * 4;
    return [data[from]!, data[from + 1]!, data[from + 2]!];
  };
  return { width: frame.width, height: frame.height, at };
}

const DISK = [
  [0, 0] as const,
  ...Array.from({ length: 16 }, (_, index) => {
    const angle = (index * Math.PI) / 8;
    return [EDGE * Math.cos(angle), EDGE * Math.sin(angle)] as const;
  }),
];
/** Whether the seam or the hard stop's line lies within `EDGE` px of the page point. */
function nearJump(kind: GradientKind, map: SceneAffine, x: number, y: number): boolean {
  const points = DISK.map(([dx, dy]) => transformPoint(map, x + dx, y + dy));
  const right = points.filter(([gx]) => gx > 0);
  if (kind === 'angular') {
    if (right.some(([, gy]) => gy >= 0) && right.some(([, gy]) => gy <= 0)) return true;
  }
  const t = points.map(([gx, gy]) =>
    kind === 'angular' ? (Math.atan2(gy, gx) / (2 * Math.PI) + 1) % 1 : Math.abs(gx) + Math.abs(gy),
  );
  return Math.min(...t) <= HARD && Math.max(...t) >= HARD;
}

type Spots = readonly (readonly [number, number])[];
/** The page pixels of each place that its paint covers with everything within `EDGE` px. */
async function coveredPixels(page: Page): Promise<Record<Place, Spots>> {
  await open(
    page,
    board(() => WHITE),
  );
  let found = { fill: [], stroke: [], text: [] } as Record<Place, Spots>;
  const look = async () => {
    const image = await presented(page);
    if (image === null) return 0;
    const solid = (x: number, y: number) => image.at(x + ORIGIN, y + ORIGIN)[0] === 255;
    const near = [-2, -1, 0, 1, 2].flatMap((y) =>
      [-2, -1, 0, 1, 2].filter((x) => Math.hypot(x, y) <= EDGE).map((x) => [x, y] as const),
    );
    const inside = (place: Place) => {
      const { x: left, y: top, width, height } = FRAMES[place];
      const spots: [number, number][] = [];
      // The stroke lies half outside its frame.
      for (let y = top - 18; y < top + height + 18; y += 1) {
        for (let x = left - 18; x < left + width + 18; x += 1) {
          if (near.every(([dx, dy]) => solid(x + dx, y + dy))) spots.push([x, y]);
        }
      }
      return spots;
    };
    found = { fill: inside('fill'), stroke: inside('stroke'), text: inside('text') };
    return Math.min(...PLACES.map((place) => found[place].length));
  };
  await expect.poll(look, { timeout: 60_000 }).toBeGreaterThan(1000);
  return found;
}

type Layer = Fields &
  Readonly<{
    fills: readonly { paint: Gradient }[];
    stroke: { color: Gradient };
    runs: readonly { color: Gradient }[];
  }>;
async function paintOf(page: Page, place: Place): Promise<Gradient> {
  const node = (await read(page)).nodes[place] as unknown as Layer;
  if (place === 'fill') return node.fills[0]!.paint;
  return place === 'stroke' ? node.stroke.color : node.runs[0]!.color;
}

/** The largest difference of `image` from `of` on the probes among `spots`, and how many. */
function compare(image: Image, of: Gradient, place: Place, spots: Spots, origin: PagePoint) {
  const { x, y, width, height } = FRAMES[place];
  const unit: SceneAffine = [1 / width, 0, 0, 1 / height, -x / width, -y / height];
  const map = multiply(invert(of.transform), unit);
  const [cx, cy] = transformPoint(invert(map), 0, 0);
  const seen = { probes: 0, worst: 0, at: '' };
  for (const [px, py] of spots) {
    const [mx, my] = [px + 0.5, py + 0.5];
    if (of.kind === 'angular' && Math.hypot(mx - cx, my - cy) <= CENTRE) continue;
    if (nearJump(of.kind, map, mx, my)) continue;
    const [ux, uy] = transformPoint(unit, mx, my);
    const { r, g, b } = paintColorAt(of, { x: ux, y: uy });
    seen.probes += 1;
    const read = image.at(px + origin.x, py + origin.y);
    [r, g, b].forEach((wanted, lane) => {
      const off = Math.abs(read[lane]! - wanted * 255);
      if (off > seen.worst) Object.assign(seen, { worst: off, at: `${px}, ${py}` });
    });
  }
  return seen;
}
/** Waits until the canvas shows the gradient the document has at `place`. */
async function drawn(page: Page, place: Place, spots: Spots, what: string) {
  const of = await paintOf(page, place);
  let seen = { probes: 0, worst: 999, at: '' };
  const worst = async () => {
    const image = await presented(page);
    if (image !== null) seen = compare(image, of, place, spots, { x: ORIGIN, y: ORIGIN });
    return seen.worst;
  };
  await expect.poll(worst, { message: what, timeout: 60_000 }).toBeLessThanOrEqual(LIMIT);
  expect(seen.probes, what).toBeGreaterThan(800);
  console.log(`v133 ${what}: ${seen.probes} probes, worst ${seen.worst.toFixed(2)} at ${seen.at}`);
}

async function shoot(page: Page, name: string) {
  const folder = process.env.V133_SHOTS ?? test.info().outputPath();
  await page.screenshot({ path: path.join(folder, `${name}-${test.info().project.name}.png`) });
}
const TYPES = { fill: 'Fill type', stroke: 'Stroke type', text: 'Text type' } as const;
const typeMenu = (page: Page, place: Place) =>
  page.getByTestId('property-panel').getByLabel(TYPES[place], { exact: true });
const overlay = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __p5Host: Hook }).__p5Host.editor.query({ type: 'gradientOverlay' }),
  ) as Promise<GradientOverlay>;
const undoDepth = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot().history.undoDepth,
  );
/** Where the square of stop `index` is, on the page at zoom 1. */
async function square(page: Page, index: number): Promise<PagePoint> {
  const { stops, stopDistance } = await overlay(page);
  const { point, normal } = stops[index]!;
  return { x: point.x + normal.x * stopDistance, y: point.y + normal.y * stopDistance };
}
async function drag(page: Page, points: readonly PagePoint[]) {
  for (const [index, { x, y }] of points.entries()) {
    await page.mouse.move(...(await pointAt(page, x, y)), { steps: index === 0 ? 1 : 3 });
    if (index === 0) await page.mouse.down();
  }
  await page.mouse.up();
}

test('V133-A12 the types chosen for a fill, a stroke and a text', async ({ page }) => {
  test.setTimeout(240_000);
  const spots = await coveredPixels(page);
  await open(
    page,
    board(() => gradient('linear', [1, 0, 0, 1, 0, 0])),
  );
  await ok(page, { type: 'setSnapping', enabled: false });
  for (const place of PLACES) {
    await ok(page, { type: 'setSelection', ids: [place] });
    const menu = typeMenu(page, place);
    // From a linear gradient the preset, and then the place is kept.
    await menu.selectOption({ label: NAMES.angular });
    expect(await paintOf(page, place)).toEqual(gradient('angular', PRESET));
    await drawn(page, place, spots[place], `${place} angular`);
    await expect(menu.locator('option:checked')).toHaveText(NAMES.angular);
    const spread = page.getByLabel(TYPES[place].replace('type', 'spread'), { exact: true });
    await expect(spread).toHaveCount(0);
    await menu.selectOption({ label: 'Radial gradient' });
    const placed = gradient('radial', PLACED);
    if (place === 'text') {
      await ok(page, {
        type: 'setTextStyle',
        id: place,
        start: 0,
        end: 4,
        style: { color: placed },
      });
    } else {
      const style = place === 'fill' ? { fill: placed } : { stroke: { color: placed } };
      await ok(page, { type: 'setStyle', ids: [place], style });
    }
    for (const kind of KINDS) {
      await menu.selectOption({ label: NAMES[kind] });
      expect(await paintOf(page, place)).toEqual(gradient(kind, PLACED));
      await drawn(page, place, spots[place], `${place} ${kind}, placed`);
    }
    await expect(spread).toHaveCount(1);
  }
  await shoot(page, 'types');
});

test('V133-A12 each edited on the canvas', async ({ page }) => {
  test.setTimeout(240_000);
  const spots = await coveredPixels(page);
  const [cx, cy] = [140, 100];
  /** A circle of radius 60 about the middle of the fill. */
  const circle: SceneAffine = [60 / 240, 0, 0, 60 / 160, 0.5, 0.5];
  const around = (turns: number, radius: number): PagePoint => ({
    x: cx + radius * Math.cos(2 * Math.PI * turns),
    y: cy + radius * Math.sin(2 * Math.PI * turns),
  });
  await open(
    page,
    board((place) => gradient(place === 'fill' ? 'angular' : 'linear', circle)),
  );
  await ok(page, { type: 'setSelection', ids: ['fill'] });
  await page.getByTestId('fill-gradient-edit').click();
  await expect(page.getByTestId('gradient-stop')).toHaveCount(4);
  await drawn(page, 'fill', spots.fill, 'before the drags');
  await shoot(page, 'angular');
  const steps = await undoDepth(page);

  // The end turned a quarter: so are the colours, and the ring with its stops.
  await drag(page, [around(0, 60), around(0.12, 62), around(0.25, 60)]);
  let line = await overlay(page);
  expect(line.end.x).toBeCloseTo(cx, 0);
  expect(line.end.y).toBeCloseTo(cy + 60, 0);
  expect((await paintOf(page, 'fill')).transform[1]).toBeCloseTo(60 / 160, 2);
  await drawn(page, 'fill', spots.fill, 'angular, turned');
  expect(await undoDepth(page)).toBe(steps + 1);

  // The last stop dragged back around the ring from 0.9 to 0.3, past the two at 0.4.
  const start = await square(page, 3);
  await page.mouse.move(...(await pointAt(page, start.x, start.y)));
  await expect(page.getByTestId('canvas-host')).toHaveCSS('cursor', 'move');
  await drag(page, [
    start,
    ...Array.from({ length: 6 }, (_, index) => around(0.25 + 0.9 - 0.1 * (index + 1), 76)),
  ]);
  const moved = (await paintOf(page, 'fill')).stops;
  expect(moved.map((stop) => +stop.offset.toFixed(2))).toEqual([0.1, 0.3, 0.4, 0.4]);
  expect(moved[1]!.color).toEqual(STOPS[3]!.color);
  await drawn(page, 'fill', spots.fill, 'angular, a stop moved');
  await shoot(page, 'angular-dragged');
  expect(await undoDepth(page)).toBe(steps + 2);

  // The keys act on the canvas after a press.
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+z');
  expect(await paintOf(page, 'fill')).toEqual(gradient('angular', circle));
  await drawn(page, 'fill', spots.fill, 'angular, undone');

  // The type changes in the mode; a diamond gradient's centre moves it, its stops lie on the line.
  await typeMenu(page, 'fill').selectOption({ label: NAMES.diamond });
  await expect(page.getByTestId('gradient-stop')).toHaveCount(4);
  await drag(page, [
    { x: cx, y: cy },
    { x: cx - 40, y: cy + 10 },
  ]);
  line = await overlay(page);
  expect([line.start.x, line.start.y].map(Math.round)).toEqual([cx - 40, cy + 10]);
  expect([line.end.x, line.end.y].map(Math.round)).toEqual([cx + 20, cy + 10]);
  await drag(page, [line.end, { x: cx + 40, y: cy + 50 }]);
  await drawn(page, 'fill', spots.fill, 'diamond, placed');
  await shoot(page, 'diamond');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('gradient-edit')).toHaveCount(0);
});

test('V133-A12 styles, exports and a reload', async ({ page }) => {
  test.setTimeout(240_000);
  const spots = await coveredPixels(page);
  await open(
    page,
    board((place) => gradient(place === 'fill' ? 'angular' : 'diamond', PLACED)),
  );

  // A colour style of each, from the row's menu.
  for (const place of ['fill', 'stroke'] as const) {
    await ok(page, { type: 'setSelection', ids: [place] });
    await page.getByTestId(`${place}-bind`).click();
    await page.getByTestId(`${place}-create`).click();
    await expect(page.getByTestId(`${place}-binding`)).toBeVisible();
  }
  await ok(page, { type: 'setSelection', ids: [] });
  const swatch = (n: number) =>
    page
      .getByTestId(`style-${n}-swatch`)
      .evaluate((node) => getComputedStyle(node).backgroundImage);
  expect(await swatch(1)).toMatch(/^conic-gradient\(from 90deg/u);
  expect((await swatch(2)).match(/linear-gradient\(/gu)).toHaveLength(4);
  const row = page.getByTestId('styles-panel');
  await row.scrollIntoViewIfNeeded();
  await shoot(page, 'styles');

  // The three files from the panel.
  const file = async (format: 'png' | 'svg' | 'pdf') => {
    const data = await exportFile(page, 'board', format);
    // No note: nothing is left out of any of them.
    await expect(page.getByTestId('export-message')).toHaveCount(0);
    return data;
  };
  const png = await file('png');
  const svg = (await file('svg')).toString('utf8');
  const pdf = await file('pdf');
  const picture = await pixels(page, png);
  const image: Image = {
    ...picture,
    at: (x, y) => [0, 1, 2].map((lane) => picture.data[(y * picture.width + x) * 4 + lane]! * 255),
  };
  for (const place of PLACES) {
    const of = await paintOf(page, place);
    const seen = compare(image, of, place, spots[place], { x: 0, y: 0 });
    console.log(`v133 PNG ${place}: ${seen.probes} probes, worst ${seen.worst.toFixed(2)}`);
    expect(seen.probes).toBeGreaterThan(800);
    expect(seen.worst, `${place} at ${seen.at}`).toBeLessThanOrEqual(LIMIT);
  }
  const marks = [...svg.matchAll(/data-vector-studio-gradient="([^"]*)"/gu)].map(
    ([, text]) => (JSON.parse(text!.replaceAll('&quot;', '"')) as Gradient).kind,
  );
  expect(marks.sort()).toEqual(['angular', 'diamond', 'diamond']);
  expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');

  // Stored and read back.
  const before = await read(page);
  const written = () =>
    page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  await expect.poll(written).toBe(true);
  await page.reload();
  await ready(page);
  const after = await read(page);
  expect([after.id, after.nodes]).toEqual([before.id, before.nodes]);
  await home(page);
  for (const place of PLACES) await drawn(page, place, spots[place], `${place}, reloaded`);
  await ok(page, { type: 'setSelection', ids: ['fill'] });
  await expect(page.getByTestId('fill-binding')).toBeVisible();
});

test('V133-A12 the handles on a green, a white and a black layer', async ({ page }) => {
  const layers = {
    green: { r: 43 / 255, g: 138 / 255, b: 62 / 255, a: 1 },
    white: WHITE,
    black: BLACK,
  };
  for (const kind of KINDS) {
    for (const [name, color] of Object.entries(layers)) {
      const flat = gradient(
        kind,
        PLACED,
        [0, 0.3, 0.55, 0.8].map((offset) => ({ offset, color })),
      );
      await open(
        page,
        board(() => flat),
      );
      await ok(page, { type: 'enterGradientEdit', id: 'fill', paint: { kind: 'fill', index: 0 } });
      const wanted = [color.r, color.g, color.b].map((lane) => Math.round(lane * 255));
      const corner = async () => (await presented(page))?.at(ORIGIN + 25, ORIGIN + 25);
      await expect.poll(corner, { timeout: 60_000 }).toEqual(wanted);
      await expect(page.getByTestId('gradient-stop')).toHaveCount(4);
      await shoot(page, `handles-${kind}-${name}`);
    }
  }
});
