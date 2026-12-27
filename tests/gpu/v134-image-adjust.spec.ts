import { expect, test, type Page } from '@playwright/test';
import {
  adjustColor,
  imageAdjustCoefficients,
  type RenderNodeSnapshot,
  type RenderSceneSnapshot,
  type SceneAffine,
  type SceneEffect,
  type SceneImageAdjust,
  type SceneImagePaint,
} from '@vector-studio/contracts';
import type { E23GradientPaintApi } from '../../apps/playground/src/e23-gradient-paint.js';
import {
  decodeFrame,
  invert,
  multiply,
  rotate,
  transformPoint,
  translate,
} from '../support/p4-clip-oracle.js';
import {
  ADJUST_KEYS,
  MIXED,
  SIDE,
  SQUARE,
  SQUARES,
  squareAt,
  squaresImage,
} from '../support/v134-adjust.js';

declare global {
  interface Window {
    __vectorStudioE23: E23GradientPaintApi;
  }
}

// V-134 contract (docs/plans/viz-v134-image-adjustments-contract.md), V134-A04: the pixels of
// adjusted images on the E23 check page, against `adjustColor` of the fixture image's squares over
// an opaque backdrop. Every pixel at least 2.5 texels from a change of the image's colour is a
// probe, so a square's centre is one. Each scene is the one before with other values, so each also
// shows that a change of a value is drawn at the next frame.
//
//   pnpm test:v134-swiftshader                                            (headless container)
//   pnpm exec playwright test -c playwright.gpu.config.ts tests/gpu/v134-image-adjust.spec.ts

test.use({ trace: 'off' });
test.describe.configure({ timeout: 300_000 });

const TOLERANCE = 2;
/** V32-A06's, for the image without values. */
const PLAIN_TOLERANCE = 3;
const MARGIN = 2.5;
const CSS = { width: 560, height: 330 };
const BACKDROP = [0.2, 0.6, 0.4] as const;
const PARENT = multiply(translate(24, 2), rotate(6));

const SETS: readonly (readonly [string, SceneImageAdjust])[] = [
  ...ADJUST_KEYS.flatMap((key) =>
    [-1, -0.5, 0.5, 1].map((value) => [`${key} ${value}`, { [key]: value }] as const),
  ),
  ...Object.entries(MIXED),
];

/** What the images' parent adds, so that they are drawn in a layer (V-135's two sets). */
type Layer = Readonly<{ opacity: number; effects?: readonly SceneEffect[] }>;
const NO_LAYER: Layer = { opacity: 1 };
const LAYERS: Readonly<Record<string, Layer>> = {
  'a layer': { opacity: 0.5 },
  // The shadow falls below the canvas: it makes the effect layer and changes no probe.
  'an effect layer': {
    opacity: 0.5,
    effects: [
      {
        kind: 'dropShadow',
        color: { r: 0, g: 0, b: 0, a: 1 },
        offsetX: 0,
        offsetY: 400,
        sigma: 0,
      },
    ],
  },
};

type Place = Readonly<{
  name: string;
  kind: 'rectangle' | 'path';
  at: readonly [number, number];
  size: readonly [number, number];
  /** Screen pixels per image pixel at device pixel ratio 1. */
  scale: number;
  tile?: true;
  plain?: true;
}>;
const PLACES: readonly Place[] = [
  { name: 'path at 2', kind: 'path', at: [0, 0], size: [256, 256], scale: 2 },
  { name: 'rectangle at 1', kind: 'rectangle', at: [264, 0], size: [128, 128], scale: 1 },
  { name: 'path at 1', kind: 'path', at: [264, 136], size: [128, 128], scale: 1 },
  {
    name: 'rectangle tiled',
    kind: 'rectangle',
    at: [400, 0],
    size: [140, 140],
    scale: 1,
    tile: true,
  },
  {
    name: 'without values',
    kind: 'rectangle',
    at: [400, 148],
    size: [128, 128],
    scale: 1,
    plain: true,
  },
];

function leaf(place: Place, adjust: SceneImageAdjust): RenderNodeSnapshot {
  const [width, height] = place.size;
  const side = SIDE * place.scale;
  const wrap = place.tile === true ? 'repeat' : 'extend';
  const fill: SceneImagePaint = {
    kind: 'image',
    image: 'squares',
    transform: [side, 0, 0, side, 0, 0],
    wrapX: wrap,
    wrapY: wrap,
    ...(place.plain === true ? {} : { adjust }),
  };
  const shape =
    place.kind === 'rectangle'
      ? {
          kind: 'primitive',
          geometry: { kind: 'rectangle', width, height, cornerRadii: [0, 0, 0, 0] },
        }
      : {
          kind: 'path',
          geometry: {
            kind: 'path',
            verbs: ['move', 'line', 'line', 'line', 'close'],
            points: [0, 0, width, 0, width, height, 0, height],
            fillRule: 'nonzero',
          },
        };
  return {
    id: place.name,
    parentId: 'parent',
    transform: translate(...place.at),
    visible: true,
    opacity: 1,
    ...shape,
    style: { fill, stroke: null },
  } as unknown as RenderNodeSnapshot;
}

function scene(adjust: SceneImageAdjust, layer = NO_LAYER): RenderSceneSnapshot {
  const [r, g, b] = BACKDROP;
  const nodes = [
    {
      id: 'backdrop',
      parentId: null,
      transform: [1, 0, 0, 1, -10, -10],
      visible: true,
      opacity: 1,
      kind: 'primitive',
      geometry: { kind: 'rectangle', width: 600, height: 400, cornerRadii: [0, 0, 0, 0] },
      style: { fill: { r, g, b, a: 1 }, stroke: null },
    },
    {
      id: 'parent',
      parentId: null,
      transform: PARENT,
      visible: true,
      ...layer,
      kind: 'container',
      children: PLACES.map(({ name }) => name),
      clip: null,
    },
    ...PLACES.map((place) => leaf(place, adjust)),
  ] as unknown as RenderNodeSnapshot[];
  return {
    identity: { documentId: 'v134', pageId: 'page' },
    revision: 1,
    nodes,
    rootOrder: ['backdrop', 'parent'],
  };
}

async function open(page: Page, dpr: number): Promise<void> {
  await page.goto(`/e23-gradient-paint.html?paints=image&groups=isolated&effects=v1&dpr=${dpr}`);
  await page.waitForFunction(() => window.__vectorStudioE23 !== undefined, undefined, {
    timeout: 60_000,
  });
  const ready = await page.evaluate(() => window.__vectorStudioE23.ready);
  expect(ready, JSON.stringify(ready)).toMatchObject({ supported: true });
  await page.evaluate(
    async ([css, ratio, side, data, snapshot]) => {
      window.__vectorStudioE23.setImage('squares', side, side, data);
      // `resize` captures a frame, so the page needs a scene first.
      await window.__vectorStudioE23.render(snapshot, { position: { x: 0, y: 0 }, zoom: 1 });
      await window.__vectorStudioE23.resize(css.width, css.height, ratio);
    },
    [CSS, dpr, SIDE, Buffer.from(squaresImage()).toString('base64'), scene({})] as const,
  );
}

async function frameOf(page: Page, adjust: SceneImageAdjust, layer = NO_LAYER) {
  const result = await page.evaluate(
    (snapshot) => window.__vectorStudioE23.render(snapshot, { position: { x: 0, y: 0 }, zoom: 1 }),
    scene(adjust, layer),
  );
  expect(result.status).toBe('applied');
  const { width, height, rgbaBase64 } = result.frame;
  return { width, height, rgba: decodeFrame(rgbaBase64) };
}

type Worst = { probes: number; off: number; at: string };

/** The largest difference at the probes of each place, and which squares they covered. */
function compare(
  frame: Awaited<ReturnType<typeof frameOf>>,
  adjust: SceneImageAdjust,
  dpr: number,
  { opacity } = NO_LAYER,
) {
  const expected = (values: SceneImageAdjust) => {
    const coefficients = imageAdjustCoefficients(values);
    return new Map(
      SQUARES.map((square) => {
        const [r, g, b, a] = square.map((lane) => lane / 255) as [number, number, number, number];
        const color = adjustColor([r, g, b], coefficients);
        return [
          square,
          color.map(
            (lane, index) => 255 * (lane * a * opacity + BACKDROP[index]! * (1 - a * opacity)),
          ),
        ] as const;
      }),
    );
  };
  const adjusted = expected(adjust);
  const own = expected({});
  return PLACES.map((place) => {
    const colors = place.plain === true ? own : adjusted;
    const map: SceneAffine = multiply(invert(multiply(PARENT, translate(...place.at))), [
      1 / dpr,
      0,
      0,
      1 / dpr,
      0,
      0,
    ]);
    const worst: Worst = { probes: 0, off: 0, at: '' };
    const seen = new Set<unknown>();
    for (let y = 0; y < frame.height; y += 1) {
      for (let x = 0; x < frame.width; x += 1) {
        const [lx, ly] = transformPoint(map, x + 0.5, y + 0.5);
        const edge = 2 / dpr;
        if (lx < edge || ly < edge || lx > place.size[0] - edge || ly > place.size[1] - edge) {
          continue;
        }
        const [u, v] = [(lx / place.scale) % SIDE, (ly / place.scale) % SIDE];
        const far = (value: number) =>
          value % SQUARE >= MARGIN && value % SQUARE <= SQUARE - MARGIN;
        if (!far(u) || !far(v)) continue;
        const square = squareAt(Math.floor(u), Math.floor(v));
        seen.add(square);
        worst.probes += 1;
        colors.get(square)!.forEach((value, lane) => {
          const got = frame.rgba[(y * frame.width + x) * 4 + lane]!;
          const off = Math.abs(got - value);
          if (off <= worst.off) return;
          worst.off = off;
          worst.at = `(${x}, ${y}) square ${square.join(',')} lane ${lane}: ${got} for ${value.toFixed(2)}`;
        });
      }
    }
    return { place, seen: seen.size, ...worst };
  });
}

for (const dpr of [1, 2]) {
  test(`V134-A04 each value alone and the mixed sets, dpr ${dpr}`, async ({ page }) => {
    await open(page, dpr);
    // At ratio 2 the same shader draws more pixels of each square: the mixed sets are enough.
    const sets = dpr === 1 ? SETS : SETS.slice(-3);
    let last: Uint8Array | null = null;
    let worst: Worst = { probes: 0, off: 0, at: '' };
    for (const [name, adjust] of sets) {
      const frame = await frameOf(page, adjust);
      expect(last !== null && Buffer.compare(last, frame.rgba) === 0, `${name} drawn`).toBe(false);
      last = frame.rgba;
      for (const { place, seen, probes, off, at } of compare(frame, adjust, dpr)) {
        const label = `${name}, ${place.name}`;
        expect(seen, label).toBe(SQUARES.length);
        expect(probes, label).toBeGreaterThan(3000);
        expect(off, `${label} at ${at}`).toBeLessThanOrEqual(
          place.plain === true ? PLAIN_TOLERANCE : TOLERANCE,
        );
        worst = {
          probes: worst.probes + probes,
          ...(off > worst.off ? { off, at: `${label} ${at}` } : { off: worst.off, at: worst.at }),
        };
      }
    }
    console.log(
      `v134 dpr ${dpr}: ${sets.length} sets, ${worst.probes} probes, worst ${worst.off.toFixed(2)} at ${worst.at}`,
    );
  });
}

for (const [name, layer] of Object.entries(LAYERS)) {
  test(`V134-A04 the mixed sets in ${name}`, async ({ page }) => {
    await open(page, 1);
    for (const [set, adjust] of Object.entries(MIXED)) {
      const frame = await frameOf(page, adjust, layer);
      for (const { place, seen, probes, off, at } of compare(frame, adjust, 1, layer)) {
        const label = `${set}, ${place.name}`;
        expect(seen, label).toBe(SQUARES.length);
        expect(probes, label).toBeGreaterThan(3000);
        expect(off, `${label} at ${at}`).toBeLessThanOrEqual(
          place.plain === true ? PLAIN_TOLERANCE : TOLERANCE,
        );
      }
    }
  });
}

test('V134-A04 values removed again give the frame without them', async ({ page }) => {
  await open(page, 1);
  const plain = await frameOf(page, {});
  const changed = await frameOf(page, MIXED.M3);
  const again = await frameOf(page, {});
  expect(Buffer.compare(changed.rgba, plain.rgba)).not.toBe(0);
  expect(Buffer.compare(again.rgba, plain.rgba)).toBe(0);
});
