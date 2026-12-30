import type {
  PathStroke,
  RenderNodeSnapshot,
  SceneAffine,
  SceneClip,
  SceneColor,
  ScenePaint,
  ScenePathGeometry,
} from '@vector-studio/contracts';

// V-71 contract (docs/plans/viz-v71-stroke-position-contract.md): the oracle of V71-G1 and its shapes.

export type Point = readonly [number, number];
export type Rgba = readonly [number, number, number, number];
export type Align = 'inside' | 'outside';

export const RED: SceneColor = { r: 1, g: 0, b: 0, a: 1 };
export const GREEN: SceneColor = { r: 0, g: 1, b: 0, a: 1 };
export const BLUE: SceneColor = { r: 0, g: 0, b: 1, a: 1 };
const IDENTITY: SceneAffine = [1, 0, 0, 1, 0, 0];
export const CENTRE: Point = [50, 40];
export const CLOSE: Point = [26, 24];
/** On the ellipse's left edge. */
export const CLOSEST: Point = [18, 40];
export const VIEWPORT = { width: 160, height: 120 };

// ---------------------------------------------------------------------------------------------
// Outlines: path geometry and the same outline as polygons.

export type Outline = Readonly<{
  geometry: Omit<ScenePathGeometry, 'fillRule'>;
  contours: readonly (readonly Point[])[];
}>;

export function polygons(...contours: (readonly Point[])[]): Outline {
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

export const rectangle = (
  x: number,
  y: number,
  width: number,
  height: number,
): readonly Point[] => [
  [x, y],
  [x + width, y],
  [x + width, y + height],
  [x, y + height],
];
const K = 0.5522847498307936;

export function ellipse([cx, cy]: Point, rx: number, ry: number): Outline {
  const p = (x: number, y: number): Point => [cx + x * rx, cy + y * ry];
  return curved(p(1, 0), [
    [p(1, K), p(K, 1), p(0, 1)],
    [p(-K, 1), p(-1, K), p(-1, 0)],
    [p(-1, -K), p(-K, -1), p(0, -1)],
    [p(K, -1), p(1, -K), p(1, 0)],
  ]);
}

export function rounded(x: number, y: number, w: number, h: number, r: number): Outline {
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

export const RECT = polygons(rectangle(20, 15, 60, 50));
export const FRACTIONAL = polygons(rectangle(20.3, 15.6, 59.45, 48.7));
/** Two contours in the same direction: a hole under evenodd, solid under nonzero. */
export const RING = polygons(rectangle(15, 10, 70, 60), rectangle(35, 27, 30, 26));
export const STAR = polygons(
  Array.from({ length: 5 }, (_, i) => {
    const angle = -Math.PI / 2 + (i * 4 * Math.PI) / 5;
    return [CENTRE[0] + 34 * Math.cos(angle), CENTRE[1] + 34 * Math.sin(angle)] as const;
  }),
);

// ---------------------------------------------------------------------------------------------
// Regions.

export function winding(contours: Outline['contours'], x: number, y: number): number {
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
export type Shape = Readonly<{
  node: RenderNodeSnapshot;
  sample: (x: number, y: number) => Sample;
}>;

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

export type ShapeOptions = Readonly<{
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

export function shape(outline: Outline, options: ShapeOptions): Shape {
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
export const cut = (inner: Shape, region: (x: number, y: number) => boolean): Shape => ({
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

export type Fixture = Readonly<{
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
  /**
   * Points whose pixel may lack one of four samples of the stroke, in a PNG: the browser can miss
   * a sample where two of a stroke's sides join (section 11).
   */
  corners?: readonly Point[];
  /** The least sum of red and green where an outside stroke meets its fill; 254 by default. */
  seamLimit?: number;
  /** Records the seam instead of checking it. */
  recorded?: true;
  /** Its canvas is drawn and its largest difference recorded, without a limit (V168-A08). */
  unlimited?: true;
  /**
   * The most pixels of a picture that may miss one of their four samples (V168-A08): the cracks of
   * the renderer's fill meshes (A01 of `docs/evidence/p3-exit`), which any filled shape with
   * sloped edges shows now and then. Such a pixel is three quarters of its colour and one quarter
   * of what shows without one of its layers. None by default.
   */
  cracks?: number;
  /** The middle of the view at zoom 3; `CLOSE` by default. */
  close?: Point;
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

export const ROTATED: SceneAffine = (() => {
  const [cos, sin] = [Math.cos(0.4), Math.sin(0.4)];
  const [x, y] = CENTRE;
  return [cos, sin, -sin, cos, x - cos * x + sin * y, y - sin * x - cos * y];
})();

export function fixturesFor(align: Align): readonly Fixture[] {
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

export type Outcome = Readonly<{
  painted: number;
  settled: number;
  seamPixels: number;
  /** Outside: the least red + green on the shared edge. Inside: the most red around the stroke. */
  seamWorst: number | null;
  worst: number;
  /** The pixel of `worst` and its colour, or '' when every settled pixel is exact. */
  worstAt: string;
  /** The pixels that `cracks` lets pass. */
  cracks: number;
  failures: string[];
}>;

/** A drawing of a fixture over black, with the page point at its top left corner. */
export type Drawing = Readonly<{
  width: number;
  height: number;
  /** 8-bit RGBA; alpha is not read. */
  rgba: Uint8Array;
  /** Pixels per page unit. */
  scale: number;
  origin: Readonly<{ x: number; y: number }>;
}>;

/** Compares `drawing` with the oracle, a pixel within one region to `tolerance` / 255. */
export function check(
  fixture: Pick<
    Fixture,
    'shapes' | 'seams' | 'margin' | 'recorded' | 'corners' | 'seamLimit' | 'cracks'
  >,
  drawing: Drawing,
  tolerance = 2,
): Outcome {
  const { rgba, scale, origin } = drawing;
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
  let worstAt = '';
  let cracks = 0;
  const samplesAt = (x: number, y: number) => {
    const wx = x / scale + origin.x;
    const wy = y / scale + origin.y;
    return fixture.shapes.map((entry) => entry.sample(wx, wy));
  };
  for (let y = 0; y < drawing.height; y += 1) {
    for (let x = 0; x < drawing.width; x += 1) {
      const offset = 4 * (y * drawing.width + x);
      const observed = [rgba[offset]!, rgba[offset + 1]!, rgba[offset + 2]!] as const;
      const centre = samplesAt(x + 0.5, y + 0.5);
      const around = AROUND.map(([dx, dy]) =>
        samplesAt(x + 0.5 + dx * margin, y + 0.5 + dy * margin),
      );
      const keyOf = (samples: readonly Sample[]) => samples.map(({ key }) => key).join();
      const key = keyOf(centre);
      if (around.every((samples) => keyOf(samples) === key)) {
        const composite = (samples: readonly Sample[]) =>
          samples.reduce<Rgba>((below, { paint }) => over(paint, below), [0, 0, 0, 1]);
        const colour = composite(centre);
        settled += 1;
        if (colour.some((channel, i) => i < 3 && channel > 0)) painted += 1;
        const matches = (expected: Rgba) =>
          observed.every((value, i) => Math.abs(value - 255 * expected[i]!) <= tolerance);
        const cracked = () =>
          centre.some(({ paint }, layer) => {
            if (paint[3] === 0) return false;
            const without = composite(centre.filter((_, i) => i !== layer));
            return matches(
              colour.map((value, i) => (3 * value + without[i]!) / 4) as unknown as Rgba,
            );
          });
        if (cracks < (fixture.cracks ?? 0) && !matches(colour) && cracked()) {
          cracks += 1;
          continue;
        }
        observed.forEach((value, i) => {
          const difference = Math.abs(value - 255 * colour[i]!);
          if (difference > worst) {
            worst = difference;
            worstAt = `(${x},${y}) ${key} rgb ${observed.join()}`;
          }
          if (difference > tolerance)
            fail(`(${x},${y}) ${key} rgb ${observed.join()} channel ${i} expected ${colour[i]}`);
        });
      } else if (fixture.seams !== undefined) {
        const all = [centre, ...around];
        const corner = fixture.corners?.some(
          (point) =>
            Math.floor((point[0] - origin.x) * scale) === x &&
            Math.floor((point[1] - origin.y) * scale) === y,
        );
        const fill = (samples: readonly Sample[]) => samples.some((s) => s.fill);
        const stroke = (samples: readonly Sample[]) => samples.some((s) => s.stroke);
        if (fixture.seams === 'outside') {
          // The fill and the stroke together cover the whole surroundings.
          if (!all.every((s) => fill(s) || stroke(s)) || !all.some((s) => stroke(s))) continue;
          const value = observed[0] + observed[1];
          seamPixels += 1;
          seamWorst = Math.min(seamWorst ?? 255, value);
          if (
            value < (corner === true ? 191 : (fixture.seamLimit ?? 254)) &&
            fixture.recorded !== true
          )
            fail(`(${x},${y}) seam ${observed.join()}`);
        } else {
          // Every point is outside the shape or under the stroke.
          if (!all.every((s) => stroke(s) || !fill(s)) || !all.some((s) => stroke(s))) continue;
          seamPixels += 1;
          const value = Math.max(observed[0], observed[2]);
          seamWorst = Math.max(seamWorst ?? 0, value);
          if (value > (corner === true ? 64 : 1) && fixture.recorded !== true)
            fail(`(${x},${y}) seam ${observed.join()}`);
        }
      }
    }
  }
  if (painted === 0) fail('no settled painted pixel');
  if (fixture.seams !== undefined && seamPixels === 0) fail('no seam pixel');
  return { painted, settled, seamPixels, seamWorst, worst, worstAt, cracks, failures };
}
