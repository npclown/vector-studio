import { expect, test } from '@playwright/test';
import {
  backgroundBlurOracle,
  effectOracle,
  oracleImage,
  oracleLevels,
  type OracleImage,
  type OracleShadow,
} from '../support/e41-effect-oracle.js';
import {
  addEffects,
  BLACK,
  board,
  BOARD,
  difference,
  GLASS,
  HALF_AMBER,
  matchesSvg,
  ok,
  opacity,
  openStudio,
  png,
  rectangle,
  RED,
  removeEffects,
  SHADE,
  TEAL,
  visible,
  WHITE,
  type EffectInput,
  type Frame,
  type Rgb,
} from './support.js';

// V-45 contract (docs/plans/viz-v45-export-effects-contract.md), V45-A03 to A07 in the browser:
// PNG exports with effects against the CPU oracle of tests/support/e41-effect-oracle.ts, applied
// to a content capture exported without them, and the exported SVG as the browser draws it
// against the PNG. Every fixture is a frame without a fill, so the image keeps its size. Runs in
// playwright.v30-export.config.ts. Each comparison is logged, and the PNGs and SVGs are written
// under V45_OUTPUT_DIR when it is set.

test.beforeEach(({ page }) => openStudio(page));

/** The oracle's `R` for `effects` on `content`, at the node's opacity. */
function expected(
  content: OracleImage,
  effects: readonly EffectInput[],
  scale: number,
  rotation = 0,
  alpha = 1,
): OracleImage {
  const [cos, sin] = [Math.cos(rotation) * scale, Math.sin(rotation) * scale];
  const cast = (kind: EffectInput['kind']): OracleShadow[] =>
    effects
      .filter((effect) => effect.kind === kind)
      .map(({ color, offsetX = 0, offsetY = 0, radius }) => ({
        color: color!,
        dx: cos * offsetX - sin * offsetY,
        dy: sin * offsetX + cos * offsetY,
        sigmaPx: (radius / 2) * scale,
      }));
  const blur = effects.find((effect) => effect.kind === 'layerBlur');
  const rect = { x: 0, y: 0, width: content.width, height: content.height };
  const out = effectOracle(content, rect, {
    shadows: cast('dropShadow'),
    innerShadows: cast('innerShadow'),
    blurSigmaPx: blur === undefined ? null : (blur.radius / 2) * scale,
    contentOpacity: 1,
  });
  for (let i = 0; i < out.data.length; i += 1) out.data[i]! *= alpha;
  return out;
}

const drop = (radius: number, offsetX: number, offsetY: number, color: Rgb = SHADE) =>
  ({ kind: 'dropShadow', radius, offsetX, offsetY, color }) as const;
const inner = (radius: number, offsetX: number, offsetY: number, color: Rgb = SHADE) =>
  ({ kind: 'innerShadow', radius, offsetX, offsetY, color }) as const;
const layerBlur = (radius: number) => ({ kind: 'layerBlur', radius }) as const;

const SHAPE: Frame = { x: 60, y: 50, width: 80, height: 50 };
const CASES: readonly Readonly<{
  name: string;
  fill: Rgb;
  effects: readonly EffectInput[];
  rotation?: number;
  opacity?: number;
}>[] = [
  { name: 'drop-shadow', fill: RED, effects: [drop(12, 6, 10)] },
  { name: 'inner-shadow-half-fill', fill: HALF_AMBER, effects: [inner(10, 4, 6)] },
  { name: 'inner-shadow-2-sigma', fill: TEAL, effects: [inner(10, 0, 10, BLACK)] },
  { name: 'layer-blur', fill: TEAL, effects: [layerBlur(12)] },
  {
    name: 'all-rotated',
    fill: TEAL,
    effects: [drop(10, 8, 4), inner(8, 3, 5, WHITE), layerBlur(4)],
    rotation: Math.PI / 6,
  },
  {
    name: 'offset-turned-45',
    fill: TEAL,
    effects: [drop(2, 40, 40)],
    rotation: Math.PI / 4,
  },
  { name: 'opacity', fill: RED, effects: [drop(12, 6, 10), inner(6, 2, 2)], opacity: 0.5 },
];

for (const { name, fill, effects, rotation = 0, opacity: alpha = 1 } of CASES) {
  test(`V45-A03/A05 ${name}: the PNG matches the oracle and the SVG matches the PNG`, async ({
    page,
  }) => {
    // A tall board for the turned offset, which lands 57 units under the node.
    const root = await board(page);
    const id = await rectangle(
      page,
      root,
      { ...SHAPE, y: rotation > 0.6 ? 25 : 50 },
      fill,
      rotation,
    );
    for (const scale of [1, 2]) {
      const content = await png(page, root, scale);
      await addEffects(page, id, effects);
      await opacity(page, id, alpha);
      const actual = await png(page, root, scale, name);
      const oracle = expected(content, effects, scale, rotation, alpha);
      const downsampled = effects.some(({ radius }) => oracleLevels((radius / 2) * scale) > 0);
      const result = difference(actual, oracle);
      console.log(`A03 ${name} ${scale}x: ${result.worst.toFixed(2)}/255 at ${result.at}`);
      expect(result.worst, result.at).toBeLessThanOrEqual(downsampled ? 6 : 4);
      // The effects change the image at all.
      expect(difference(actual, content).worst).toBeGreaterThan(20);
      if (scale === 1) await matchesSvg(page, root, name, actual, name === 'all-rotated');
      await removeEffects(page, id, effects.length);
      await opacity(page, id, 1);
    }
  });
}

const GLASS_CASES: readonly Readonly<{
  name: string;
  glass: Frame;
  opacity?: number;
  backdropAlpha?: number;
  clipped?: boolean;
}>[] = [
  { name: 'stripes', glass: { x: 60, y: 50, width: 80, height: 50 } },
  { name: 'half-backdrop', glass: { x: 60, y: 50, width: 80, height: 50 }, backdropAlpha: 0.5 },
  { name: 'glass-opacity', glass: { x: 60, y: 50, width: 80, height: 50 }, opacity: 0.5 },
  { name: 'under-a-clip', glass: { x: 60, y: 50, width: 80, height: 50 }, clipped: true },
  { name: 'image-edge', glass: { x: 0, y: 0, width: 80, height: 50 } },
];

for (const { name, glass, opacity: alpha = 1, backdropAlpha = 1, clipped } of GLASS_CASES) {
  test(`V45-A03 background blur, ${name}`, async ({ page }) => {
    const root = await board(page);
    const stripes: string[] = [];
    for (let x = 0; x < BOARD.width; x += 20) {
      for (const [dx, color] of [
        [0, BLACK],
        [10, WHITE],
      ] as const) {
        const frame = { x: x + dx, y: 0, width: 10, height: BOARD.height };
        stripes.push(await rectangle(page, root, frame, { ...color, a: backdropAlpha }));
      }
    }
    // A nested frame that cuts the glass at x = 100; without a fill it adds nothing itself.
    const cut = { x: 0, y: 0, width: 100, height: BOARD.height };
    const parent =
      clipped === true
        ? await ok(page, {
            type: 'createFrame',
            frame: cut,
            fill: null,
            stroke: null,
            parent: root,
          })
        : root;
    const id = await rectangle(page, parent, glass, GLASS);
    const radius = 12;
    for (const scale of [1, 2]) {
      await visible(page, id, false);
      const backdrop = await png(page, root, scale);
      await visible(page, id, true);
      for (const stripe of stripes) await visible(page, stripe, false);
      const content = await png(page, root, scale);
      for (const stripe of stripes) await visible(page, stripe, true);
      await addEffects(page, id, [{ kind: 'backgroundBlur', radius }]);
      await opacity(page, id, alpha);
      const actual = await png(page, root, scale, `glass-${name}`);

      const rect = { x: 0, y: 0, width: backdrop.width, height: backdrop.height };
      const sigma = (radius / 2) * scale;
      const blurred = backgroundBlurOracle(backdrop, rect, rect, sigma, content, 1);
      const oracle = oracleImage(rect);
      for (let at = 0; at < oracle.data.length; at += 4) {
        const k = Math.min(1, 127 * content.data[at + 3]!) * alpha;
        const over = 1 - content.data[at + 3]! * alpha;
        for (let c = at; c < at + 4; c += 1) {
          const under = blurred.data[c]! * alpha + backdrop.data[c]! * (1 - k);
          oracle.data[c] = content.data[c]! * alpha + under * over;
        }
      }
      const result = difference(actual, oracle);
      console.log(`A03 glass ${name} ${scale}x: ${result.worst.toFixed(2)}/255 at ${result.at}`);
      expect(result.worst, result.at).toBeLessThanOrEqual(oracleLevels(sigma) > 0 ? 6 : 4);
      await removeEffects(page, id, 1);
      await opacity(page, id, 1);
    }
  });
}

test('V45-A04 a caster outside the image casts into it, and a cut side makes no edge', async ({
  page,
}) => {
  const outside = { x: 210, y: 50, width: 60, height: 40 };
  const casters: readonly (readonly [string, Rgb | 'gradient', number])[] = [
    ['solid', RED, 1],
    ['gradient', 'gradient', 1],
    ['half', RED, 0.5],
  ];
  for (const [name, fill, alpha] of casters) {
    const root = await board(page);
    const id = await rectangle(page, root, outside, RED);
    if (fill === 'gradient') {
      await ok(page, {
        type: 'setStyle',
        ids: [id],
        style: {
          fill: {
            kind: 'linear',
            transform: [1, 0, 0, 1, 0, 0],
            stops: [
              { offset: 0, color: RED },
              { offset: 1, color: TEAL },
            ],
            spread: 'pad',
          },
        },
      });
    }
    // The shadow is a group's, so the child's paint and opacity are drawn inside its layer.
    const group = await ok(page, { type: 'groupNodes', ids: [id], kind: 'group' });
    await opacity(page, id, alpha);
    await addEffects(page, group, [drop(8, -50, 0, BLACK)]);
    const image = await png(page, root, 1, `outside-${name}`);
    // The shadow's middle is at x = 160 to 220: the point (185, 70) is deep inside it.
    const at = (70 * image.width + 185) * 4;
    expect(image.data[at + 3]! * 255, name).toBeGreaterThan(alpha * 255 - 4);
    expect(image.data[at + 3]! * 255, name).toBeLessThan(alpha * 255 + 2);
    await matchesSvg(page, root, `outside-${name}`, image);
    await ok(page, { type: 'deleteNodes', ids: [root] });
  }

  // Casters whose conservative box touches the image and whose ink does not (G4).
  const near = await board(page);
  const text = await ok(page, {
    type: 'createText',
    frame: { x: 210, y: 40, width: 100, height: 40 },
    runs: [{ text: 'HHH', family: 'Noto Sans KR', size: 32, color: RED }],
    parent: near,
  });
  const curve = await ok(page, {
    type: 'createPath',
    verbs: ['move', 'cubic', 'close'],
    points: [260, 90, 190, 90, 190, 150, 260, 150],
    fill: RED,
    parent: near,
  });
  for (const id of [text, curve]) await addEffects(page, id, [drop(4, -100, 0, BLACK)]);
  const cast = await png(page, near, 1, 'near');
  const ink = (y0: number, y1: number) => {
    let count = 0;
    for (let at = y0 * cast.width; at < y1 * cast.width; at += 1) {
      if (cast.data[at * 4 + 3]! > 0.3) count += 1;
    }
    return count;
  };
  expect(ink(40, 85)).toBeGreaterThan(50);
  expect(ink(90, 150)).toBeGreaterThan(500);
  await matchesSvg(page, near, 'near', cast);
  await ok(page, { type: 'deleteNodes', ids: [near] });

  const root = await board(page);
  const crossing = await rectangle(page, root, { x: 120, y: 40, width: 200, height: 80 }, WHITE);
  await addEffects(page, crossing, [inner(16, 0, 0, BLACK), layerBlur(10)]);
  const image = await png(page, root, 1, 'crossing');
  // Along the image's right edge the middle of the shape is still opaque white.
  for (const x of [170, 190, 199]) {
    const at = (80 * image.width + x) * 4;
    for (let c = 0; c < 4; c += 1) expect(image.data[at + c]! * 255).toBeGreaterThan(251);
  }
  await matchesSvg(page, root, 'crossing', image);
});

test('V45-A05 a mask group with its own shadow', async ({ page }) => {
  const root = await board(page);
  // A diamond in SHAPE's box: its lower corner is at (100, 100).
  const source = await ok(page, {
    type: 'createPath',
    verbs: ['move', 'line', 'line', 'line', 'close'],
    points: [100, 50, 140, 75, 100, 100, 60, 75],
    fill: RED,
    parent: root,
  });
  const content = await rectangle(page, root, { x: 40, y: 40, width: 120, height: 80 }, TEAL);
  const mask = await ok(page, { type: 'groupNodes', ids: [source, content], kind: 'maskGroup' });
  await addEffects(page, mask, [drop(8, 0, 20, BLACK)]);
  const image = await png(page, root, 1, 'mask-group');
  // Under the diamond's lower corner its own shadow, not the rectangle's.
  expect(image.data[(105 * image.width + 100) * 4 + 3]!).toBeGreaterThan(0.9);
  expect(image.data[(118 * image.width + 60) * 4 + 3]!).toBeLessThan(0.05);
  await matchesSvg(page, root, 'mask-group', image);
});

/** The integral of a Gaussian of standard deviation `sigma` at `x` over [`a`, `b`]. */
function gaussian(x: number, a: number, b: number, sigma: number): number {
  let sum = 0;
  const steps = 2000;
  for (let i = 0; i < steps; i += 1) {
    const t = (a + ((i + 0.5) * (b - a)) / steps - x) / sigma;
    sum += Math.exp((-t * t) / 2);
  }
  return (sum * (b - a)) / steps / (sigma * Math.sqrt(2 * Math.PI));
}

test('V45-A05b a wide blur is as wide as specified', async ({ page }) => {
  // σ 150 units is 600 px at 4x, above Chromium's own limit for `blur()`.
  const wide = await board(page, { x: 0, y: 0, width: 600, height: 400 });
  const id = await rectangle(page, wide, { x: 150, y: 100, width: 300, height: 200 }, RED);
  await addEffects(page, id, [layerBlur(300)]);
  const blurred = await png(page, wide, 4);
  let worst = 0;
  for (let x = 8; x < blurred.width; x += 101) {
    for (const y of [40, 500, 800, 1300]) {
      const want = gaussian(x, 600, 1800, 600) * gaussian(y, 400, 1200, 600);
      const got = blurred.data[(y * blurred.width + x) * 4 + 3]!;
      worst = Math.max(worst, Math.abs(got - want) * 255);
    }
  }
  console.log(`A05b layer blur: ${worst.toFixed(2)}/255`);
  expect(worst).toBeLessThanOrEqual(6);
  await ok(page, { type: 'deleteNodes', ids: [wide] });

  // An inner shadow of σ 150 px at 2x, offset by 2 σ, on a shape that fills the image.
  const tight = await board(page, { x: 0, y: 0, width: 400, height: 300 });
  const shape = await rectangle(page, tight, { x: 0, y: 0, width: 400, height: 300 }, WHITE);
  await addEffects(page, shape, [inner(150, 0, 150, BLACK)]);
  const shaded = await png(page, tight, 2);
  worst = 0;
  for (let x = 8; x < shaded.width; x += 79) {
    for (const y of [4, 60, 200, 330, 450, 595]) {
      const want = gaussian(x, 0, 800, 150) * gaussian(y, 300, 900, 150);
      worst = Math.max(worst, Math.abs(shaded.data[(y * shaded.width + x) * 4]! - want) * 255);
    }
  }
  console.log(`A05b inner shadow: ${worst.toFixed(2)}/255`);
  expect(worst).toBeLessThanOrEqual(6);
});

test('V45-A06 the panel reports a PNG that cannot be painted', async ({ page }) => {
  const root = await board(page);
  const id = await rectangle(page, root, { x: -9000, y: -9000, width: 19000, height: 19000 }, RED);
  await addEffects(page, id, [layerBlur(1000)]);
  await ok(page, {
    type: 'setFrames',
    frames: [{ id: root, frame: { ...BOARD, width: 3000, height: 3000 } }],
  });
  await ok(page, { type: 'setSelection', ids: [root] });
  await page.getByLabel('Export scale').selectOption('4');
  await page.getByTestId('export-button').click();
  const message = page.getByTestId('export-message');
  await expect(message).toHaveText('Image too large at 4x');

  await page.evaluate(() => {
    delete (CanvasRenderingContext2D.prototype as { filter?: string }).filter;
  });
  await page.getByLabel('Export scale').selectOption('1');
  await page.getByTestId('export-button').click();
  await expect(message).toHaveText(
    'Export failed: this browser cannot draw shadows and blurs in a PNG',
  );
});
