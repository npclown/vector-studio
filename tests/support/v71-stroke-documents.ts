import type { RenderNodeSnapshot } from '@vector-studio/contracts';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type DocumentV8,
  type Fill,
  type Paint,
  type Stroke,
} from '@vector-studio/editor-core';
import { projectPage } from '../../packages/editor-core/src/projector.js';
import {
  BLUE,
  CENTRE,
  cut,
  ellipse,
  FRACTIONAL,
  GREEN,
  polygons,
  RECT,
  RED,
  rectangle,
  RING,
  ROTATED,
  rounded,
  shape,
  STAR,
  winding,
  type Align,
  type Fixture,
  type Outline,
  type Shape,
  type ShapeOptions,
} from './v71-stroke-oracle.js';

// V-71 contract (docs/plans/viz-v71-stroke-position-contract.md), U3: the shapes of V71-A06 as
// documents, made with the editor's commands, each with the oracle of what it must look like.
// The canvas draws their projection (A06), and the exports draw them (A09).

export type DocumentFixture = Omit<Fixture, 'nodes'> &
  Readonly<{
    document: DocumentV8;
    /** The page's node that the fixture shows. */
    root: string;
    /** Whether the fill and the stroke are on one node, so that an export has no seam (E5). */
    oneNode: boolean;
    /** How far a settled pixel of an export may be off, of 255, where not the usual limit. */
    exportTolerance?: number;
  }>;

/** The scene nodes of the fixture's page, as a renderer with every option receives them. */
export function sceneNodes({ document }: DocumentFixture): RenderNodeSnapshot[] {
  const page = document.pages[0]!.id;
  const { nodes } = projectPage(
    document,
    page,
    () => null,
    new Set(),
    undefined,
    undefined,
    undefined,
    undefined,
    'v1',
    true,
  );
  return [...nodes.values()];
}

/** The oracle's horizontal gradient, green at page x = 0 to blue at 100, on a frame at `x`. */
const gradient = (x: number, width: number): Paint => ({
  kind: 'linear',
  transform: [100 / width, 0, 0, 1, -x / width, 0],
  stops: [
    { offset: 0, color: GREEN },
    { offset: 1, color: BLUE },
  ],
  spread: 'pad',
});

const frameOf = ([x, y, width, height]: readonly [number, number, number, number]) => ({
  x,
  y,
  width,
  height,
});

const BOX = [20, 15, 60, 50] as const;
const FRACTIONAL_BOX = [20.3, 15.6, 59.45, 48.7] as const;
const ELLIPSE_BOX = [CENTRE[0] - 32, CENTRE[1] - 22, 64, 44] as const;

export function documentFixtures(align: Align): readonly DocumentFixture[] {
  const line = (extra: Partial<Stroke> = {}): Stroke => ({
    color: GREEN,
    width: 8,
    cap: 'round',
    join: 'round',
    miterLimit: 4,
    dash: null,
    align,
    ...extra,
  });
  const fill = (paint: Paint): Fill => ({ paint, visible: true, opacity: 1, blendMode: 'normal' });

  type Run = (command: Command) => string;
  /** A fixture of the document that `build` makes; it returns the root. */
  const fixture = (
    id: string,
    build: (run: Run) => string,
    shapes: readonly Shape[],
    rest: Partial<Pick<DocumentFixture, 'seams' | 'margin' | 'recorded' | 'oneNode'>> = {},
  ): DocumentFixture => {
    const editor = createEditor({ ids: createCounterIdSource('n') });
    const root = build((command) => {
      const result = editor.execute(command);
      if (!result.ok)
        throw new Error(`${id}: ${command.type}: ${result.code} ${result.path ?? ''}`);
      return result.ids[0] ?? '';
    });
    const document = editor.query({ type: 'document' });
    return { id: `${id} ${align}`, document, root, shapes, oneNode: true, ...rest };
  };
  const box = (frame: readonly [number, number, number, number], extra: object = {}): Command => ({
    type: 'createRectangle',
    frame: frameOf(frame),
    fill: RED,
    stroke: line(),
    ...extra,
  });
  const oval = (stroke: Stroke | null, paint: Paint | null = RED): Command => ({
    type: 'createEllipse',
    frame: frameOf(ELLIPSE_BOX),
    fill: paint,
    stroke,
  });
  const path = (
    { geometry }: Outline,
    stroke: Stroke | null,
    fillRule: 'nonzero' | 'evenodd' = 'nonzero',
  ): Command => ({
    type: 'createPath',
    verbs: geometry.verbs,
    points: geometry.points,
    fillRule,
    fill: RED,
    stroke,
  });
  /** One node drawn as `outline`, with the shared edge checked when both paints are opaque. */
  const one = (
    id: string,
    command: Command,
    outline: Outline,
    options: ShapeOptions = {},
    seams = true,
    opacity = 1,
  ) =>
    fixture(
      id,
      (run) => {
        const node = run(command);
        if (opacity !== 1) run({ type: 'setNodeProps', id: node, props: { opacity } });
        return node;
      },
      [shape(outline, { align, opacity, ...options })],
      seams ? { seams: align } : {},
    );

  const oval32 = ellipse(CENTRE, 32, 22);
  const maskOutline = ellipse([45, 38], 38, 26);
  const shadowed = shape(RECT, { align });
  const shadow: Shape = {
    node: shadowed.node,
    sample: (x, y) => {
      const s = shadowed.sample(x - 9, y - 7);
      const drawn = s.fill || s.stroke;
      return {
        key: drawn ? 'shadow' : '-',
        paint: drawn ? [0, 0, 1, 1] : [0, 0, 0, 0],
        fill: false,
        stroke: false,
      };
    },
  };
  const wide = [42, 34, 16, 12] as const;
  const mitre = { join: 'miter' } as const;
  const content = [35, 30, 30, 20] as const;
  const bordered = [
    shape(FRACTIONAL, { stroke: null }),
    shape(polygons(rectangle(...content)), { fill: BLUE, stroke: null }),
    shape(FRACTIONAL, { fill: null, align, mitre: FRACTIONAL_BOX }),
  ];
  const seamed = { seams: align, oneNode: false } as const;

  return [
    one('rectangle', box(BOX), RECT),
    one('mitred rectangle', box(BOX, { stroke: line(mitre) }), RECT, { mitre: BOX }),
    one('fractional rectangle', box(FRACTIONAL_BOX, { stroke: line(mitre) }), FRACTIONAL, {
      mitre: FRACTIONAL_BOX,
    }),
    one(
      'rounded rectangle',
      box(BOX, { cornerRadii: [14, 14, 14, 14] }),
      rounded(20, 15, 60, 50, 14),
    ),
    one('rotated rectangle', box(BOX, { stroke: line(mitre), rotation: 0.4 }), RECT, {
      mitre: BOX,
      transform: ROTATED,
    }),
    one('ellipse', oval(line()), oval32),
    one('ring evenodd', path(RING, line({ width: 5 }), 'evenodd'), RING, {
      rule: 'evenodd',
      width: 5,
    }),
    one('ring nonzero', path(RING, line({ width: 5 })), RING, { width: 5 }),
    one('star nonzero', path(STAR, line({ width: 4 })), STAR, { width: 4 }),
    one('star evenodd', path(STAR, line({ width: 4 }), 'evenodd'), STAR, {
      rule: 'evenodd',
      width: 4,
    }),
    one(
      'dashes',
      box(BOX, { stroke: line({ dash: { pattern: [14, 20], phase: 0 } }) }),
      RECT,
      { dash: { pattern: [14, 20], phase: 0 } },
      false,
    ),
    one(
      'stroke wider than the shape',
      box(wide, { stroke: line({ width: 24 }) }),
      polygons(rectangle(...wide)),
      { width: 24 },
    ),
    one('no fill', oval(line(), null), oval32, { fill: null }, false),
    one(
      'gradient stroke',
      box(BOX, { stroke: line({ color: gradient(20, 60) }) }),
      RECT,
      { stroke: gradient(0, 100) },
      false,
    ),
    one('opacity 0.5', path(STAR, line({ width: 5 })), STAR, { width: 5 }, false, 0.5),
    fixture(
      'in a clipping frame',
      (run) => {
        const parent = run({
          type: 'createFrame',
          frame: { x: 30, y: 5, width: 60, height: 45 },
          fill: null,
          stroke: null,
        });
        run(box(BOX, { parent }));
        return parent;
      },
      [cut(shape(RECT, { align }), (x, y) => x >= 30 && x <= 90 && y >= 5 && y <= 50)],
    ),
    fixture(
      'in a mask',
      (run) => {
        const source = run(path(maskOutline, null));
        const masked = run(box(BOX));
        return run({ type: 'groupNodes', ids: [source, masked], kind: 'maskGroup' });
      },
      [cut(shape(RECT, { align }), (x, y) => winding(maskOutline.contours, x, y) !== 0)],
    ),
    fixture(
      'drop shadow',
      (run) => {
        const id = run(box(BOX));
        run({ type: 'addEffect', ids: [id], kind: 'dropShadow' });
        const patch = { radius: 0, offsetX: 9, offsetY: 7, color: BLUE };
        run({ type: 'setEffect', ids: [id], index: 0, patch });
        return id;
      },
      [shadow, shadowed],
      { margin: 2 },
    ),
    fixture(
      'two fills, fractional',
      (run) => {
        const id = run(box(FRACTIONAL_BOX, { stroke: line(mitre) }));
        run({ type: 'setStyle', ids: [id], style: { fills: [fill(BLUE), fill(RED)] } });
        return id;
      },
      [
        shape(FRACTIONAL, { fill: BLUE, stroke: null }),
        shape(FRACTIONAL, { stroke: null }),
        shape(FRACTIONAL, { fill: null, align, mitre: FRACTIONAL_BOX }),
      ],
      seamed,
    ),
    fixture(
      'frame border, fractional',
      (run) => {
        const parent = run({
          type: 'createFrame',
          frame: frameOf(FRACTIONAL_BOX),
          fill: RED,
          stroke: line(mitre),
        });
        run(
          box(content, {
            parent,
            fill: BLUE,
            stroke: null,
          }),
        );
        return parent;
      },
      bordered,
      seamed,
    ),
    fixture(
      'instance border, fractional',
      (run) => {
        const [x, y, width, height] = content;
        const source = [500, 500, FRACTIONAL_BOX[2], FRACTIONAL_BOX[3]] as const;
        const frame = run({
          type: 'createFrame',
          frame: frameOf(source),
          fill: RED,
          stroke: line(mitre),
        });
        run(
          box([500 + x - FRACTIONAL_BOX[0], 500 + y - FRACTIONAL_BOX[1], width, height], {
            parent: frame,
            fill: BLUE,
            stroke: null,
          }),
        );
        const symbol = run({ type: 'createSymbol', ids: [frame] });
        return run({ type: 'createInstance', symbol, frame: frameOf(FRACTIONAL_BOX) });
      },
      bordered,
      seamed,
    ),
    fixture(
      'curved, two fills',
      (run) => {
        const id = run(oval(line()));
        run({ type: 'setStyle', ids: [id], style: { fills: [fill(BLUE), fill(RED)] } });
        return id;
      },
      [
        shape(oval32, { fill: BLUE, stroke: null }),
        shape(oval32, { stroke: null }),
        shape(oval32, { fill: null, align }),
      ],
      { ...seamed, recorded: true },
    ),
  ];
}
