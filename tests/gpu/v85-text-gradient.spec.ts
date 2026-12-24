import { expect, test, type Page } from '@playwright/test';
import type {
  RenderCamera,
  RenderNodeSnapshot,
  RenderSceneSnapshot,
  SceneAffine,
  SceneColor,
  SceneGradient,
  SceneTextRun,
} from '@vector-studio/contracts';
import type { E23GradientPaintApi } from '../../apps/playground/src/e23-gradient-paint.js';
import { decodeFrame, multiply, rotate, translate } from '../support/p4-clip-oracle.js';

declare global {
  interface Window {
    __vectorStudioE23: E23GradientPaintApi;
  }
}

// V-85 contract (docs/plans/viz-v85-text-gradient-contract.md), V85-A4: the pixels of gradient text on the E23
// check page with `text=atlas&groups=isolated`. Each scene is captured twice: once with opaque
// white text at opacity 1, whose pixels at 255 are the fully covered ones (bars, and the
// interiors of glyphs), and once with its paints. At every fully covered pixel the second frame
// is compared with a binary64 evaluation of E23-K1 to K3 at the pixel centre.
//
//   V85_CHROMIUM=<chromium> pnpm test:v85-swiftshader                     (headless container)
//   pnpm exec playwright test -c playwright.gpu.config.ts tests/gpu/v85-text-gradient.spec.ts

test.use({ trace: 'off' });

const TOLERANCE = 3;
const WHITE: SceneColor = { r: 1, g: 1, b: 1, a: 1 };
const GREEN: SceneColor = { r: 0.1, g: 0.8, b: 0.3, a: 0.75 };
const FONT = '"Arial", "Liberation Sans", sans-serif';

const gradient = (
  kind: SceneGradient['kind'],
  spread: SceneGradient['spread'],
  transform: SceneAffine,
): SceneGradient => ({
  kind,
  spread,
  transform,
  stops: [
    { offset: 0.1, color: { r: 1, g: 0.1, b: 0, a: 1 } },
    { offset: 0.5, color: { r: 0.2, g: 0.9, b: 0.4, a: 0.4 } },
    { offset: 0.9, color: { r: 0, g: 0.2, b: 1, a: 0.9 } },
  ],
});

/** The bands of the text, top to bottom in local units: one run each, `BAND` high. */
const BAND = 60;
type Paint = SceneTextRun['color'];

function textNode(paints: readonly Paint[], parentId: string | null, transform: SceneAffine) {
  const sizes = [52, 44, 30];
  const node: RenderNodeSnapshot = {
    id: 'text',
    parentId,
    transform,
    visible: true,
    opacity: 0.8,
    kind: 'text',
    generation: 1,
    lang: 'en',
    runs: paints.map((color, index) => {
      const size = sizes[index]!;
      const y = index * BAND + 46;
      return {
        fontList: FONT,
        size,
        color,
        weight: 700,
        underline: { x: 4, width: 210 },
        clusters: [...'HEMI'].map((text, at) => ({ text, x: 6 + at * 52, y, advance: 50 })),
      };
    }),
  };
  return node;
}

type Case = Readonly<{
  name: string;
  paints: readonly Paint[];
  world: SceneAffine;
  camera: RenderCamera;
  /** The transform and opacity of a container around the text, with a clip or none. */
  around?: Readonly<{ transform: SceneAffine; opacity: number; clip: boolean }>;
}>;

function snapshot(one: Case, white: boolean): RenderSceneSnapshot {
  const { around } = one;
  const paints = white ? one.paints.map(() => WHITE) : one.paints;
  const text = textNode(paints, around === undefined ? null : 'around', one.world);
  const leaf = white ? { ...text, opacity: 1 } : text;
  const nodes: RenderNodeSnapshot[] =
    around === undefined
      ? [leaf]
      : [
          {
            id: 'around',
            parentId: null,
            transform: around.transform,
            visible: true,
            opacity: white ? 1 : around.opacity,
            kind: 'container',
            children: ['text'],
            clip: around.clip ? { kind: 'rect', x: 20, y: 15, width: 190, height: 170 } : null,
          },
          leaf,
        ];
  return {
    identity: { documentId: 'v85', pageId: 'page' },
    revision: 1,
    nodes,
    rootOrder: [around === undefined ? 'text' : 'around'],
  };
}

function inverse([a, b, c, d, e, f]: SceneAffine, x: number, y: number): [number, number] {
  const det = a * d - b * c;
  return [(d * (x - e) - c * (y - f)) / det, (a * (y - f) - b * (x - e)) / det];
}

/** E23-K1 to K3 at a local point: the premultiplied paint, or null at a seam of `repeat`. */
function paintAt(paint: Paint, x: number, y: number): readonly number[] | null {
  const premultiplied = ({ r, g, b, a }: SceneColor) => [r * a, g * a, b * a, a];
  if (!('kind' in paint)) return premultiplied(paint);
  const [gx, gy] = inverse(paint.transform, x, y);
  let t = paint.kind === 'linear' ? gx : Math.hypot(gx, gy);
  if (paint.spread === 'pad') t = Math.min(1, Math.max(0, t));
  else if (paint.spread === 'repeat') {
    if (Math.abs(t - Math.round(t)) < 1e-3) return null;
    t -= Math.floor(t);
  } else t = 1 - Math.abs(t - 2 * Math.floor(t / 2) - 1);
  const { stops } = paint;
  if (t < stops[0]!.offset) return premultiplied(stops[0]!.color);
  const next = stops.findIndex(({ offset }) => offset > t);
  if (next === -1) return premultiplied(stops.at(-1)!.color);
  const [low, high] = [stops[next - 1]!, stops[next]!];
  const weight = (t - low.offset) / (high.offset - low.offset);
  const to = premultiplied(high.color);
  return premultiplied(low.color).map((lane, i) => lane + weight * (to[i]! - lane));
}

async function open(page: Page, dpr: number): Promise<void> {
  await page.goto(`/e23-gradient-paint.html?text=atlas&groups=isolated&dpr=${dpr}`);
  await page.waitForFunction(() => window.__vectorStudioE23 !== undefined, undefined, {
    timeout: 60_000,
  });
  const ready = await page.evaluate(() => window.__vectorStudioE23.ready);
  expect(ready, JSON.stringify(ready)).toMatchObject({ supported: true });
}

async function check(page: Page, one: Case, dpr: number) {
  const render = async (white: boolean) => {
    const scene = snapshot(one, white);
    // The glyph budget is 64 rasters a frame, so the second render has them all.
    await page.evaluate(([s, c]) => window.__vectorStudioE23.render(s, c), [
      scene,
      one.camera,
    ] as const);
    const result = await page.evaluate(([s, c]) => window.__vectorStudioE23.render(s, c), [
      scene,
      one.camera,
    ] as const);
    expect(result.status).toBe('applied');
    const { width, height, rgbaBase64 } = result.frame;
    return { width, height, rgba: decodeFrame(rgbaBase64) };
  };
  const mask = await render(true);
  const frame = await render(false);
  const world = one.around === undefined ? one.world : multiply(one.around.transform, one.world);
  const opacity = 0.8 * (one.around?.opacity ?? 1);
  const scale = one.camera.zoom * dpr;
  const seen = one.paints.map(() => 0);
  let worst = 0;
  let at = '';
  for (let y = 0; y < frame.height; y += 1) {
    for (let x = 0; x < frame.width; x += 1) {
      const offset = (y * frame.width + x) * 4;
      if (mask.rgba[offset] !== 255) continue;
      const [lx, ly] = inverse(
        world as SceneAffine,
        (x + 0.5) / scale + one.camera.position.x,
        (y + 0.5) / scale + one.camera.position.y,
      );
      const band = Math.floor(ly / BAND);
      const expected = paintAt(one.paints[band]!, lx, ly);
      if (expected === null) continue;
      seen[band]! += 1;
      for (let lane = 0; lane < 3; lane += 1) {
        const off = Math.abs(frame.rgba[offset + lane]! - expected[lane]! * opacity * 255);
        if (off > worst) {
          worst = off;
          at = `(${x}, ${y}) lane ${lane}: ${frame.rgba[offset + lane]}`;
        }
      }
    }
  }
  console.log(
    `v85 ${one.name} dpr ${dpr}: ${seen.join('+')} pixels, worst ${worst.toFixed(2)} at ${at}`,
  );
  for (const count of seen) expect(count, one.name).toBeGreaterThan(200);
  expect(worst, `${one.name} at ${at}`).toBeLessThanOrEqual(TOLERANCE);
}

const HOME: RenderCamera = { position: { x: 0, y: 0 }, zoom: 1 };
const STRAIGHT = translate(20, 10) as SceneAffine;
const TURNED = multiply(translate(90, 5), rotate(20)) as SceneAffine;
const LINEAR: SceneAffine = [60, 25, -20, 70, 50, 20];
const RADIAL: SceneAffine = [50, 10, -8, 40, 110, 80];

for (const dpr of [1, 1.5]) {
  test(`V85-A4 linear and radial, every spread, straight and rotated, dpr ${dpr}`, async ({
    page,
  }) => {
    await open(page, dpr);
    for (const [place, world] of [
      ['straight', STRAIGHT],
      ['rotated', TURNED],
    ] as const) {
      for (const spread of ['pad', 'repeat', 'reflect'] as const) {
        await check(
          page,
          {
            name: `${place} ${spread}`,
            paints: [gradient('linear', spread, LINEAR), GREEN, gradient('radial', spread, RADIAL)],
            world,
            camera: HOME,
          },
          dpr,
        );
      }
    }
  });
}

test('V85-A4 zoomed, clipped and in an opacity layer', async ({ page }) => {
  await open(page, 1);
  const paints = [
    gradient('radial', 'reflect', RADIAL),
    gradient('linear', 'pad', LINEAR),
    gradient('linear', 'repeat', LINEAR),
  ];
  const zoomed: RenderCamera = { position: { x: 10, y: 12 }, zoom: 1.7 };
  const around = (opacity: number, clip: boolean) => ({
    transform: multiply(translate(30, 0), rotate(8)) as SceneAffine,
    opacity,
    clip,
  });
  const cases: Case[] = [
    { name: 'zoomed', paints, world: STRAIGHT, camera: zoomed },
    { name: 'clipped', paints, world: STRAIGHT, camera: HOME, around: around(1, true) },
    { name: 'layer', paints, world: STRAIGHT, camera: HOME, around: around(0.6, false) },
    { name: 'clip and layer', paints, world: TURNED, camera: HOME, around: around(0.6, true) },
  ];
  for (const one of cases) await check(page, one, 1);
});
