import {
  adjustColor,
  imageAdjustCoefficients,
  type SceneImageAdjust,
} from '@vector-studio/contracts';
import type { ExportNode, SceneAffine } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import type { OracleImage } from '../support/e41-effect-oracle.js';
import { IDENTITY, invert, multiply, transformPoint } from '../support/p4-clip-oracle.js';
import {
  ADJUST_KEYS,
  MIXED,
  SIDE,
  SQUARE,
  squareAt,
  squaresAsset,
  SQUARES,
} from '../support/v134-adjust.js';
import {
  addEffects,
  board,
  drawSvg,
  exportFile,
  ok,
  openStudio,
  pixels,
  removeEffects,
  save,
  type EffectInput,
  type Frame,
  type Hook,
} from './support.js';

// V-134 contract (docs/plans/viz-v134-image-adjustments-contract.md): the exported PNG of adjusted
// images against `adjustColor` of the fixture image's squares over an opaque backdrop (A06), and
// the exported SVG as the browser draws it against that PNG (A08). The JPEG and the PDFs are in
// v72-formats.spec.ts. The scenes are those of A04
// (tests/gpu/v134-image-adjust.spec.ts), and so is the rule for a probe: a pixel at least 2.5
// texels from a change of the image's colour. Runs in playwright.v30-export.config.ts; the files
// are written under V134_OUTPUT_DIR when it is set.

test.beforeEach(({ page }) => openStudio(page));

const DIRECTORY = process.env.V134_OUTPUT_DIR;
const PNG_LIMIT = 2;
const SVG_LIMIT = 6;
const MARGIN = 2.5;
const BACKDROP = { r: 0.2, g: 0.6, b: 0.4, a: 1 };
const TURN = 0.1;

type Place = Readonly<{ frame: Frame; path?: true; tile?: true; plain?: true }>;
/** Where each image lies in the turned frame. */
const PLACES: Readonly<Record<string, Place>> = {
  'path at 2': { frame: { x: 0, y: 0, width: 256, height: 256 }, path: true },
  'rectangle at 1': { frame: { x: 264, y: 0, width: 128, height: 128 } },
  'path at 1': { frame: { x: 264, y: 136, width: 128, height: 128 }, path: true },
  'rectangle tiled': { frame: { x: 400, y: 0, width: 140, height: 140 }, tile: true },
  'without values': { frame: { x: 400, y: 148, width: 128, height: 128 }, plain: true },
};

type Scene = Readonly<{ root: string; ids: Readonly<Record<string, string>> }>;

/** The places in a turned frame on an opaque board. */
async function build(page: Page): Promise<Scene> {
  const frame = { x: 0, y: 0, width: 620, height: 380 };
  const root = await board(page, frame, BACKDROP);
  const parent = await ok(page, {
    type: 'createFrame',
    frame: { x: 30, y: 45, width: 560, height: 290 },
    fill: null,
    stroke: null,
    rotation: TURN,
    parent: root,
  });
  const ids: Record<string, string> = {};
  for (const [name, { frame: at, path, tile }] of Object.entries(PLACES)) {
    const more = { fill: BACKDROP, stroke: null, parent };
    const [x, y, right, bottom] = [at.x, at.y, at.x + at.width, at.y + at.height];
    const id = await ok(
      page,
      path === true
        ? {
            type: 'createPath',
            verbs: ['move', 'line', 'line', 'line', 'close'],
            points: [x, y, right, y, right, bottom, x, bottom],
            ...more,
          }
        : { type: 'createRectangle', frame: at, ...more },
    );
    // Creating takes the frame in page units, this in the parent's: the parent alone turns it.
    await ok(page, { type: 'setFrames', frames: [{ id, frame: at, rotation: 0 }] });
    await ok(page, {
      type: 'setImageFill',
      ids: [id],
      asset: squaresAsset(),
      scaleMode: tile === true ? 'tile' : 'fill',
    });
    ids[name] = id;
  }
  return { root, ids };
}

type Values = Readonly<Record<string, SceneImageAdjust>>;
/** `adjust` in every place but the one without values. */
const everywhere = (adjust: SceneImageAdjust): Values =>
  Object.fromEntries(
    Object.entries(PLACES).map(([name, { plain }]) => [name, plain === true ? {} : adjust]),
  );

async function setValues(page: Page, { ids }: Scene, values: Values) {
  for (const [name, adjust] of Object.entries(values)) {
    await ok(page, { type: 'setImagePaint', ids: [ids[name]!], adjust: null });
    if (Object.keys(adjust).length > 0) {
      await ok(page, { type: 'setImagePaint', ids: [ids[name]!], adjust });
    }
  }
}

type Probe = readonly [x: number, y: number, square: (typeof SQUARES)[number]];

/**
 * The probes of each place in an export of `scale`, from the scene the editor exports, `blur` px
 * further than without it from a change of colour and from the layer's edge.
 */
async function probesOf(page: Page, { root, ids }: Scene, scale: number, blur = 0) {
  const scene = await page.evaluate((id) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { bounds, nodes, rootOrder } = editor.query({ type: 'exportScene', ids: [id] })!;
    return { bounds, rootOrder, nodes: [...nodes] };
  }, root);
  const nodes = new Map<string, ExportNode>(scene.nodes);
  const { bounds } = scene;
  const names = new Map(Object.entries(ids).map(([name, id]) => [id, name]));
  const found = new Map<string, Probe[]>();
  const visit = (key: string, parent: SceneAffine) => {
    const node = nodes.get(key)!;
    const world = multiply(parent, node.transform);
    if (node.kind === 'container') node.children.forEach((child) => visit(child, world));
    const name = names.get(key);
    if (name === undefined) return;
    if (node.kind !== 'path' || node.fill === null || !('image' in node.fill)) throw new Error(key);
    const { width, height } = PLACES[name]!.frame;
    const local = multiply(invert(world), [1 / scale, 0, 0, 1 / scale, bounds.x, bounds.y]);
    const toImage = multiply(invert(node.fill.transform), local);
    const probes: Probe[] = [];
    const margin = MARGIN + blur;
    const inset = 2 + blur;
    const far = (value: number) => value % SQUARE >= margin && value % SQUARE <= SQUARE - margin;
    for (let y = 0; y < bounds.height * scale; y += 1) {
      for (let x = 0; x < bounds.width * scale; x += 1) {
        const [lx, ly] = transformPoint(local, x + 0.5, y + 0.5);
        if (lx < inset || ly < inset || lx > width - inset || ly > height - inset) continue;
        const [u, v] = transformPoint(toImage, x + 0.5, y + 0.5).map((at) => (at * SIDE) % SIDE);
        if (far(u!) && far(v!)) probes.push([x, y, squareAt(Math.floor(u!), Math.floor(v!))]);
      }
    }
    found.set(name, probes);
  };
  scene.rootOrder.forEach((key) => visit(key, IDENTITY));
  expect([...found.keys()].sort()).toEqual(Object.keys(PLACES).sort());
  for (const [name, probes] of found) {
    expect(new Set(probes.map(([, , square]) => square)).size, name).toBe(SQUARES.length);
    expect(probes.length, name).toBeGreaterThan(1000);
  }
  return found;
}
type Probes = Awaited<ReturnType<typeof probesOf>>;

/** The largest difference at the probes from what `wanted` gives, in 1/255. */
function compare(
  drawn: OracleImage,
  probes: Probes,
  wanted: (name: string) => (probe: Probe) => ArrayLike<number>,
) {
  let worst = 0;
  let at = '';
  for (const [name, list] of probes) {
    const colorOf = wanted(name);
    for (const probe of list) {
      const [x, y, square] = probe;
      const color = colorOf(probe);
      for (let lane = 0; lane < 3; lane += 1) {
        const got = drawn.data[(y * drawn.width + x) * 4 + lane]!;
        const off = Math.abs(got - color[lane]!) * 255;
        if (off <= worst) continue;
        worst = off;
        at = `${name} (${x}, ${y}) square ${square.join()} lane ${lane}: ${got * 255} for ${color[lane]! * 255}`;
      }
    }
  }
  return { worst, at };
}

/** The colour that the rule gives each square, over the backdrop. */
const ruleOf = (values: Values) => (name: string) => {
  const coefficients = imageAdjustCoefficients(values[name]!);
  const back = [BACKDROP.r, BACKDROP.g, BACKDROP.b];
  const colors = new Map(
    SQUARES.map((square) => {
      const [r, g, b, a] = square.map((lane) => lane / 255) as [number, number, number, number];
      const color = adjustColor([r, g, b], coefficients);
      return [square, color.map((lane, index) => lane * a + back[index]! * (1 - a))] as const;
    }),
  );
  return ([, , square]: Probe) => colors.get(square)!;
};

async function checkPng(
  page: Page,
  scene: Scene,
  values: Values,
  probes: Probes,
  label: string,
  scale = 1,
) {
  await setValues(page, scene, values);
  const file = await exportFile(page, scene.root, 'png', scale);
  save(`${label}@${scale}x.png`, file, DIRECTORY);
  const image = await pixels(page, file);
  const { worst, at } = compare(image, probes, ruleOf(values));
  console.log(`V134-A06 ${label} ${scale}x: ${worst.toFixed(2)} at ${at}`);
  expect.soft(worst, `${label}: ${at}`).toBeLessThanOrEqual(PNG_LIMIT);
  return image;
}

async function checkSvg(
  page: Page,
  { root }: Scene,
  image: OracleImage,
  probes: Probes,
  label: string,
) {
  const svg = await exportFile(page, root, 'svg');
  save(`${label}.svg`, svg, DIRECTORY);
  const shot = await drawSvg(page, svg, image.width, image.height);
  save(`${label}.svg.png`, shot, DIRECTORY);
  const { worst, at } = compare(await pixels(page, shot), probes, () => ([x, y]) => {
    const from = (y * image.width + x) * 4;
    return image.data.subarray(from, from + 3);
  });
  console.log(`V134-A08 ${label}: ${worst.toFixed(2)} at ${at}`);
  expect.soft(worst, `${label}: ${at}`).toBeLessThanOrEqual(SVG_LIMIT);
}

for (const key of ADJUST_KEYS) {
  test(`V134-A06, A08 ${key} alone in a PNG and an SVG`, async ({ page }) => {
    const scene = await build(page);
    const probes = await probesOf(page, scene, 1);
    for (const value of [-1, -0.5, 0.5, 1]) {
      const label = `${key} ${value}`;
      const image = await checkPng(page, scene, everywhere({ [key]: value }), probes, label);
      if (Math.abs(value) === 1) await checkSvg(page, scene, image, probes, label);
    }
  });
}

test('V134-A06, A08 the mixed sets in a PNG and an SVG', async ({ page }) => {
  const scene = await build(page);
  const probes = await probesOf(page, scene, 1);
  const finer = await probesOf(page, scene, 2);
  for (const [label, adjust] of Object.entries(MIXED)) {
    const image = await checkPng(page, scene, everywhere(adjust), probes, label);
    await checkSvg(page, scene, image, probes, label);
    await checkPng(page, scene, everywhere(adjust), finer, label, 2);
  }
});

test('V134-A06, A08 one image with several sets of values and without', async ({ page }) => {
  const scene = await build(page);
  const probes = await probesOf(page, scene, 1);
  const values: Values = {
    'path at 2': MIXED.M1,
    'rectangle at 1': MIXED.M2,
    'path at 1': MIXED.M3,
    'rectangle tiled': MIXED.M1,
    'without values': {},
  };
  const image = await checkPng(page, scene, values, probes, 'several');
  await checkSvg(page, scene, image, probes, 'several');
});

test('V134-A06 an adjusted image under a drop shadow and under a layer blur', async ({ page }) => {
  const scene = await build(page);
  // The shadow falls outside the board: it makes the effect layer and changes no probe.
  const shadow: EffectInput = {
    kind: 'dropShadow',
    radius: 0,
    offsetX: 0,
    offsetY: 600,
    color: { r: 0, g: 0, b: 0, a: 1 },
  };
  // σ is 1 px, so a change of colour or an edge reaches 3 px far.
  const blur: EffectInput = { kind: 'layerBlur', radius: 2 };
  for (const [label, effect, reach] of [
    ['shadow', shadow, 0],
    ['blur', blur, 3],
  ] as const) {
    for (const id of Object.values(scene.ids)) await addEffects(page, id, [effect]);
    const probes = await probesOf(page, scene, 1, reach);
    await checkPng(page, scene, everywhere(MIXED.M3), probes, label);
    for (const id of Object.values(scene.ids)) await removeEffects(page, id, 1);
  }
});
