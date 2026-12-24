import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type {
  PathStroke,
  RenderNodeSnapshot,
  SceneAffine,
  SceneClip,
  SceneColor,
  ScenePaint,
  ScenePathGeometry,
} from '@vector-studio/contracts';
import type { E39RenderResult, E39Scene } from '../../apps/playground/src/e39-painted-once.js';

// V-71 contract (docs/plans/viz-v71-stroke-position-contract.md), unit U2, acceptance V71-A06:
// the pixels of inside and outside strokes against V71-G1, on the e39-painted-once.html page with
// the release WASM, at 4x. The scenes are hand-built in the shape V71-R2 will project. It needs
// `pnpm build` and `pnpm build:kernel`:
//
//   pnpm test:v71-swiftshader                                              (headless container)
//   pnpm exec playwright test -c playwright.gpu.config.ts tests/gpu/v71-stroke-position.spec.ts
//
// The oracle decides per point whether it lies in the fill region F (winding of the flattened
// outline) and in the doubled stroke D (distance to the outline or its dashes; round joins and
// caps, or a rectangle's mitred frame), then composites the node's stroke over its fill at its
// opacity. Checks per fixture and zoom:
// 1. every pixel whose surroundings 1 device pixel around lie in one region is within 2/255;
// 2. on the shared edge of an opaque fill and an opaque outside stroke, nothing shows through
//    (at least 254/255), and around an opaque inside stroke no fill colour shows.
// Each test writes .tools/v71-stroke-position/<stamp>/<project>/<name>.json.

test.use({ trace: 'off' });

const runRoot = path.resolve(
  process.env.V71_OUTPUT_DIR ?? '.tools/v71-stroke-position',
  `${new Date().toISOString().replaceAll(/[:.]/gu, '-')}-${process.pid}`,
);

type Point = readonly [number, number];
type Rgba = readonly [number, number, number, number];
type Align = 'inside' | 'outside';

const RED: SceneColor = { r: 1, g: 0, b: 0, a: 1 };
const GREEN: SceneColor = { r: 0, g: 1, b: 0, a: 1 };
const BLUE: SceneColor = { r: 0, g: 0, b: 1, a: 1 };
const IDENTITY: SceneAffine = [1, 0, 0, 1, 0, 0];
const CENTRE: Point = [50, 40];
const CLOSE: Point = [26, 24];
/** On the ellipse's left edge. */
const CLOSEST: Point = [18, 40];
const VIEWPORT = { width: 160, height: 120 };

// ---------------------------------------------------------------------------------------------
// Outlines: path geometry and the same outline as polygons.

type Outline = Readonly<{
  geometry: Omit<ScenePathGeometry, 'fillRule'>;
  contours: readonly (readonly Point[])[];
}>;

function polygons(...contours: (readonly Point[])[]): Outline {
  return {
    geometry: {
      kind: 'path',
      verbs: contours.flatMap((points) => [
        'move' as const,
        ...points.slice(1).map(() => 'line' as const),
        'close' as const,
      ]),
      points: contours.flat(2),
    },
    contours,
  };
}

/** A closed outline of lines and cubics: each segment is an end point, or two controls and one. */
function curved(start: Point, segments: readonly (readonly Point[])[]): Outline {
  const contour: Point[] = [start];
  let from = start;
  for (const segment of segments) {
    if (segment.length === 1) contour.push(segment[0]!);
    else {
      const [a, b, c] = segment as readonly [Point, Point, Point];
      for (let i = 1; i <= 64; i += 1) {
        const t = i / 64;
        const u = 1 - t;
        const at = (k: 0 | 1) =>
          u * u * u * from[k] + 3 * u * u * t * a[k] + 3 * u * t * t * b[k] + t * t * t * c[k];
        contour.push([at(0), at(1)]);
      }
    }
    from = segment.at(-1)!;
  }
  return {
    geometry: {
      kind: 'path',
      verbs: [
        'move',
        ...segments.map((segment) =>
          segment.length === 1 ? ('line' as const) : ('cubic' as const),
        ),
        'close',
      ],
      points: [start, ...segments.flat()].flat(),
    },
    contours: [contour],
  };
}

const rectangle = (x: number, y: number, width: number, height: number): readonly Point[] => [
  [x, y],
  [x + width, y],
  [x + width, y + height],
  [x, y + height],
];
const K = 0.5522847498307936;

function ellipse([cx, cy]: Point, rx: number, ry: number): Outline {
  const p = (x: number, y: number): Point => [cx + x * rx, cy + y * ry];
  return curved(p(1, 0), [
    [p(1, K), p(K, 1), p(0, 1)],
    [p(-K, 1), p(-1, K), p(-1, 0)],
    [p(-1, -K), p(-K, -1), p(0, -1)],
    [p(K, -1), p(1, -K), p(1, 0)],
  ]);
}

function rounded(x: number, y: number, w: number, h: number, r: number): Outline {
  const k = r * (1 - K);
  const [x1, y1] = [x + w, y + h];
  return curved(
    [x + r, y],
    [
      [[x1 - r, y]],
      [
        [x1 - k, y],
        [x1, y + k],
        [x1, y + r],
      ],
      [[x1, y1 - r]],
      [
        [x1, y1 - k],
        [x1 - k, y1],
        [x1 - r, y1],
      ],
      [[x + r, y1]],
      [
        [x + k, y1],
        [x, y1 - k],
        [x, y1 - r],
      ],
      [[x, y + r]],
      [
        [x, y + k],
        [x + k, y],
        [x + r, y],
      ],
    ],
  );
}

const RECT = polygons(rectangle(20, 15, 60, 50));
const FRACTIONAL = polygons(rectangle(20.3, 15.6, 59.45, 48.7));
/** Two contours in the same direction: a hole under evenodd, solid under nonzero. */
const RING = polygons(rectangle(15, 10, 70, 60), rectangle(35, 27, 30, 26));
const STAR = polygons(
  Array.from({ length: 5 }, (_, i) => {
    const angle = -Math.PI / 2 + (i * 4 * Math.PI) / 5;
    return [CENTRE[0] + 34 * Math.cos(angle), CENTRE[1] + 34 * Math.sin(angle)] as const;
  }),
);

// ---------------------------------------------------------------------------------------------
// Regions.

function winding(contours: Outline['contours'], x: number, y: number): number {
  let total = 0;
  for (const polygon of contours) {
    for (let i = 0; i < polygon.length; i += 1) {
      const [ax, ay] = polygon[i]!;
      const [bx, by] = polygon[(i + 1) % polygon.length]!;
      const cross = (bx - ax) * (y - ay) - (x - ax) * (by - ay);
      if (ay <= y && by > y && cross > 0) total += 1;
      else if (ay > y && by <= y && cross < 0) total -= 1;
    }
  }
  return total;
}

type Segment = readonly [Point, Point];

/** The segments of the closed outline, or of its dashes from each contour's start. */
function segmentsOf(contours: Outline['contours'], dash: PathStroke['dash']): Segment[] {
  const out: Segment[] = [];
  for (const polygon of contours) {
    let index = 0;
    let left = dash?.pattern[0] ?? Infinity;
    for (let i = 0; i < polygon.length; i += 1) {
      const a = polygon[i]!;
      const b = polygon[(i + 1) % polygon.length]!;
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const point = (d: number): Point => [
        a[0] + ((b[0] - a[0]) * d) / length,
        a[1] + ((b[1] - a[1]) * d) / length,
      ];
      let at = 0;
      while (length - at > 1e-9) {
        const step = Math.min(left, length - at);
        if (index % 2 === 0) out.push([point(at), point(at + step)]);
        at += step;
        left -= step;
        if (left <= 1e-9 && dash != null) {
          index += 1;
          left = dash.pattern[index % dash.pattern.length]!;
        }
      }
    }
  }
  return out;
}

function distance(segments: readonly Segment[], x: number, y: number): number {
  let best = Infinity;
  for (const [a, b] of segments) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)));
    best = Math.min(best, Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy));
  }
  return best;
}

// ---------------------------------------------------------------------------------------------
// Nodes with their oracle: the paint at a world point, and a key naming the region it lies in.

type Sample = Readonly<{ key: string; paint: Rgba; fill: boolean; stroke: boolean }>;
type Shape = Readonly<{ node: RenderNodeSnapshot; sample: (x: number, y: number) => Sample }>;

const premultiplied = (c: SceneColor, o = 1): Rgba => [
  c.r * c.a * o,
  c.g * c.a * o,
  c.b * c.a * o,
  c.a * o,
];

function over(source: Rgba, destination: Rgba): Rgba {
  const k = 1 - source[3];
  return [0, 1, 2, 3].map((i) => source[i]! + destination[i]! * k) as unknown as Rgba;
}

/** Horizontal gradient from GREEN at x = 0 to BLUE at x = 100. */
const GRADIENT: ScenePaint = {
  kind: 'linear',
  transform: [100, 0, 0, 1, 0, 0],
  stops: [
    { offset: 0, color: GREEN },
    { offset: 1, color: BLUE },
  ],
  spread: 'pad',
};
const paintAt = (paint: ScenePaint, x: number): Rgba =>
  'kind' in paint
    ? premultiplied({ r: 0, g: 1 - x / 100, b: x / 100, a: 1 })
    : premultiplied(paint);

type ShapeOptions = Readonly<{
  id?: string;
  parentId?: string;
  fill?: ScenePaint | null;
  stroke?: ScenePaint | null;
  width?: number;
  align?: Align;
  rule?: 'nonzero' | 'evenodd';
  opacity?: number;
  transform?: SceneAffine;
  dash?: PathStroke['dash'];
  /** A mitred stroke on a rectangle: the doubled stroke's region is a square frame. */
  mitre?: readonly [number, number, number, number];
  effects?: RenderNodeSnapshot['effects'];
}>;

function shape(outline: Outline, options: ShapeOptions): Shape {
  const {
    id = 'shape',
    parentId = null,
    fill = RED,
    stroke = GREEN,
    width = 8,
    align,
    rule = 'nonzero',
    opacity = 1,
    transform = IDENTITY,
    dash,
    mitre,
    effects,
  } = options;
  const [a, b, c, d, e, f] = transform;
  const det = a * d - b * c;
  const segments = segmentsOf(outline.contours, dash);
  const reach = align === undefined ? width / 2 : width;
  const inDoubled = (x: number, y: number) => {
    if (mitre === undefined) return distance(segments, x, y) < reach;
    const [left, top, w, h] = mitre;
    const depth = Math.max(left - x, x - left - w, top - y, y - top - h);
    return Math.abs(depth) < reach;
  };
  return {
    node: {
      id,
      parentId,
      transform,
      visible: true,
      opacity,
      ...(effects === undefined ? {} : { effects }),
      kind: 'path',
      geometry: { ...outline.geometry, fillRule: rule },
      style: {
        fill,
        stroke:
          stroke === null
            ? null
            : {
                color: stroke,
                width,
                cap: 'round',
                join: mitre === undefined ? 'round' : 'miter',
                miterLimit: 4,
                ...(dash === undefined ? {} : { dash }),
                ...(align === undefined ? {} : { align }),
              },
      },
    },
    sample(wx, wy) {
      const [px, py] = [wx - e, wy - f];
      const x = (d * px - c * py) / det;
      const y = (a * py - b * px) / det;
      const count = winding(outline.contours, x, y);
      const inFill = rule === 'nonzero' ? count !== 0 : count % 2 !== 0;
      const inStroke =
        stroke !== null &&
        inDoubled(x, y) &&
        (align === undefined || inFill === (align === 'inside'));
      const none: Rgba = [0, 0, 0, 0];
      const group = over(
        inStroke ? paintAt(stroke, x) : none,
        inFill && fill !== null ? paintAt(fill, x) : none,
      );
      return {
        key: `${inFill ? 'F' : '-'}${inStroke ? 'S' : '-'}`,
        paint: group.map((channel) => channel * opacity) as unknown as Rgba,
        fill: inFill && fill !== null,
        stroke: inStroke,
      };
    },
  };
}

/** `inner` cut to `region`, for a clip or a mask. */
const cut = (inner: Shape, region: (x: number, y: number) => boolean): Shape => ({
  ...inner,
  sample: (x, y) => {
    const s = inner.sample(x, y);
    return region(x, y)
      ? { ...s, key: `${s.key}c` }
      : { key: 'cut', paint: [0, 0, 0, 0], fill: false, stroke: false };
  },
});

function container(id: string, children: readonly string[], clip: SceneClip): RenderNodeSnapshot {
  return {
    id,
    parentId: null,
    transform: IDENTITY,
    visible: true,
    opacity: 1,
    kind: 'container',
    clip,
    children,
  };
}

type Fixture = Readonly<{
  id: string;
  nodes: readonly RenderNodeSnapshot[];
  /** In paint order, over black. */
  shapes: readonly Shape[];
  /**
   * Checks the shared edge of an opaque red fill and an opaque green stroke. Left out where a
   * clip or mask edge crosses, the paints are not those, or a limit of section 11 applies.
   */
  seams?: Align;
  /** Device pixels around a pixel that must lie in one region; default 1. */
  margin?: number;
  /** Records the seam instead of checking it. */
  recorded?: true;
}>;

const single = (id: string, outline: Outline, options: ShapeOptions, seams = true): Fixture => {
  const drawn = shape(outline, options);
  return {
    id,
    nodes: [drawn.node],
    shapes: [drawn],
    ...(seams && options.align !== undefined ? { seams: options.align } : {}),
  };
};

const ROTATED: SceneAffine = (() => {
  const [cos, sin] = [Math.cos(0.4), Math.sin(0.4)];
  const [x, y] = CENTRE;
  return [cos, sin, -sin, cos, x - cos * x + sin * y, y - sin * x - cos * y];
})();

function fixturesFor(align: Align): readonly Fixture[] {
  const named = (id: string) => `${id} ${align}`;
  const mitre = [20, 15, 60, 50] as const;
  const fractionalMitre = [20.3, 15.6, 59.45, 48.7] as const;
  const ellipseOutline = ellipse(CENTRE, 32, 22);

  const clipped = shape(RECT, { align, parentId: 'clip' });
  const masked = shape(RECT, { align, parentId: 'mask' });
  const maskOutline = ellipse([45, 38], 38, 26);
  const maskSource = shape(maskOutline, { id: 'source', parentId: 'mask', stroke: null });
  const maskRegion = (x: number, y: number) => winding(maskOutline.contours, x, y) !== 0;

  const shadowed = shape(RECT, {
    align,
    effects: [{ kind: 'dropShadow', color: BLUE, offsetX: 9, offsetY: 7, sigma: 0 }],
  });
  const shadow: Shape = {
    node: shadowed.node,
    sample: (x, y) => {
      const s = shadowed.sample(x - 9, y - 7);
      const alpha = s.fill || s.stroke;
      return {
        key: alpha ? 'shadow' : '-',
        paint: alpha ? premultiplied(BLUE) : [0, 0, 0, 0],
        fill: false,
        stroke: false,
      };
    },
  };

  // V71-R2: the stacked fills and the stroke of one rectangle are separate leaves of one outline.
  const stack = (outline: Outline, m?: ShapeOptions['mitre']) => [
    shape(outline, { id: 'fill-1', fill: BLUE, stroke: null }),
    shape(outline, { id: 'fill-2', stroke: null }),
    shape(outline, { id: 'stroke', fill: null, align, ...(m === undefined ? {} : { mitre: m }) }),
  ];
  const twoFills = stack(FRACTIONAL, fractionalMitre);
  const curvedFills = stack(ellipseOutline);

  // V71-R2: a frame's (and an instance's) background is a child of the outer container, below
  // the clipped content, and its border is on top. The content stays away from the edge.
  const background = shape(FRACTIONAL, { id: 'background', parentId: 'frame', stroke: null });
  const content = shape(polygons(rectangle(35, 30, 30, 20)), {
    id: 'content-shape',
    parentId: 'content',
    fill: BLUE,
    stroke: null,
  });
  const border = shape(FRACTIONAL, {
    id: 'border',
    parentId: 'frame',
    fill: null,
    align,
    mitre: fractionalMitre,
  });
  const [fx, fy, fw, fh] = fractionalMitre;

  return [
    single(named('rectangle'), RECT, { align }),
    single(named('mitred rectangle'), RECT, { align, mitre }),
    single(named('fractional rectangle'), FRACTIONAL, { align, mitre: fractionalMitre }),
    single(named('rounded rectangle'), rounded(20, 15, 60, 50, 14), { align }),
    single(named('rotated rectangle'), RECT, { align, mitre, transform: ROTATED }),
    single(named('ellipse'), ellipseOutline, { align }),
    single(named('ring evenodd'), RING, { align, rule: 'evenodd', width: 5 }),
    single(named('ring nonzero'), RING, { align, width: 5 }),
    single(named('star nonzero'), STAR, { align, width: 4 }),
    single(named('star evenodd'), STAR, { align, rule: 'evenodd', width: 4 }),
    single(named('dashes'), RECT, { align, dash: { pattern: [14, 20], phase: 0 } }, false),
    single(
      named('stroke wider than the shape'),
      polygons(rectangle(42, 34, 16, 12)),
      { align, width: 24 },
      true,
    ),
    single(named('no fill'), ellipseOutline, { align, fill: null }, false),
    single(named('gradient stroke'), RECT, { align, stroke: GRADIENT }, false),
    single(named('gradient stroke at 0.5'), RECT, { align, stroke: GRADIENT, opacity: 0.5 }, false),
    single(named('opacity 0.5'), STAR, { align, width: 5, opacity: 0.5 }, false),
    single(
      named('translucent stroke at 0.5'),
      ellipseOutline,
      { align, stroke: { ...GREEN, a: 0.6 }, opacity: 0.5 },
      false,
    ),
    single(named('no fill at 0.5'), RECT, { align, fill: null, opacity: 0.5 }, false),
    {
      id: named('in a clipping frame'),
      nodes: [
        container('clip', ['shape'], { kind: 'rect', x: 30, y: 5, width: 60, height: 45 }),
        clipped.node,
      ],
      shapes: [cut(clipped, (x, y) => x >= 30 && x <= 90 && y >= 5 && y <= 50)],
    },
    {
      id: named('in a mask'),
      nodes: [
        container('mask', ['source', 'shape'], { kind: 'mask' }),
        maskSource.node,
        masked.node,
      ],
      shapes: [cut(masked, maskRegion)],
    },
    // The shadow is a resampled texture, moved by a fraction of a pixel, so its edge is wider.
    { id: named('drop shadow'), nodes: [shadowed.node], shapes: [shadow, shadowed], margin: 2 },
    {
      id: named('two fills, fractional'),
      nodes: twoFills.map(({ node }) => node),
      shapes: twoFills,
      seams: align,
    },
    {
      id: named('frame border, fractional'),
      nodes: [
        container('frame', ['background', 'content', 'border'], null),
        background.node,
        {
          ...container('content', ['content-shape'], {
            kind: 'rect',
            x: fx,
            y: fy,
            width: fw,
            height: fh,
          }),
          parentId: 'frame',
        },
        content.node,
        border.node,
      ],
      shapes: [background, content, border],
      seams: align,
    },
    {
      id: named('curved, two fills'),
      nodes: curvedFills.map(({ node }) => node),
      shapes: curvedFills,
      seams: align,
      recorded: true,
    },
  ];
}

// ---------------------------------------------------------------------------------------------

/** Offsets of the points 1 device pixel around a pixel centre. */
const AROUND = Array.from({ length: 16 }, (_, i) => {
  const angle = (i * Math.PI) / 8;
  return [Math.cos(angle), Math.sin(angle)] as const;
});

type Outcome = Readonly<{
  painted: number;
  settled: number;
  seamPixels: number;
  /** Outside: the least red + green on the shared edge. Inside: the most red around the stroke. */
  seamWorst: number | null;
  worst: number;
  failures: string[];
}>;

function check(fixture: Fixture, scene: E39Scene, result: E39RenderResult): Outcome {
  const rgba = new Uint8Array(Buffer.from(result.rgbaBase64, 'base64'));
  const scale = scene.camera.zoom * result.devicePixelRatio;
  const margin = fixture.margin ?? 1;
  const failures: string[] = [];
  const fail = (message: string) => {
    if (failures.length < 8) failures.push(message);
  };
  let painted = 0;
  let settled = 0;
  let seamPixels = 0;
  let seamWorst: number | null = null;
  let worst = 0;
  const samplesAt = (x: number, y: number) => {
    const wx = x / scale + scene.camera.position.x;
    const wy = y / scale + scene.camera.position.y;
    return fixture.shapes.map((entry) => entry.sample(wx, wy));
  };
  for (let y = 0; y < result.height; y += 1) {
    for (let x = 0; x < result.width; x += 1) {
      const offset = 4 * (y * result.width + x);
      const observed = [rgba[offset]!, rgba[offset + 1]!, rgba[offset + 2]!] as const;
      const centre = samplesAt(x + 0.5, y + 0.5);
      const around = AROUND.map(([dx, dy]) =>
        samplesAt(x + 0.5 + dx * margin, y + 0.5 + dy * margin),
      );
      const keyOf = (samples: readonly Sample[]) => samples.map(({ key }) => key).join();
      const key = keyOf(centre);
      if (around.every((samples) => keyOf(samples) === key)) {
        const colour = centre.reduce<Rgba>((below, { paint }) => over(paint, below), [0, 0, 0, 1]);
        settled += 1;
        if (colour.some((channel, i) => i < 3 && channel > 0)) painted += 1;
        observed.forEach((value, i) => {
          const difference = Math.abs(value - 255 * colour[i]!);
          worst = Math.max(worst, difference);
          if (difference > 2)
            fail(`(${x},${y}) ${key} rgb ${observed.join()} channel ${i} expected ${colour[i]}`);
        });
      } else if (fixture.seams !== undefined) {
        const all = [centre, ...around];
        const fill = (samples: readonly Sample[]) => samples.some((s) => s.fill);
        const stroke = (samples: readonly Sample[]) => samples.some((s) => s.stroke);
        if (fixture.seams === 'outside') {
          // The fill and the stroke together cover the whole surroundings.
          if (!all.every((s) => fill(s) || stroke(s)) || !all.some((s) => stroke(s))) continue;
          const value = observed[0] + observed[1];
          seamPixels += 1;
          seamWorst = Math.min(seamWorst ?? 255, value);
          if (value < 254 && fixture.recorded !== true) fail(`(${x},${y}) seam ${observed.join()}`);
        } else {
          // Every point is outside the shape or under the stroke.
          if (!all.every((s) => stroke(s) || !fill(s)) || !all.some((s) => stroke(s))) continue;
          seamPixels += 1;
          const value = Math.max(observed[0], observed[2]);
          seamWorst = Math.max(seamWorst ?? 0, value);
          if (value > 1 && fixture.recorded !== true) fail(`(${x},${y}) seam ${observed.join()}`);
        }
      }
    }
  }
  if (painted === 0) fail('no settled painted pixel');
  if (fixture.seams !== undefined && seamPixels === 0) fail('no seam pixel');
  if (result.diagnostics.length > 0) fail(`diagnostics ${result.diagnostics.join()}`);
  return { painted, settled, seamPixels, seamWorst, worst, failures };
}

/** The whole shapes at zoom 1.3, and their top left part closer up. */
function sceneOf(fixture: Fixture, zoom: number): E39Scene {
  const [x, y] = zoom < 2 ? CENTRE : zoom < 5 ? CLOSE : CLOSEST;
  return {
    nodes: fixture.nodes,
    camera: {
      position: {
        x: x - VIEWPORT.width / 2 / zoom,
        y: y - VIEWPORT.height / 2 / zoom,
      },
      zoom,
    },
  };
}

async function open(page: Page, query = ''): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`/e39-painted-once.html?samples=4&dpr=1&features=all${query}`);
  await page.waitForFunction(() => window.__vectorStudioE39 !== undefined, undefined, {
    timeout: 60_000,
  });
  const ready = await page.evaluate(() => window.__vectorStudioE39.ready);
  expect(ready.supported, String(ready.reason)).toBe(true);
  return errors;
}

const render = (page: Page, scene: E39Scene) =>
  page.evaluate((input) => window.__vectorStudioE39.render(input), scene);

for (const align of ['inside', 'outside'] as const) {
  test(`V71-A06 ${align} strokes match the region of V71-G1 at 4x`, async ({
    page,
    browser,
  }, info) => {
    test.setTimeout(600_000);
    const errors = await open(page);
    const report: Record<string, Omit<Outcome, 'failures'>> = {};
    const failures: Record<string, string[]> = {};
    const directory = path.join(runRoot, info.project.name);
    mkdirSync(directory, { recursive: true });
    for (const fixture of fixturesFor(align)) {
      // 'curved, two fills' ends at zoom 1.3 again, after the finer meshes of zoom 9 were served.
      const zooms = fixture.recorded === true ? [1.3, 9, 1.3] : [1.3, 3];
      for (const [step, zoom] of zooms.entries()) {
        const key = `${fixture.id} z${zoom}${step === 2 ? ' again' : ''}`;
        const scene = sceneOf(fixture, zoom);
        const { failures: failed, ...outcome } = check(fixture, scene, await render(page, scene));
        report[key] = outcome;
        if (failed.length > 0) failures[key] = failed;
        if (zoom === 1.3 && process.env.V71_SCREENSHOTS === '1')
          await page
            .locator('canvas')
            .screenshot({ path: path.join(directory, `${key.replaceAll(/[ ,.]+/gu, '-')}.png`) });
      }
    }
    writeFileSync(
      path.join(directory, `${align}.json`),
      `${JSON.stringify(
        {
          schema: 'v71-stroke-position/v1',
          browser: { name: info.project.name, version: browser.version() },
          report,
          failures,
          errors,
        },
        null,
        2,
      )}\n`,
    );
    expect(errors).toEqual([]);
    expect(failures, JSON.stringify(failures, null, 2)).toEqual({});
  });
}

test('V71-K3c trims created on demand draw the same pixels as trims created with the scene', async ({
  browser,
}) => {
  test.setTimeout(600_000);
  // One page is staged as in a host, the other has every pipeline before its first frame.
  const context = await browser.newContext({ viewport: { width: 800, height: 500 } });
  await context.addInitScript(() => {
    const labels: string[] = [];
    Object.assign(window, { trimLabels: labels });
    // eslint-disable-next-line @typescript-eslint/unbound-method -- called with the device below
    const create = GPUDevice.prototype.createRenderPipelineAsync;
    GPUDevice.prototype.createRenderPipelineAsync = function (descriptor) {
      if (descriptor.label?.includes('-trim-') === true) labels.push(descriptor.label);
      return create.call(this, descriptor);
    };
  });
  const trims = (page: Page) =>
    page.evaluate(() => (window as unknown as { trimLabels: string[] }).trimLabels.length);
  const staged = await context.newPage();
  const errors = await open(staged, '&hooks=none');
  const eager = await context.newPage();
  errors.push(...(await open(eager)));
  // The four trims of each target set, and the E10 count pass's four.
  expect(await trims(eager)).toBe(12);
  const show = async (page: Page, scene: E39Scene) => {
    await page.bringToFront();
    const codes = await page.evaluate((input) => window.__vectorStudioE39.show(input), scene);
    return { codes, png: await page.locator('canvas').screenshot() };
  };
  for (const align of ['inside', 'outside'] as const) {
    const fixtures = fixturesFor(align);
    const plain = fixtures.find(({ id }) => id === `ellipse ${align}`)!;
    const shadow = fixtures.find(({ id }) => id === `drop shadow ${align}`)!;
    const centred: E39Scene = {
      ...sceneOf(plain, 1.3),
      nodes: plain.nodes.map((node) => {
        if (node.kind !== 'path' || node.style.stroke === null) return node;
        const stroke = { ...node.style.stroke };
        delete (stroke as { align?: Align }).align;
        return { ...node, style: { ...node.style, stroke } };
      }),
    };
    const first = align === 'inside';
    const pictures = new Set<string>();
    for (const [scene, created] of [
      [centred, first ? 0 : 8],
      [sceneOf(plain, 1.3), first ? 4 : 8],
      [sceneOf(shadow, 1.3), 8],
    ] as const) {
      const drawn = await show(staged, scene);
      const expected = await show(eager, scene);
      expect(drawn.codes).toEqual([]);
      expect(expected.codes).toEqual([]);
      expect(await trims(staged)).toBe(created);
      expect(drawn.png.equals(expected.png), `${align}, ${created} trims`).toBe(true);
      pictures.add(drawn.png.toString('base64'));
    }
    // Different scenes, so not an empty canvas on both pages.
    expect(pictures.size).toBe(3);
  }
  expect(errors).toEqual([]);
  await context.close();
});
