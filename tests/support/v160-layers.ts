import { createHash } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';

// V-160 contract (docs/plans/viz-v160-copy-as-css-contract.md): v8 documents for the tests of
// "Copy as CSS". The unit tests read the text made of them, the browser tests compare the elements
// it styles with the studio's own picture and layout.

type Values = Readonly<Record<string, unknown>>;
export type Nodes = Readonly<Record<string, Values & { type: string; children?: string[] }>>;

export const rgba = (r: number, g: number, b: number, a = 1) => ({ r, g, b, a });
export const RED = rgba(1, 0, 0);
export const GREEN = rgba(0, 1, 0);
export const BLUE = rgba(0, 0, 1);
export const BLACK = rgba(0, 0, 0);
export const WHITE = rgba(1, 1, 1);
export const GREY = rgba(0.8, 0.8, 0.8);

export const box = (x: number, y: number, width: number, height: number) => ({
  x,
  y,
  width,
  height,
});
export const fill = (paint: object, more: Values = {}) => ({
  paint,
  visible: true,
  opacity: 1,
  blendMode: 'normal',
  ...more,
});
export const stroke = (width: number, more: Values = {}) => ({
  color: BLACK,
  width,
  cap: 'butt',
  join: 'miter',
  miterLimit: 4,
  dash: null,
  ...more,
});
export const shadow = (more: Values = {}) => ({
  kind: 'dropShadow',
  visible: true,
  color: rgba(0, 0, 0, 0.5),
  offsetX: 4,
  offsetY: 6,
  radius: 12,
  ...more,
});
export const inner = (more: Values = {}) => shadow({ kind: 'innerShadow', ...more });
export const gradient = (
  kind: string,
  transform: readonly number[],
  stops: readonly (readonly [number, object])[] = [
    [0, RED],
    [1, BLUE],
  ],
  spread = 'pad',
) => ({ kind, transform, spread, stops: stops.map(([offset, color]) => ({ offset, color })) });

const STROKED = new Set([
  'rectangle',
  'ellipse',
  'frame',
  'symbol',
  'symbolSet',
  'path',
  'boolean',
]);
const CONTAINERS = new Set(['group', 'maskGroup', 'frame', 'symbol', 'symbolSet', 'instance']);

const layer = (type: string, frame: object, more: Values): Values & { type: string } => ({
  type,
  frame,
  rotation: 0,
  constraints: { horizontal: 'start', vertical: 'start' },
  opacity: 1,
  visible: true,
  effects: [],
  blendMode: CONTAINERS.has(type) ? 'passThrough' : 'normal',
  ...(STROKED.has(type) ? { fills: [], stroke: null } : {}),
  ...more,
});
export const rectangle = (frame: object, more: Values = {}) =>
  layer('rectangle', frame, { cornerRadii: [0, 0, 0, 0], ...more });
export const ellipse = (frame: object, more: Values = {}) => layer('ellipse', frame, more);
export const frameOf = (frame: object, children: string[], more: Values = {}) =>
  layer('frame', frame, { children, ...more });
export const container = (type: string, frame: object, children: string[], more: Values = {}) =>
  layer(type, frame, { children, ...more });
export const path = (frame: object, verbs: string, points: number[], more: Values = {}) => {
  const names: Record<string, string> = { M: 'move', L: 'line', C: 'cubic', Z: 'close' };
  const { fillRule = 'nonzero', ...rest } = more;
  return layer('path', frame, {
    path: { verbs: [...verbs].map((verb) => names[verb]), points, fillRule },
    ...rest,
  });
};
export const line = (frame: object, points: number[], more: Values = {}) =>
  layer('line', frame, {
    points,
    stroke: stroke(2),
    startArrow: 'none',
    endArrow: 'none',
    ...more,
  });
export const run = (text: string, more: Values = {}) => ({
  text,
  family: 'Inter',
  size: 16,
  color: BLACK,
  ...more,
});
export const text = (frame: object, runs: object[], more: Values = {}) =>
  layer('text', frame, {
    runs,
    sizing: 'fixed',
    align: 'left',
    letterSpacing: 0,
    lineHeight: 1.5,
    ...more,
  });
export const instance = (frame: object, symbol: string, more: Values = {}) =>
  layer('instance', frame, { symbol, textOverrides: {}, ...more });

/** A v8 document of `nodes`; those no other node holds are the page's, in their order. */
export function documentOf(nodes: Nodes, more: Values = {}) {
  const parents = new Map<string, string>();
  for (const [id, { children }] of Object.entries(nodes)) {
    for (const child of children ?? []) parents.set(child, id);
  }
  return {
    schemaVersion: 8,
    id: 'v160',
    pages: [
      {
        id: 'page-1',
        name: 'Page 1',
        children: Object.keys(nodes).filter((id) => !parents.has(id)),
      },
    ],
    nodes: Object.fromEntries(
      Object.entries(nodes).map(([id, node]) => [
        id,
        { id, name: id, parent: parents.get(id) ?? 'page-1', ...node },
      ]),
    ),
    ...more,
  };
}

/** A smooth opaque PNG, red growing to the right and blue downwards, as an entry of `images`. */
export function smoothImage(width: number, height: number) {
  const row = 1 + width * 3;
  const rows = Buffer.alloc(row * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = y * row + 1 + x * 3;
      rows[at] = Math.round((x / (width - 1)) * 255);
      rows[at + 2] = Math.round((y / (height - 1)) * 255);
    }
  }
  const chunk = (type: string, body: Buffer) => {
    const size = Buffer.alloc(4);
    size.writeUInt32BE(body.length);
    const data = Buffer.concat([Buffer.from(type, 'latin1'), body]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc32(data));
    return Buffer.concat([size, data, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const bytes = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  const key = createHash('sha256').update(bytes).digest('hex');
  const asset = { mimeType: 'image/png', width, height, data: bytes.toString('base64') };
  return { key, bytes, asset };
}
export const PICTURE = smoothImage(120, 80);
export const picture = (scaleMode: string, more: Values = {}) => ({
  kind: 'image',
  image: PICTURE.key,
  scaleMode,
  scale: 1,
  ...more,
});
export const IMAGES = { images: { [PICTURE.key]: PICTURE.asset } };

/** One layer to compare as drawn (V160-A4): `ids` are copied, the first is the picture's. */
export type DrawnCase = Readonly<{
  name: string;
  nodes: Nodes;
  ids: readonly string[];
  /** The greatest difference of a channel. */
  within: number;
}>;

const STAR = Array.from({ length: 5 }, (_, i) => {
  const angle = (i * 4 * Math.PI) / 5 - Math.PI / 2;
  return [0.5 + Math.cos(angle) / 2, 0.5 + Math.sin(angle) / 2];
}).flat();
const TURN = (degrees: number) => (degrees * Math.PI) / 180;
const WIDE = box(30, 30, 200, 80);

export function drawnCases(): DrawnCase[] {
  const cases: DrawnCase[] = [];
  const add = (name: string, node: Values & { type: string }, within = 3) =>
    cases.push({ name, nodes: { a: node }, ids: ['a'], within });
  const filled = (name: string, paint: object, more: Values = {}, frame = WIDE) =>
    add(name, rectangle(frame, { fills: [fill(paint)], ...more }));
  filled('solid', RED);
  add('half-transparent', rectangle(WIDE, { fills: [fill(rgba(1, 0, 0, 0.6), { opacity: 0.5 })] }));
  add(
    'two fills',
    rectangle(WIDE, {
      fills: [fill(gradient('linear', [1, 0, 0, 1, 0, 0])), fill(GREEN, { opacity: 0.4 })],
    }),
  );
  add(
    'multiply over an opaque fill',
    rectangle(WIDE, {
      fills: [fill(rgba(0.9, 0.6, 0.3)), fill(rgba(0.5, 0.8, 0.9), { blendMode: 'multiply' })],
    }),
  );
  filled('opacity', BLUE, { opacity: 0.35 });
  // Gradients in a wide box: turned, squashed, short of the edges, and with first and last stops
  // inside 0 to 1.
  const mid = [
    [0.2, RED],
    [0.6, GREEN],
    [0.8, BLUE],
  ] as const;
  const slanted = [0.5, 0.6, -0.3, 0.4, 0.2, 0.1];
  for (const spread of ['pad', 'repeat', 'reflect']) {
    filled(`linear ${spread}`, gradient('linear', slanted, mid, spread));
    filled(`radial ${spread}`, gradient('radial', [0.25, 0, 0, 0.4, 0.4, 0.5], mid, spread));
  }
  const square = box(30, 30, 120, 120);
  const turned = [0.3, 0.4, -0.4, 0.3, 0.5, 0.4];
  filled('angular', gradient('angular', turned, mid), {}, square);
  filled('angular mirrored', gradient('angular', [0.3, 0.4, 0.4, -0.3, 0.5, 0.4], mid), {}, square);
  for (const mode of ['fill', 'fit', 'stretch', 'tile']) {
    filled(`image ${mode}`, picture(mode));
  }
  filled('image cropped', picture('fill', { crop: { x: 0.7, y: 0.4, zoom: 1.5 } }));
  add(
    'star',
    path(box(30, 30, 140, 120), 'MLLLLZ', STAR, {
      fills: [fill(gradient('linear', [1, 0, 0, 1, 0, 0]))],
    }),
  );
  add(
    'even-odd star',
    path(box(30, 30, 140, 120), 'MLLLLZ', STAR, { fills: [fill(BLUE)], fillRule: 'evenodd' }),
  );
  add('ellipse', ellipse(WIDE, { fills: [fill(GREEN)], stroke: stroke(10, { align: 'inside' }) }));
  filled('four radii', RED, { cornerRadii: [40, 10, 0, 90] });
  for (const align of ['inside', undefined, 'outside']) {
    filled(`stroke ${align ?? 'centred'}`, GREEN, {
      cornerRadii: [20, 20, 20, 20],
      stroke: stroke(12, align === undefined ? {} : { align }),
    });
  }
  // V-167 (docs/plans/viz-v167-stroke-sides-contract.md, X2): the fills keep their place in the box.
  const sided = stroke(12, { align: 'inside', sides: { top: 20, right: 6, bottom: 0 } });
  filled('sided stroke, gradient', gradient('linear', [1, 0, 0, 1, 0, 0]), { stroke: sided });
  filled('sided stroke, image', picture('fill'), {
    cornerRadii: [30, 30, 30, 30],
    stroke: sided,
  });
  add('turned', rectangle(WIDE, { fills: [fill(GREEN)], rotation: TURN(30) }));
  add(
    'turned line with round ends',
    line(box(40, 40, 160, 90), [0, 1, 1, 0], {
      stroke: stroke(14, { cap: 'round', color: BLUE }),
      rotation: TURN(20),
    }),
  );
  cases.push({
    name: 'frame with a stroke and content clear of it',
    nodes: {
      a: frameOf(WIDE, ['b', 'c'], {
        fills: [fill(GREY)],
        stroke: stroke(8, { align: 'inside' }),
        cornerRadii: [16, 16, 16, 16],
      }),
      b: rectangle(box(20, 20, 60, 30), { fills: [fill(RED)] }),
      c: ellipse(box(60, 30, 90, 30), { fills: [fill(BLUE)] }),
    },
    ids: ['a', 'b', 'c'],
    within: 3,
  });
  const round = { cornerRadii: [16, 16, 16, 16] };
  const shaded = (name: string, effects: object[], more: Values = {}) =>
    add(name, rectangle(WIDE, { fills: [fill(GREY)], effects, ...round, ...more }), 8);
  shaded('drop shadow', [shadow()]);
  shaded('drop shadow with a spread', [shadow({ spread: 6 })]);
  shaded('inner shadow', [inner()]);
  shaded('inner shadow with a spread', [inner({ spread: 5 })]);
  shaded('drop shadow of a half-transparent fill', [shadow()], {
    fills: [fill(rgba(0.2, 0.4, 0.9, 0.5))],
  });
  shaded('drop shadow of a stroked box', [shadow()], { stroke: stroke(8, { align: 'outside' }) });
  shaded('spread and an outside stroke', [shadow({ spread: 6 })], {
    stroke: stroke(8, { align: 'outside' }),
  });
  shaded('two shadows that overlap', [
    shadow({ color: RED, offsetX: 20, offsetY: 20, radius: 0 }),
    shadow({ color: BLUE, offsetX: 30, offsetY: 30, radius: 6 }),
  ]);
  shaded(
    'two filters that overlap',
    [
      shadow({ color: RED, offsetX: 0, offsetY: 90, radius: 4 }),
      shadow({ color: BLUE, offsetX: 20, offsetY: 100, radius: 4 }),
    ],
    { fills: [fill(rgba(0.2, 0.4, 0.9, 0.5))], frame: box(30, 30, 200, 60) },
  );
  shaded('layer blur', [{ kind: 'layerBlur', visible: true, radius: 10 }]);
  return cases;
}

/** One auto-layout frame to compare as laid out (V160-A5); `layouts` are its gaps, by frame. */
export type LaidOutCase = Readonly<{
  name: string;
  nodes: Nodes;
  layouts: Readonly<Record<string, number>>;
}>;

export const layout = (more: Values = {}) => ({
  autoLayout: {
    direction: 'horizontal',
    gap: 10,
    padding: [0, 0, 0, 0],
    primaryAlign: 'start',
    counterAlign: 'start',
    ...more,
  },
});
export const sizing = (horizontal: string, vertical = 'fixed') => ({
  layoutSizing: { horizontal, vertical },
});

export function laidOutCases(): LaidOutCase[] {
  const item = (width: number, height: number, more: Values = {}) =>
    rectangle(box(0, 0, width, height), { fills: [fill(RED)], ...more });
  const one = (
    name: string,
    root: Values & { type: string },
    children: Nodes,
    more: Nodes = {},
  ) => ({
    name,
    nodes: { root: { ...root, children: Object.keys(children) }, ...children, ...more },
    layouts: { root: (root.autoLayout as { gap: number }).gap },
  });
  const root = (width: number, height: number, ...parts: Values[]) =>
    frameOf(box(20, 20, width, height), [], Object.assign({}, ...parts) as Values);
  const three = { a: item(50, 30), b: item(70, 50), c: item(40, 20) };
  const pad = { padding: [8, 12, 16, 20] };
  return [
    one('row', root(400, 100, layout({ ...pad, counterAlign: 'center' })), three),
    one(
      'column at the end',
      root(
        200,
        300,
        layout({ ...pad, direction: 'vertical', primaryAlign: 'end', counterAlign: 'end' }),
      ),
      three,
    ),
    one(
      'wrap',
      root(180, 300, layout({ ...pad, wrap: true, counterGap: 24, counterAlign: 'center' })),
      { ...three, d: item(60, 40), e: item(30, 30) },
    ),
    one(
      'wrap with space between',
      root(310, 200, layout({ gap: 20, wrap: true, primaryAlign: 'spaceBetween' })),
      { a: item(100, 30), b: item(100, 30), c: item(100, 30) },
    ),
    one('space between', root(400, 100, layout({ ...pad, primaryAlign: 'spaceBetween' })), three),
    one('fills', root(400, 100, layout(pad)), {
      a: item(50, 30, sizing('fill', 'fill')),
      b: item(70, 50),
      c: item(40, 20, { ...sizing('fill'), layoutLimits: { maxWidth: 60 } }),
      d: item(40, 20, sizing('fill')),
    }),
    {
      ...one(
        'fills with different paddings',
        root(400, 100, layout({ gap: 0 })),
        {
          a: frameOf(box(0, 0, 90, 40), ['x'], {
            ...layout({ padding: [0, 40, 0, 40] }),
            ...sizing('fill'),
          }),
          b: item(50, 40, sizing('fill')),
        },
        { x: item(10, 10) },
      ),
      layouts: { a: 10, root: 0 },
    },
    one(
      'a maximum on a centred fill',
      root(300, 200, layout({ direction: 'vertical', counterAlign: 'center' })),
      {
        a: item(50, 30, { ...sizing('fill'), layoutLimits: { maxWidth: 100 } }),
        b: item(50, 30, sizing('fill')),
      },
    ),
    one('hug', root(400, 100, layout(pad), sizing('hug', 'hug')), three),
    ...['horizontal', 'vertical'].map((direction) =>
      one(
        `space between that hugs, ${direction}`,
        root(
          400,
          400,
          layout({ ...pad, direction, primaryAlign: 'spaceBetween' }),
          sizing('hug', 'hug'),
        ),
        three,
      ),
    ),
    one(
      'space between beside a fill with a maximum',
      root(400, 60, layout({ primaryAlign: 'spaceBetween' })),
      {
        a: item(50, 30),
        b: item(50, 30, { ...sizing('fill'), layoutLimits: { maxWidth: 100 } }),
      },
    ),
    ...['center', 'end'].map((counterAlign) =>
      one(
        `a minimum above the room, ${counterAlign}`,
        root(300, 146, layout({ padding: [3, 0, 12, 0], counterAlign })),
        {
          a: item(50, 30, { ...sizing('fixed', 'fill'), layoutLimits: { minHeight: 244 } }),
          b: item(50, 30),
        },
      ),
    ),
    one('more fills than room', root(156, 60, layout({ padding: [0, 15, 0, 2] })), {
      a: item(20, 20, sizing('fill')),
      b: item(20, 20, sizing('fill')),
      c: item(100, 20),
      d: item(30, 20),
    }),
    one(
      'a wrapping row with small shares',
      root(156, 90, layout({ padding: [0, 15, 0, 2], wrap: true })),
      {
        a: item(20, 20, sizing('fill')),
        b: item(20, 20, sizing('fill')),
        c: item(79, 20),
        d: item(20, 20, sizing('fill')),
        e: item(20, 20),
      },
    ),
    one(
      'a wrapping row that hugs',
      root(200, 200, layout({ wrap: true }), sizing('hug', 'hug'), {
        layoutLimits: { maxWidth: 200 },
      }),
      { a: item(80, 30), b: item(80, 30), c: item(80, 30) },
    ),
    one(
      'a line as divider',
      root(200, 200, layout({ direction: 'vertical', padding: [10, 10, 10, 10] })),
      {
        a: item(50, 30),
        l: line(box(0, 0, 180, 0), [0, 0, 1, 0], { stroke: stroke(4) }),
        c: item(40, 20),
      },
    ),
    // V-169: a baseline row, the room of the strokes and the first layer on top.
    {
      ...one(
        'a baseline row with room for its border, the first on top',
        root(
          300,
          120,
          layout({
            ...{ ...pad, wrap: true, counterAlign: 'baseline' },
            ...{ strokesInLayout: true, firstOnTop: true },
          }),
          { stroke: stroke(4, { align: 'inside', sides: { left: 10, bottom: 0 } }) },
        ),
        {
          a: item(50, 30),
          n: frameOf(box(0, 0, 60, 40), ['x', 'y'], {
            ...layout({ padding: [6, 0, 4, 0], counterAlign: 'baseline' }),
          }),
          c: item(40, 50),
          d: item(30, 10, sizing('fixed', 'fill')),
          e: item(130, 20),
        },
        { x: item(20, 24), y: item(20, 8) },
      ),
      layouts: { n: 10, root: 10 },
    },
    one('an absolute child under a text', root(300, 80, layout(pad)), {
      a: item(280, 60, { frame: box(10, 10, 280, 60), layoutPosition: 'absolute' }),
      t: text(box(0, 0, 100, 24), [run('Button')]),
    }),
  ];
}

/** Layers of the kinds and options the other cases leave out, for V160-A3. */
export function otherLayers(): Readonly<{ nodes: Nodes; more: Values }> {
  const TRIANGLE = [0, 0, 1, 0, 0, 1];
  const values = (value: unknown) => ({ m: value });
  const ref = (variable: string) => ({ variable });
  const blurs = [
    { kind: 'layerBlur', visible: true, radius: 10 },
    { kind: 'backgroundBlur', visible: true, radius: 10 },
  ];
  const nodes: Nodes = {
    '1 버튼 / हिन्दी': rectangle(WIDE, {
      fills: [fill(RED)],
      stroke: stroke(8, { dash: { pattern: [4, 4], phase: 0 } }),
      cornerRadii: [8, 8, 8, 8],
      effects: blurs,
      blendMode: 'softLight',
      bindings: { fill: ref('ink'), strokeWidth: ref('n'), cornerRadius: ref('n') },
    }),
    diamond: rectangle(WIDE, { fills: [fill(gradient('diamond', [0.5, 0, 0, 0.5, 0.5, 0.5]))] }),
    hidden: rectangle(WIDE, { visible: false }),
    styled: text(
      WIDE,
      [
        run('Words', {
          family: 'A "quoted" \\ family',
          weight: 700,
          italic: true,
          underline: true,
          strikethrough: true,
          case: 'title',
          color: gradient('linear', [1, 0, 0, 1, 0, 0]),
        }),
      ],
      { align: 'right', letterSpacing: -0.02, verticalAlign: 'middle' },
    ),
    lower: text(WIDE, [run('Words', { case: 'lower', family: 'monospace' })], {
      sizing: 'autoWidth',
      align: 'center',
    }),
    cut: text(WIDE, [run('Words', { case: 'upper' })], { truncate: true, maxLines: 2 }),
    group: container('group', WIDE, ['union', 'path'], {
      blendMode: 'normal',
      opacity: 0.5,
      effects: [shadow()],
    }),
    union: container('boolean', WIDE, ['one', 'two'], {
      op: 'union',
      blendMode: 'normal',
      fills: [fill(RED)],
    }),
    one: rectangle(box(0, 0, 100, 80), { fills: [fill(RED)] }),
    two: ellipse(box(80, 0, 120, 80), { fills: [fill(RED)] }),
    path: path(WIDE, 'MLLZ', TRIANGLE, { fills: [fill(RED)] }),
    source: container('symbol', WIDE, ['label'], {
      fills: [fill(RED)],
      ...layout({ direction: 'vertical', padding: [1, 2, 3, 4] }),
      ...sizing('hug', 'hug'),
      layoutLimits: { minWidth: 10, maxWidth: 900, minHeight: 10, maxHeight: 900 },
    }),
    label: text(box(4, 1, 50, 24), [run('Go')], { sizing: 'autoWidth' }),
    use: instance(box(0, 300, 56, 28), 'source'),
  };
  const item = (id: string, type: string, value: unknown) => ({
    id,
    name: `${id} / 색 */`,
    type,
    values: values(value),
  });
  const variables = {
    modes: [{ id: 'm', name: 'Mode' }],
    mode: 'm',
    items: [item('ink', 'color', RED), item('n', 'number', 8)],
  };
  return { nodes, more: { variables } };
}
