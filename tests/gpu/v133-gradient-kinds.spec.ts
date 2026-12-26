import { expect, test, type Page } from '@playwright/test';
import type {
  RenderCamera,
  RenderNodeSnapshot,
  RenderSceneSnapshot,
  SceneAffine,
  SceneColor,
  SceneGradient,
} from '@vector-studio/contracts';
import type { E23GradientPaintApi } from '../../apps/playground/src/e23-gradient-paint.js';
import { paintColorAt } from '../../packages/editor-core/src/eyedropper.js';
import {
  IDENTITY,
  decodeFrame,
  invert,
  multiply,
  rotate,
  transformPoint,
  translate,
} from '../support/p4-clip-oracle.js';

declare global {
  interface Window {
    __vectorStudioE23: E23GradientPaintApi;
  }
}

// V-133 contract (docs/plans/viz-v133-angular-diamond-gradients-contract.md), V133-A04: the pixels
// of angular and diamond gradients on the E23 check page, against the eyedropper's `paintColorAt`
// (R1). Each scene is drawn twice, once with opaque white paint, whose pixels at 255 with every
// pixel within 2 px at 255 too are the probes, and once with its gradient. Left out are the probes
// within 2 px of a seam, a hard stop's line or an edge between two cycles of `repeat`, and within 4 px of an angular
// centre.
//
//   pnpm test:v133-swiftshader                                            (headless container)
//   pnpm exec playwright test -c playwright.gpu.config.ts tests/gpu/v133-gradient-kinds.spec.ts

test.use({ trace: 'off' });
// Up to 18 scenes a test, each drawn four times and compared pixel by pixel.
test.describe.configure({ timeout: 300_000 });

const TOLERANCE = 2;
const EDGE = 2;
const CENTRE = 4;
const WHITE: SceneColor = { r: 1, g: 1, b: 1, a: 1 };
const RED: SceneColor = { r: 1, g: 0.1, b: 0, a: 1 };
const BLUE: SceneColor = { r: 0, g: 0.2, b: 1, a: 1 };
const HOME: RenderCamera = { position: { x: 0, y: 0 }, zoom: 1 };
const KINDS = ['angular', 'diamond'] as const;
type Kind = (typeof KINDS)[number];
type Paint = SceneColor | SceneGradient;

/** Four stops, two of them at 0.4, one of them half transparent. */
const STOPS: SceneGradient['stops'] = [
  { offset: 0.1, color: RED },
  { offset: 0.4, color: { r: 0.2, g: 0.9, b: 0.4, a: 0.5 } },
  { offset: 0.4, color: { r: 1, g: 0.9, b: 0, a: 1 } },
  { offset: 0.9, color: BLUE },
];

const gradient = (
  kind: Kind,
  transform: SceneAffine,
  spread: SceneGradient['spread'] = 'pad',
): SceneGradient => ({ kind, transform, stops: STOPS, spread });

/** The shapes, each about 200 × 120 local units from the origin, with one paint. */
const SHAPES = {
  'a rectangle': (paint: Paint) => ({
    kind: 'primitive',
    geometry: { kind: 'rectangle', width: 200, height: 120, cornerRadii: [0, 0, 0, 0] },
    style: { fill: paint, stroke: null },
  }),
  "a rectangle's stroke": (paint: Paint) => ({
    kind: 'primitive',
    geometry: { kind: 'rectangle', width: 200, height: 120, cornerRadii: [0, 0, 0, 0] },
    style: { fill: null, stroke: { color: paint, width: 24 } },
  }),
  'a path': (paint: Paint) => ({
    kind: 'path',
    geometry: PATH,
    style: { fill: paint, stroke: null },
  }),
  "a path's stroke": (paint: Paint) => ({
    kind: 'path',
    geometry: PATH,
    style: {
      fill: null,
      stroke: { color: paint, width: 24, cap: 'butt', join: 'round', miterLimit: 4 },
    },
  }),
  text: (paint: Paint) => ({
    kind: 'text',
    generation: 1,
    lang: 'en',
    runs: [56, 112].map((y) => ({
      fontList: '"Arial", "Liberation Sans", sans-serif',
      size: 60,
      color: paint,
      weight: 700,
      underline: { x: 0, width: 200 },
      clusters: [...'HEMI'].map((text, at) => ({ text, x: at * 50, y, advance: 50 })),
    })),
  }),
} as const;
const PATH = {
  kind: 'path',
  verbs: ['move', 'cubic', 'line', 'line', 'close'],
  points: [0, 20, 60, -20, 140, -20, 200, 20, 190, 120, 10, 120],
  fillRule: 'nonzero',
} as const;

type Case = Readonly<{
  name: string;
  shape: keyof typeof SHAPES;
  paint: SceneGradient;
  transform: SceneAffine;
  camera?: RenderCamera;
  /** A container around the shape. */
  parent?: Readonly<{ transform: SceneAffine; opacity: number; clip: boolean }>;
}>;

function snapshot(one: Case, white: boolean): RenderSceneSnapshot {
  const { parent } = one;
  const leaf = {
    id: 'leaf',
    parentId: parent === undefined ? null : 'parent',
    transform: one.transform,
    visible: true,
    opacity: white ? 1 : 0.8,
    ...SHAPES[one.shape](white ? WHITE : one.paint),
  } as unknown as RenderNodeSnapshot;
  const nodes: RenderNodeSnapshot[] =
    parent === undefined
      ? [leaf]
      : [
          {
            id: 'parent',
            parentId: null,
            transform: parent.transform,
            visible: true,
            opacity: white ? 1 : parent.opacity,
            kind: 'container',
            children: ['leaf'],
            clip: parent.clip ? { kind: 'rect', x: 10, y: 8, width: 170, height: 105 } : null,
          },
          leaf,
        ];
  return {
    identity: { documentId: 'v133', pageId: 'page' },
    revision: 1,
    nodes,
    rootOrder: [nodes[0]!.id],
  };
}

async function open(page: Page, dpr: number): Promise<void> {
  await page.goto(`/e23-gradient-paint.html?text=atlas&groups=isolated&dpr=${dpr}`);
  await page.waitForFunction(() => window.__vectorStudioE23 !== undefined, undefined, {
    timeout: 60_000,
  });
  const ready = await page.evaluate(() => window.__vectorStudioE23.ready);
  expect(ready, JSON.stringify(ready)).toMatchObject({ supported: true });
}

/** The offsets of the pixels within `EDGE` px. */
const NEAR = [-2, -1, 0, 1, 2].flatMap((y) =>
  [-2, -1, 0, 1, 2].filter((x) => Math.hypot(x, y) <= EDGE).map((x) => [x, y] as const),
);
/** Points on the circle of radius `EDGE`, and its middle. */
const DISK = [
  [0, 0] as const,
  ...Array.from({ length: 16 }, (_, index) => {
    const angle = (index * Math.PI) / 8;
    return [EDGE * Math.cos(angle), EDGE * Math.sin(angle)] as const;
  }),
];

async function frameOf(page: Page, one: Case, white: boolean) {
  const args = [snapshot(one, white), one.camera ?? HOME] as const;
  // The glyph budget is 64 rasters a frame, so the second render has them all.
  await page.evaluate(([s, c]) => window.__vectorStudioE23.render(s, c), args);
  const result = await page.evaluate(([s, c]) => window.__vectorStudioE23.render(s, c), args);
  expect(result.status).toBe('applied');
  const { width, height, rgbaBase64 } = result.frame;
  return { width, height, rgba: decodeFrame(rgbaBase64) };
}

/** The affine from physical pixels to gradient space. */
function toGradient(one: Case, dpr: number): { local: SceneAffine; map: SceneAffine } {
  const { position, zoom } = one.camera ?? HOME;
  const document: SceneAffine = [1 / (zoom * dpr), 0, 0, 1 / (zoom * dpr), position.x, position.y];
  const world = multiply(one.parent?.transform ?? IDENTITY, one.transform);
  const local = multiply(invert(world), document);
  return { local, map: multiply(invert(one.paint.transform), local) };
}

/** Whether a jump of the paint lies within `EDGE` px of the pixel centre `(x, y)`. */
function nearJump(paint: SceneGradient, map: SceneAffine, x: number, y: number): boolean {
  const points = DISK.map(([dx, dy]) => transformPoint(map, x + dx, y + dy));
  const angular = paint.kind === 'angular';
  if (angular) {
    // The seam: the disk has points on both sides of the positive x axis.
    const right = points.filter(([gx]) => gx > 0);
    if (right.some(([, gy]) => gy >= 0) && right.some(([, gy]) => gy <= 0)) return true;
  }
  const t = points.map(([gx, gy]) =>
    angular ? (Math.atan2(gy, gx) / (2 * Math.PI) + 1) % 1 : Math.abs(gx) + Math.abs(gy),
  );
  const [low, high] = [Math.min(...t), Math.max(...t)];
  if (angular || paint.spread === 'pad') return low <= 0.4 && high >= 0.4;
  if (paint.spread === 'repeat' && Math.floor(low) !== Math.floor(high)) return true;
  // The hard stop's line of each cycle, which runs back in every second one of `reflect`.
  for (let cycle = Math.floor(low); cycle <= high; cycle += 1) {
    const at = paint.spread === 'reflect' && cycle % 2 === 1 ? cycle + 0.6 : cycle + 0.4;
    if (low <= at && high >= at) return true;
  }
  return false;
}

type Seen = { probes: number; worst: number; zeroRow: number; zeroColumn: number };

async function check(page: Page, one: Case, dpr: number): Promise<Seen> {
  const mask = await frameOf(page, one, true);
  const frame = await frameOf(page, one, false);
  const { local, map } = toGradient(one, dpr);
  const [cx, cy] = transformPoint(invert(map), 0, 0);
  const opacity = 0.8 * (one.parent?.opacity ?? 1);
  const solid = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < mask.width && y < mask.height
      ? mask.rgba[(y * mask.width + x) * 4] === 255
      : false;
  const seen: Seen = { probes: 0, worst: 0, zeroRow: 0, zeroColumn: 0 };
  let at = '';
  for (let y = 0; y < frame.height; y += 1) {
    for (let x = 0; x < frame.width; x += 1) {
      if (!solid(x, y) || !NEAR.every(([dx, dy]) => solid(x + dx, y + dy))) continue;
      const [px, py] = [x + 0.5, y + 0.5];
      if (one.paint.kind === 'angular' && Math.hypot(px - cx, py - cy) <= CENTRE) continue;
      if (nearJump(one.paint, map, px, py)) continue;
      const [lx, ly] = transformPoint(local, px, py);
      const expected = paintColorAt(one.paint, { x: lx, y: ly });
      seen.probes += 1;
      const [gx, gy] = transformPoint(map, px, py);
      if (Math.abs(gy) < 1e-9) seen.zeroRow += 1;
      if (Math.abs(gx) < 1e-9) seen.zeroColumn += 1;
      const offset = (y * frame.width + x) * 4;
      (['r', 'g', 'b'] as const).forEach((lane, index) => {
        const value = expected[lane] * expected.a * opacity * 255;
        const off = Math.abs(frame.rgba[offset + index]! - value);
        if (off <= seen.worst) return;
        seen.worst = off;
        at = `(${x}, ${y}) ${lane}: ${frame.rgba[offset + index]} for ${value.toFixed(2)}`;
      });
    }
  }
  console.log(
    `v133 ${one.name} dpr ${dpr}: ${seen.probes} probes, worst ${seen.worst.toFixed(2)} at ${at}`,
  );
  expect(seen.probes, one.name).toBeGreaterThan(500);
  expect(seen.worst, `${one.name} at ${at}`).toBeLessThanOrEqual(TOLERANCE);
  return seen;
}

/** About the shape's middle; `half` a pixel puts the centre and its axes on pixel centres. */
const upright = (half: number): SceneAffine => [90, 0, 0, 55, 100 + half, 60 + half];
const SHEARED: SceneAffine = [80, 25, -45, 40, 96, 55];

for (const dpr of [1, 2]) {
  for (const kind of KINDS) {
    test(`V133-A04 ${kind} on every kind of draw, dpr ${dpr}`, async ({ page }) => {
      await open(page, dpr);
      for (const shape of Object.keys(SHAPES) as (keyof typeof SHAPES)[]) {
        const straight = await check(
          page,
          {
            name: `${kind} ${shape}`,
            shape,
            paint: gradient(kind, upright(0.5 / dpr)),
            transform: translate(20, 20),
          },
          dpr,
        );
        // The row and the column through the centre are among the probes.
        if (shape === 'a rectangle' || shape === 'a path') {
          expect(straight.zeroRow).toBeGreaterThan(20);
          expect(straight.zeroColumn).toBeGreaterThan(20);
        }
        await check(
          page,
          {
            name: `${kind} ${shape}, sheared, under a rotated parent`,
            shape,
            paint: gradient(kind, SHEARED),
            transform: translate(10, 5),
            parent: { transform: rotate(20, 90, 20), opacity: 1, clip: false },
          },
          dpr,
        );
      }
    });
  }
}

test('V133-A04 zoomed, mirrored, clipped, in a layer and with every spread', async ({ page }) => {
  await open(page, 1);
  const zoomed: RenderCamera = { position: { x: 12, y: 9 }, zoom: 1.7 };
  const parent = (opacity: number, clip: boolean) => ({
    transform: rotate(8, 40, 10),
    opacity,
    clip,
  });
  const MIRRORED: SceneAffine = [40, 10, 15, -30, 100, 60];
  for (const shape of ['a rectangle', 'a path', 'text'] as const) {
    for (const kind of KINDS) {
      const at = { shape, transform: translate(20, 20), paint: gradient(kind, MIRRORED) };
      const cases: Case[] = [
        { ...at, name: 'zoomed', camera: zoomed },
        { ...at, name: 'clipped', parent: parent(1, true) },
        { ...at, name: 'layer', parent: parent(0.6, false) },
        { ...at, name: 'clip and layer', parent: parent(0.6, true) },
        { ...at, name: 'reflect', paint: gradient(kind, MIRRORED, 'reflect') },
        { ...at, name: 'repeat', paint: gradient(kind, MIRRORED, 'repeat') },
      ];
      for (const one of cases)
        await check(page, { ...one, name: `${kind} ${shape} ${one.name}` }, 1);
    }
  }
});

test('V133-A04 the colours beside the seam of an angular gradient', async ({ page }) => {
  await open(page, 1);
  // The first stop is at 0.1 and the last at 0.9; the seam runs at 30° from (120, 80).
  const paint = gradient('angular', rotate(30, 100, 60));
  const frame = await frameOf(
    page,
    { name: 'seam', shape: 'a rectangle', paint, transform: translate(20, 20) },
    false,
  );
  const [ux, uy] = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)];
  for (const along of [15, 40, 70]) {
    for (const [side, color] of [
      [3, RED],
      [-3, BLUE],
    ] as const) {
      const x = Math.floor(120 + along * ux - side * uy);
      const y = Math.floor(80 + along * uy + side * ux);
      const offset = (y * frame.width + x) * 4;
      (['r', 'g', 'b'] as const).forEach((lane, index) => {
        const off = Math.abs(frame.rgba[offset + index]! - color[lane] * 0.8 * 255);
        expect(off, `${along} along, ${side} beside, ${lane}`).toBeLessThanOrEqual(TOLERANCE);
      });
    }
  }
});
