import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type {
  RenderNodeSnapshot,
  RenderSceneSnapshot,
  SceneClip,
  SceneEffect,
  ScenePaint,
} from '@vector-studio/contracts';
import type { E23GradientPaintApi } from '../../apps/playground/src/e23-gradient-paint.js';
import {
  decodeFrame,
  invert,
  multiply,
  rotate,
  scale,
  transformPoint,
  translate,
  type Affine,
} from '../support/p4-clip-oracle.js';

// V-87 contract (docs/plans/viz-v87-frame-corners-contract.md), V87-A03: the pixels of rounded rect
// clips on the E23 check page, which draws every kind of content:
//
//   pnpm test:v87-swiftshader                                              (headless container)
//   pnpm exec playwright test -c playwright.gpu.config.ts tests/gpu/v87-rounded-clip.spec.ts
//
// Every pixel of a scene over the page's black must be the unclipped scene's colour times the
// coverage of V87-K2, computed here from P1's segments and arcs, not from the shader's largest of
// distances: within 2/255 where the coverage is 0 or 1 all around, within 4/255 on the edge ramp.
// `fwidth` is taken coarse or fine, as WGSL allows, and the closer one counts (P4-A02). Each test
// writes its report under .tools/v87-rounded-clip (or V87_OUTPUT_DIR).

declare global {
  interface Window {
    __vectorStudioE23: E23GradientPaintApi;
  }
}

test.use({ trace: 'off' });

const runRoot = path.resolve(
  process.env.V87_OUTPUT_DIR ?? '.tools/v87-rounded-clip',
  `${new Date().toISOString().replaceAll(/[:.]/gu, '-')}-${process.pid}`,
);

type Radii = readonly [number, number, number, number];
/** A rounded rect clip from the origin of `world`. */
type Level = Readonly<{ world: Affine; width: number; height: number; radii: Radii }>;

const IDENTITY: Affine = [1, 0, 0, 1, 0, 0];
const WHITE = { r: 1, g: 1, b: 1, a: 1 };
const RED = { r: 1, g: 0.1, b: 0, a: 1 };
const BLUE = { r: 0, g: 0.3, b: 1, a: 1 };
const HOME = { position: { x: 0, y: 0 }, zoom: 1 };

/** The radii as drawn: scaled by one factor until neighbours fit (P1 radius normalization). */
function fitted({ width, height, radii: [tl, tr, br, bl] }: Level): Radii {
  const ratio = (size: number, sum: number) => (sum > 0 ? size / sum : 1);
  const factor = Math.min(
    1,
    ratio(width, tl + tr),
    ratio(width, bl + br),
    ratio(height, tl + bl),
    ratio(height, tr + br),
  );
  return [tl * factor, tr * factor, br * factor, bl * factor];
}

function segment(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const length = (bx - ax) ** 2 + (by - ay) ** 2;
  const t =
    length === 0
      ? 0
      : Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / length));
  return Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay));
}

/** The signed distance to the rounded rectangle: four segments and four quarter circles. */
function signedDistance(level: Level, x: number, y: number): number {
  const { width: w, height: h } = level;
  const [tl, tr, br, bl] = fitted(level);
  let distance = Math.min(
    segment(x, y, tl, 0, w - tr, 0),
    segment(x, y, w, tr, w, h - br),
    segment(x, y, w - br, h, bl, h),
    segment(x, y, 0, h - bl, 0, tl),
  );
  let inside = x >= 0 && y >= 0 && x <= w && y <= h;
  for (const [cx, cy, r, sx, sy] of [
    [tl, tl, tl, -1, -1],
    [w - tr, tr, tr, 1, -1],
    [w - br, h - br, br, 1, 1],
    [bl, h - bl, bl, -1, 1],
  ] as const) {
    if (r === 0) continue;
    const dx = (x - cx) * sx;
    const dy = (y - cy) * sy;
    if (dx < 0 || dy < 0) continue;
    const reach = Math.hypot(dx, dy);
    distance = Math.min(distance, Math.abs(reach - r));
    if (reach > r) inside = false;
  }
  return inside ? -distance : distance;
}

/** V87-K2 at the pixel (x, y) of the home view, as `rectCoverage` does for P4-K1. */
function coverage(level: Level, x: number, y: number, derivative: 'coarse' | 'fine'): number {
  const toLocal = invert(level.world);
  const at = (px: number, py: number) =>
    signedDistance(level, ...transformPoint(toLocal, px + 0.5, py + 0.5));
  const x0 = x - (x % 2);
  const y0 = y - (y % 2);
  const width =
    derivative === 'coarse'
      ? Math.abs(at(x0 + 1, y0) - at(x0, y0)) + Math.abs(at(x0, y0 + 1) - at(x0, y0))
      : Math.abs(at(x0 + 1, y) - at(x0, y)) + Math.abs(at(x, y0 + 1) - at(x, y0));
  return Math.min(1, Math.max(0, 0.5 - at(x, y) / Math.max(width, 1e-6)));
}

function primitive(
  id: string,
  parentId: string | null,
  transform: Affine,
  [width, height]: readonly [number, number],
  fill: ScenePaint,
  kind: 'rectangle' | 'ellipse' = 'rectangle',
  extra: Partial<Pick<RenderNodeSnapshot, 'effects' | 'opacity' | 'blendMode'>> = {},
): RenderNodeSnapshot {
  return {
    id,
    parentId,
    transform,
    visible: true,
    opacity: 1,
    kind: 'primitive',
    geometry:
      kind === 'rectangle'
        ? { kind, width, height, cornerRadii: [0, 0, 0, 0] }
        : { kind, width, height },
    style: { fill, stroke: null },
    ...extra,
  };
}

/** A star of the fill, or of a white stroke when `fill` is null. */
function star(id: string, parentId: string, fill: ScenePaint | null): RenderNodeSnapshot {
  const points = Array.from({ length: 10 }, (_, index) => {
    const angle = -Math.PI / 2 + (index * Math.PI) / 5;
    const radius = index % 2 === 0 ? 150 : 80;
    return [200 + radius * Math.cos(angle), 130 + radius * Math.sin(angle)];
  }).flat();
  return {
    id,
    parentId,
    transform: IDENTITY,
    visible: true,
    opacity: 1,
    kind: 'path',
    geometry: {
      kind: 'path',
      verbs: ['move', ...Array.from({ length: 9 }, () => 'line' as const), 'close'],
      points,
      fillRule: 'nonzero',
    },
    style: {
      fill,
      stroke:
        fill === null
          ? { color: WHITE, width: 30, cap: 'round', join: 'round', miterLimit: 4 }
          : null,
    },
  };
}

function text(id: string, parentId: string): RenderNodeSnapshot {
  return {
    id,
    parentId,
    transform: IDENTITY,
    visible: true,
    opacity: 1,
    kind: 'text',
    generation: 1,
    lang: 'en',
    runs: [0, 1, 2, 3].map((line) => ({
      fontList: 'Arial, sans-serif',
      size: 44,
      color: WHITE,
      clusters: [...'HMWBHMW'].map((character, index) => ({
        text: character,
        x: 60 + index * 46,
        y: 80 + line * 44,
        advance: 46,
      })),
    })),
  };
}

function container(
  id: string,
  parentId: string | null,
  children: readonly string[],
  clip: SceneClip,
  transform: Affine = IDENTITY,
  extra: Partial<Pick<RenderNodeSnapshot, 'effects' | 'opacity'>> = {},
): RenderNodeSnapshot {
  return {
    id,
    parentId,
    transform,
    visible: true,
    opacity: 1,
    kind: 'container',
    clip,
    children,
    ...extra,
  };
}

const clipOf = ({ width, height, radii }: Level): SceneClip => ({
  kind: 'rect',
  x: 0,
  y: 0,
  width,
  height,
  cornerRadii: radii,
});

const FULL = [600, 400] as const;
/** Content over the whole view, in the space of `world`. */
const cover = (id: string, parentId: string | null, world: Affine, fill: ScenePaint = WHITE) =>
  primitive(id, parentId, multiply(invert(world), translate(-20, -20)), FULL, fill);

/** A placed clip, its size centred on (200, 130). */
const placed = (world: Affine, width: number, height: number, radii: Radii): Level => ({
  world: multiply(
    translate(200, 130),
    multiply(world, translate(-width / 2 + 0.3, -height / 2 + 0.6)),
  ),
  width,
  height,
  radii,
});

const SHAPES: Readonly<Record<string, Level>> = {
  equal: placed(IDENTITY, 240, 160, [40, 40, 40, 40]),
  unequal: placed(IDENTITY, 240, 160, [10, 70, 25, 45]),
  'one corner': placed(IDENTITY, 240, 160, [0, 0, 90, 0]),
  'one corner over half the box': placed(IDENTITY, 200, 200, [180, 0, 60, 0]),
  'full round': placed(IDENTITY, 240, 100, [50, 50, 50, 50]),
  circle: placed(IDENTITY, 180, 180, [90, 90, 90, 90]),
  oversized: placed(IDENTITY, 240, 160, [300, 100, 900, 5]),
  'under a pixel': placed(IDENTITY, 240, 160, [0.4, 0.4, 0.4, 0.4]),
  rotated: placed(rotate(25), 220, 130, [40, 10, 60, 0]),
  'scaled 2 by 0.5': placed([2, 0, 0, 0.5, 0, 0], 110, 260, [30, 30, 30, 30]),
  'scaled 0.1': placed(scale(0.1), 2200, 1400, [400, 0, 400, 200]),
  sheared: placed([1, 0, 0.25, 1, 0, 0], 220, 140, [40, 40, 20, 60]),
  mirrored: placed([-1, 0, 0, 1, 0, 0], 220, 140, [70, 0, 30, 10]),
};

async function open(page: Page, samples: 1 | 4) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.goto(
    `/e23-gradient-paint.html?samples=${samples}&dpr=1&groups=isolated&effects=v1&blend=v0&text=atlas&paints=image`,
  );
  const ready = await page.evaluate(() => window.__vectorStudioE23.ready);
  expect(ready.supported, JSON.stringify(ready)).toBe(true);
  return errors;
}

type Frame = Readonly<{ rgba: Uint8Array; width: number; height: number }>;

async function render(page: Page, nodes: readonly RenderNodeSnapshot[]): Promise<Frame> {
  const scene: RenderSceneSnapshot = {
    identity: { documentId: 'v87', pageId: 'page' },
    revision: 1,
    rootOrder: nodes.filter((node) => node.parentId === null).map((node) => node.id),
    nodes,
  };
  const result = await page.evaluate(
    ([snapshot, view]) => window.__vectorStudioE23.render(snapshot, view),
    [scene, HOME] as const,
  );
  expect(result.status).toBe('applied');
  const { rgbaBase64, width, height } = result.frame;
  return { rgba: decodeFrame(rgbaBase64), width, height };
}

/** Compares `clipped` with `plain` times the coverage of `levels`; the summary has the largest difference. */
function compare(name: string, clipped: Frame, plain: Frame, levels: readonly Level[]) {
  const worst = { interior: 0, edge: 0 };
  let edges = 0;
  let shown = 0;
  let failure: string | null = null;
  for (let y = 0; y < clipped.height; y += 1) {
    for (let x = 0; x < clipped.width; x += 1) {
      const product = (derivative: 'coarse' | 'fine') =>
        levels.reduce((value, level) => value * coverage(level, x, y, derivative), 1);
      const coarse = product('coarse');
      const fine = product('fine');
      const at = (y * clipped.width + x) * 4;
      const off = (k: number) =>
        Math.max(
          ...[0, 1, 2].map((lane) =>
            Math.abs(clipped.rgba[at + lane]! - plain.rgba[at + lane]! * k),
          ),
        );
      const flat = coarse === fine && (coarse === 0 || coarse === 1);
      const value = Math.min(off(coarse), off(fine));
      if (Math.max(...plain.rgba.subarray(at, at + 3)) > 100) {
        if (!flat) edges += 1;
        else if (coarse === 1) shown += 1;
      }
      const key = flat ? 'interior' : 'edge';
      worst[key] = Math.max(worst[key], value);
      if (value > (flat ? 2 : 4)) failure ??= `${name}: ${key} (${x}, ${y}) off by ${value}`;
    }
  }
  // The comparison has to see content on the edge ramp and inside.
  if (edges < 40 || shown < 1000) failure ??= `${name}: ${edges} edge and ${shown} inner pixels`;
  return { name, ...worst, edges, shown, failure };
}

const shadow: SceneEffect = {
  kind: 'dropShadow',
  color: { r: 0, g: 1, b: 0.5, a: 0.8 },
  offsetX: 14,
  offsetY: 10,
  sigma: 6,
};
const into = (world: Affine) => invert(world);
/**
 * Each kind of content under a clip container in world space `world`. One draw covers each pixel:
 * of overlapping draws each takes the coverage (P4-K3), so their sum is no plain product.
 */
const CONTENTS: Readonly<
  Record<string, (parent: string, world: Affine) => readonly RenderNodeSnapshot[]>
> = {
  gradient: (parent, world) => [
    cover('x', parent, world, {
      kind: 'linear',
      transform: [600, 100, -100, 400, 0, 0],
      stops: [
        { offset: 0, color: RED },
        { offset: 1, color: WHITE },
      ],
      spread: 'pad',
    }),
  ],
  image: (parent, world) => [
    cover('x', parent, world, {
      kind: 'image',
      image: 'photo',
      transform: [600, 0, 0, 400, 0, 0],
      wrapX: 'extend',
      wrapY: 'extend',
    }),
  ],
  'a path with a gradient': (parent, world) => [
    container('g', parent, ['x'], null, into(world)),
    star('x', 'g', {
      kind: 'radial',
      transform: [160, 0, 0, 160, 200, 130],
      stops: [
        { offset: 0, color: WHITE },
        { offset: 1, color: BLUE },
      ],
      spread: 'pad',
    }),
  ],
  'a stroked path': (parent, world) => [
    container('g', parent, ['x'], null, into(world)),
    star('x', 'g', null),
  ],
  text: (parent, world) => [container('g', parent, ['x'], null, into(world)), text('x', 'g')],
  'a layer at half opacity': (parent, world) => [
    container('g', parent, ['x', 'y'], null, into(world), { opacity: 0.6 }),
    primitive('x', 'g', IDENTITY, [200, 400], WHITE),
    primitive('y', 'g', translate(200, 0), [400, 400], RED),
  ],
  'a shadowed ellipse': (parent, world) => [
    container('g', parent, ['x'], null, into(world)),
    primitive('x', 'g', translate(70, 40), [260, 170], RED, 'ellipse', { effects: [shadow] }),
  ],
  'a screen blend': (parent, world) => [
    container('g', parent, ['x'], null, into(world)),
    primitive('x', 'g', IDENTITY, FULL, RED, 'rectangle', { blendMode: 'screen' }),
  ],
};

for (const samples of [1, 4] as const) {
  test(`V87-A03 rounded clips against the oracle, ${samples}x`, async ({ page }, info) => {
    test.setTimeout(900_000);
    const errors = await open(page, samples);
    const pixels = new Uint8Array(4 * 4 * 4).fill(255);
    for (let i = 0; i < 16; i += 1) pixels[i * 4 + 1] = i % 3 === 0 ? 40 : 220;
    await page.evaluate(
      (data) => window.__vectorStudioE23.setImage('photo', 4, 4, data),
      Buffer.from(pixels).toString('base64'),
    );
    const results: ReturnType<typeof compare>[] = [];
    const white = await render(page, [cover('w', null, IDENTITY)]);

    for (const [name, level] of Object.entries(SHAPES)) {
      const frame = await render(page, [
        container('c', null, ['w'], clipOf(level), level.world),
        cover('w', 'c', level.world),
      ]);
      results.push(compare(name, frame, white, [level]));
    }

    const clip = SHAPES.unequal!;
    const turned = SHAPES.rotated!;
    const nested = await render(page, [
      container('c', null, ['d'], clipOf(clip), clip.world),
      container('d', 'c', ['w'], clipOf(turned), multiply(invert(clip.world), turned.world)),
      cover('w', 'd', turned.world),
    ]);
    results.push(compare('nested', nested, white, [clip, turned]));

    // A mask's own draw stands for its coverage; a rounded clip is over it, then under it.
    const source = (parent: string | null, world: Affine) =>
      primitive(
        's',
        parent,
        multiply(into(world), translate(90, 20)),
        [220, 190],
        WHITE,
        'ellipse',
      );
    const mask: SceneClip = { kind: 'mask' };
    const masked = await render(page, [
      container('m', null, ['s', 'w'], mask),
      source('m', IDENTITY),
      cover('w', 'm', IDENTITY),
    ]);
    const maskInside = await render(page, [
      container('c', null, ['m'], clipOf(clip), clip.world),
      container('m', 'c', ['s', 'w'], mask),
      source('m', clip.world),
      cover('w', 'm', clip.world),
    ]);
    results.push(compare('a mask in a rounded clip', maskInside, masked, [clip]));
    const maskOutside = await render(page, [
      container('m', null, ['s', 'c'], mask),
      source('m', IDENTITY),
      container('c', 'm', ['w'], clipOf(clip), clip.world),
      cover('w', 'c', clip.world),
    ]);
    results.push(compare('a rounded clip in a mask', maskOutside, masked, [clip]));

    for (const [name, build] of Object.entries(CONTENTS)) {
      const draw = (sceneClip: SceneClip) => {
        const nodes = build('c', clip.world);
        const children = nodes.filter((node) => node.parentId === 'c').map((node) => node.id);
        return render(page, [container('c', null, children, sceneClip, clip.world), ...nodes]);
      };
      const plain = await draw(null);
      results.push(compare(name, await draw(clipOf(clip)), plain, [clip]));
    }
    const layer = (sceneClip: SceneClip) =>
      render(page, [
        container('l', null, ['c'], null, IDENTITY, { opacity: 0.5, effects: [] }),
        container('c', 'l', ['w', 'e'], sceneClip, clip.world),
        cover('w', 'c', clip.world),
        primitive('e', 'c', translate(20, 20), [90, 90], RED, 'ellipse'),
      ]);
    results.push(compare('inside a layer', await layer(clipOf(clip)), await layer(null), [clip]));

    const directory = path.join(runRoot, info.project.name);
    mkdirSync(directory, { recursive: true });
    writeFileSync(
      path.join(directory, `rounded-clip-${samples}x.json`),
      `${JSON.stringify(results, null, 2)}\n`,
    );
    const worst = (key: 'interior' | 'edge') =>
      Math.max(...results.map((result) => result[key])).toFixed(2);
    console.log(
      `V87-A03 ${samples}x: ${results.length} scenes, interior ${worst('interior')}/255, edge ${worst('edge')}/255`,
    );
    expect(errors).toEqual([]);
    expect(results.flatMap((result) => result.failure ?? [])).toEqual([]);
  });
}
