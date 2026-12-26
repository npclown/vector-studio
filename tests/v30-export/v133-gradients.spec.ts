import type {
  Command,
  ExportNode,
  Gradient,
  GradientKind,
  SceneAffine,
  SceneGradient,
  ScenePaint,
} from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import { paintColorAt } from '../../packages/editor-core/src/eyedropper.js';
import type { OracleImage } from '../support/e41-effect-oracle.js';
import { IDENTITY, invert, multiply, transformPoint } from '../support/p4-clip-oracle.js';
import {
  BLACK,
  exportFile,
  ok,
  openStudio,
  pixels,
  save,
  WHITE,
  type Hook,
  type Rgb,
} from './support.js';

// V-133 contract (docs/plans/viz-v133-angular-diamond-gradients-contract.md): the exported PNG of
// angular and diamond gradients against the eyedropper's `paintColorAt` (A06), and the exported SVG
// as the browser draws it against the PNG (A08). Each scene is exported with opaque white paint
// too: the pixels with every pixel within 2 px fully covered there are the inside of the paint's
// area. The probes are those but the ones within 2 px of a seam, a hard stop's line or an edge
// between two cycles, and within 4 px of an angular centre. Runs in
// playwright.v30-export.config.ts; the files are written under V133_OUTPUT_DIR when it is set.

test.beforeEach(({ page }) => openStudio(page));

const DIRECTORY = process.env.V133_OUTPUT_DIR;
const PNG_LIMIT = 2;
const SVG_LIMIT = 4;
/** A whole number of 1/255 in floating point. */
const ROUNDING = 1e-6;
const EDGE = 2;
const CENTRE = 4;
/** A browser draws the SVG's pattern resampled, which shows up to 8 px from an angular centre. */
const SVG_CENTRE = 8;
const SVG_CENTRE_LIMIT = 8;
const KINDS = ['angular', 'diamond'] as const satisfies readonly GradientKind[];
type Kind = (typeof KINDS)[number];

const STOPS: Gradient['stops'] = [
  { offset: 0.1, color: { r: 1, g: 0.1, b: 0, a: 1 } },
  { offset: 0.4, color: { r: 0.2, g: 0.9, b: 0.4, a: 1 } },
  { offset: 0.4, color: { r: 1, g: 0.9, b: 0, a: 1 } },
  { offset: 0.9, color: { r: 0, g: 0.2, b: 1, a: 1 } },
];
const CENTRED: SceneAffine = [0.5, 0, 0, 0.5, 0.5, 0.5];
/** Turned and sheared. */
const SHEARED: SceneAffine = [0.5, 0.27, -0.15, 0.6, 0.45, 0.55];
/** So long that the colours still change where a stroke of the edge lies. */
const WIDE: SceneAffine = [0.8, 0.2, -0.15, 0.9, 0.5, 0.5];

type Paint = Rgb | Gradient;
/** Builds a scene with its paint and returns the node to export. */
type Build = (page: Page, paint: Paint) => Promise<string>;

const FULL = { x: 0, y: 0, width: 400, height: 300 };
/** A shape that its 40 px stroke leaves inside 400 × 300. */
const INNER = { x: 20, y: 20, width: 360, height: 260 };
const stroke = (color: Paint, width: number, extra: object = {}) => ({
  color,
  width,
  cap: 'butt',
  join: 'miter',
  miterLimit: 4,
  dash: null,
  ...extra,
});
const rect = (page: Page, frame: object, fill: Paint | null, line: object | null, more = {}) =>
  ok(page, { type: 'createRectangle', frame, fill, stroke: line, ...more } as Command);

const fillOf: Build = (page, paint) => rect(page, FULL, paint, null);
const strokeOf =
  (width: number, extra: object = {}, frame = INNER): Build =>
  (page, paint) =>
    rect(page, frame, null, stroke(paint, width, extra));
const words: Build = async (page, paint) => {
  const run = { text: 'HEMI', family: 'Noto Sans KR', size: 150, color: paint };
  return ok(page, {
    type: 'createText',
    frame: FULL,
    runs: [{ ...run, weight: 700, underline: true }],
  });
};
const path: Build = (page, paint) =>
  ok(page, {
    type: 'createPath',
    verbs: ['move', 'cubic', 'line', 'line', 'close'],
    points: [0, 50, 120, 0, 280, 0, 400, 50, 380, 300, 20, 300],
    fill: paint,
  });
const turned: Build = async (page, paint) => {
  const parent = await ok(page, {
    type: 'createFrame',
    frame: FULL,
    fill: null,
    stroke: null,
    rotation: 0.4,
  });
  const more = { parent, rotation: 0.7 };
  await rect(page, { x: 60, y: 60, width: 260, height: 170 }, paint, null, more);
  return parent;
};

type Case = Readonly<{
  build: Build;
  transform?: SceneAffine;
  spread?: Gradient['spread'];
  stops?: Gradient['stops'];
  /** Leaves the comparison with the oracle out: A06 is for stops of one alpha. */
  mixedAlpha?: boolean;
  scale?: number;
  /** Several cycles are steeper than A08's scenes; the browser draws a pattern's tile resampled. */
  svgLimit?: number;
}>;

const CASES: Readonly<Record<string, Case>> = {
  fill: { build: fillOf },
  'sheared-fill': { build: fillOf, transform: SHEARED },
  'fill-2x': { build: fillOf, transform: SHEARED, scale: 2 },
  path: { build: path, transform: SHEARED },
  'centred-stroke': { build: strokeOf(40), transform: WIDE },
  'inside-stroke': { build: strokeOf(40, { align: 'inside' }), transform: WIDE },
  'outside-stroke': { build: strokeOf(20, { align: 'outside' }), transform: WIDE },
  'dashed-stroke': {
    build: strokeOf(40, { dash: { pattern: [60, 30], phase: 10 } }),
    transform: WIDE,
  },
  // Beyond A08's list: a tile much larger than what is painted is drawn at a lower resolution.
  'large-inside-stroke': {
    build: strokeOf(250, { align: 'inside' }, { x: 0, y: 0, width: 1000, height: 700 }),
    transform: SHEARED,
  },
  'miter-limit': { build: strokeOf(40, { miterLimit: 1000 }), transform: WIDE },
  text: { build: words },
  'fill-and-stroke': {
    build: (page, paint) => rect(page, INNER, paint, stroke(paint, 40)),
    transform: SHEARED,
  },
  'rotated-parent': { build: turned, transform: SHEARED },
  'long-axis': { build: fillOf, transform: [9.5, 3, -2.5, 8, 0.4, 0.5] },
  'half-alpha': {
    build: fillOf,
    transform: SHEARED,
    mixedAlpha: true,
    stops: STOPS.map((stop, at) =>
      at === 1 ? { ...stop, color: { ...stop.color, a: 0.5 } } : stop,
    ),
  },
  'one-alpha': {
    build: fillOf,
    stops: STOPS.map((stop) => ({ ...stop, color: { ...stop.color, a: 0.5 } })),
  },
  'one-stop': { build: fillOf, stops: [STOPS[1]!] },
  // The corners of the box are more than three cycles away from the centre.
  reflect: {
    build: fillOf,
    transform: [0.25, 0.08, -0.08, 0.3, 0.5, 0.5],
    spread: 'reflect',
    svgLimit: 8,
  },
  repeat: {
    build: fillOf,
    transform: [0.25, 0.08, -0.08, 0.3, 0.5, 0.5],
    spread: 'repeat',
    svgLimit: 8,
  },
};

/** The paints of the scene, with the map from page units to their gradient space. */
async function placed(page: Page, id: string) {
  const scene = await page.evaluate((root) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { bounds, nodes, rootOrder } = editor.query({ type: 'exportScene', ids: [root] })!;
    return { bounds, rootOrder, nodes: [...nodes] };
  }, id);
  const nodes = new Map<string, ExportNode>(scene.nodes);
  const found: { paint: SceneGradient; toNode: SceneAffine }[] = [];
  const add = (paint: ScenePaint | null | undefined, toNode: SceneAffine) => {
    if (paint != null && 'stops' in paint) found.push({ paint, toNode });
  };
  const visit = (key: string, parent: SceneAffine) => {
    const node = nodes.get(key)!;
    const world = multiply(parent, node.transform);
    const toNode = invert(world);
    if (node.kind === 'container') node.children.forEach((child) => visit(child, world));
    else if (node.kind === 'text') add(node.runs[0]!.color, toNode);
    else {
      add(node.stroke?.color, toNode);
      add(node.fill, toNode);
    }
  };
  scene.rootOrder.forEach((key) => visit(key, IDENTITY));
  // A layer's fill and stroke hold one gradient, so any of them tells the colour of a pixel.
  expect(found.length).toBeGreaterThan(0);
  expect(new Set(found.map((one) => JSON.stringify(one))).size).toBe(1);
  return { ...found[0]!, bounds: scene.bounds };
}

const NEAR = [-2, -1, 0, 1, 2].flatMap((y) =>
  [-2, -1, 0, 1, 2].filter((x) => Math.hypot(x, y) <= EDGE).map((x) => [x, y] as const),
);
const DISK = [
  [0, 0] as const,
  ...Array.from({ length: 16 }, (_, index) => {
    const angle = (index * Math.PI) / 8;
    return [EDGE * Math.cos(angle), EDGE * Math.sin(angle)] as const;
  }),
];

/** Whether a jump of the paint lies within `EDGE` px of the pixel centre `(x, y)`. */
function nearJump({ kind, stops, spread }: SceneGradient, map: SceneAffine, x: number, y: number) {
  const points = DISK.map(([dx, dy]) => transformPoint(map, x + dx, y + dy));
  const angular = kind === 'angular';
  if (angular) {
    const right = points.filter(([gx]) => gx > 0);
    if (right.some(([, gy]) => gy >= 0) && right.some(([, gy]) => gy <= 0)) return true;
  }
  const t = points.map(([gx, gy]) =>
    angular ? (Math.atan2(gy, gx) / (2 * Math.PI) + 1) % 1 : Math.abs(gx) + Math.abs(gy),
  );
  const [low, high] = [Math.min(...t), Math.max(...t)];
  const jumps = stops.filter(({ offset }, at) => offset === stops[at + 1]?.offset);
  const cycles = !angular && spread !== 'pad';
  if (cycles && spread === 'repeat' && Math.floor(low) !== Math.floor(high)) return true;
  for (let cycle = cycles ? Math.floor(low) : 0; cycle <= (cycles ? high : 0); cycle += 1) {
    for (const { offset } of jumps) {
      const at = cycle + (cycles && spread === 'reflect' && cycle % 2 === 1 ? 1 - offset : offset);
      if (low <= at && high >= at) return true;
    }
  }
  return false;
}

/** The SVG as an `<img>` on a page draws it. */
async function drawSvg(page: Page, svg: Buffer, width: number, height: number): Promise<Buffer> {
  const viewer = await page.context().newPage();
  await viewer.setContent(
    '<style>html, body { margin: 0; background: transparent } img { display: block }</style>',
  );
  await viewer.evaluate(
    async (src) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      document.body.replaceChildren(image);
    },
    `data:image/svg+xml;base64,${svg.toString('base64')}`,
  );
  await viewer.waitForTimeout(300);
  const clip = { x: 0, y: 0, width, height };
  const shot = await viewer.screenshot({ omitBackground: true, clip });
  await viewer.close();
  return shot;
}

/** The pixels of `mask` with every pixel within `EDGE` px fully covered. */
function insideOf({ width, height, data }: OracleImage) {
  const solid = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < width && y < height && data[(y * width + x) * 4 + 3] === 1;
  const inside: [number, number][] = [];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (NEAR.every(([dx, dy]) => solid(x + dx, y + dy))) inside.push([x, y]);
    }
  }
  return inside;
}

class Worst {
  value = 0;
  at = '';
  note(value: number, at: () => string) {
    if (value <= this.value) return;
    this.value = value;
    this.at = at();
  }
}

/** The largest difference of a channel between neighbouring inside pixels, in 1/255. */
function steps({ width, data }: OracleImage, inside: readonly [number, number][]): Worst {
  const held = new Set(inside.map(([x, y]) => y * width + x));
  const worst = new Worst();
  for (const [x, y] of inside) {
    for (const next of [y * width + x + 1, (y + 1) * width + x]) {
      if (!held.has(next)) continue;
      for (let c = 0; c < 4; c += 1) {
        const step = Math.abs(data[next * 4 + c]! - data[(y * width + x) * 4 + c]!) * 255;
        worst.note(step, () => `(${x}, ${y})`);
      }
    }
  }
  return worst;
}

async function exported(page: Page, kind: Kind, name: string, one: Case) {
  const { build, transform = CENTRED, stops = STOPS, spread = 'pad', scale = 1 } = one;
  const paint: Gradient = { kind, transform: [...transform], stops, spread };
  const mask = await pixels(page, await exportFile(page, await build(page, WHITE), 'png', scale));
  const id = await build(page, paint);
  const file = await exportFile(page, id, 'png', scale);
  save(`${kind}-${name}.png`, file, DIRECTORY);
  return { id, mask, image: await pixels(page, file), inside: insideOf(mask) };
}

async function svgOf(page: Page, id: string, name: string, { width, height }: OracleImage) {
  const svg = await exportFile(page, id, 'svg');
  save(`${name}.svg`, svg, DIRECTORY);
  const shot = await drawSvg(page, svg, width, height);
  save(`${name}.svg.png`, shot, DIRECTORY);
  return pixels(page, shot);
}

for (const kind of KINDS) {
  for (const [name, one] of Object.entries(CASES)) {
    test(`V133-A06, A08 ${kind} ${name} in a PNG and an SVG`, async ({ page }) => {
      const { id, image, inside } = await exported(page, kind, name, one);
      const { paint, toNode, bounds } = await placed(page, id);
      expect(paint.kind).toBe(kind);
      const scale = one.scale ?? 1;
      const local = multiply(toNode, [1 / scale, 0, 0, 1 / scale, bounds.x, bounds.y]);
      const map = multiply(invert(paint.transform), local);
      const [cx, cy] = transformPoint(invert(map), 0, 0);
      const probes = inside.filter(([x, y]) => {
        const [px, py] = [x + 0.5, y + 0.5];
        if (kind === 'angular' && Math.hypot(px - cx, py - cy) <= CENTRE) return false;
        return !nearJump(paint, map, px, py);
      });
      expect(probes.length).toBeGreaterThan(5000);

      const oracle = new Worst();
      let cycles = 0;
      for (const [x, y] of probes) {
        const [lx, ly] = transformPoint(local, x + 0.5, y + 0.5);
        const [gx, gy] = transformPoint(map, x + 0.5, y + 0.5);
        cycles = Math.max(cycles, Math.abs(gx) + Math.abs(gy));
        const color = paintColorAt(paint, { x: lx, y: ly });
        const wanted = [color.r * color.a, color.g * color.a, color.b * color.a, color.a];
        wanted.forEach((value, c) => {
          const drawn = image.data[(y * image.width + x) * 4 + c]!;
          oracle.note(
            Math.abs(drawn - value) * 255,
            () => `(${x}, ${y}) channel ${c}: ${drawn * 255} for ${value * 255}`,
          );
        });
      }

      const svg = new Worst();
      const svgCentre = new Worst();
      let uncovered = 0;
      if (scale === 1) {
        const drawn = await svgOf(page, id, `${kind}-${name}`, image);
        const least = Math.min(...paint.stops.map(({ color }) => color.a)) - SVG_LIMIT / 255;
        for (const [x, y] of inside) {
          if (drawn.data[(y * image.width + x) * 4 + 3]! < least) uncovered += 1;
        }
        for (const [x, y] of probes) {
          const fromCentre = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
          const worst = kind === 'angular' && fromCentre <= SVG_CENTRE ? svgCentre : svg;
          for (let c = 0; c < 4; c += 1) {
            const at = (y * image.width + x) * 4 + c;
            const [a, b] = [drawn.data[at]!, image.data[at]!];
            worst.note(
              Math.abs(a - b) * 255,
              () => `(${x}, ${y}) channel ${c}: ${a * 255} for ${b * 255}`,
            );
          }
        }
      }
      console.log(
        `V133 ${kind} ${name}: ${probes.length} probes of ${inside.length}, PNG ${one.mixedAlpha ? '(mixed alpha) ' : ''}${oracle.value.toFixed(2)} at ${oracle.at}; SVG ${svg.value.toFixed(2)} at ${svg.at}, near the centre ${svgCentre.value.toFixed(2)}, ${uncovered} uncovered`,
      );
      if (one.mixedAlpha !== true) expect(oracle.value, oracle.at).toBeLessThanOrEqual(PNG_LIMIT);
      if (one.spread !== undefined && kind === 'diamond') expect(cycles).toBeGreaterThan(3);
      expect(svg.value, svg.at).toBeLessThanOrEqual((one.svgLimit ?? SVG_LIMIT) + ROUNDING);
      expect(svgCentre.value, svgCentre.at).toBeLessThanOrEqual(SVG_CENTRE_LIMIT + ROUNDING);
      expect(uncovered).toBe(0);
    });
  }
}

for (const [name, transform] of [
  ['straight', [0.75, 0, 0, 1, 0.5, 0.5]],
  ['turned', [0.7, 0.4, -0.3, 0.9, 0.45, 0.55]],
] as const) {
  test(`V133-A08 a slow ${name} diamond shows no line where its quarters meet`, async ({
    page,
  }) => {
    // t = 1 is about 300 px from the centre, so a channel changes by less than 1/255 a pixel.
    const stops = [
      { offset: 0, color: BLACK },
      { offset: 1, color: { r: 0.7, g: 0.5, b: 0.3, a: 1 } },
    ];
    const label = `slow-${name}`;
    const { id, image, inside } = await exported(page, 'diamond', label, {
      build: fillOf,
      transform,
      stops,
    });
    const svg = await svgOf(page, id, `diamond-${label}`, image);
    for (const [format, drawn] of [
      ['PNG', image],
      ['SVG', svg],
    ] as const) {
      const worst = steps(drawn, inside);
      console.log(`V133 slow ${name} diamond, ${format}: ${worst.value.toFixed(2)} at ${worst.at}`);
      expect(worst.value, `${format} ${worst.at}`).toBeLessThanOrEqual(3 + ROUNDING);
    }
  });
}
