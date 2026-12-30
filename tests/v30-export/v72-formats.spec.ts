import { inflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import type { Arrow, Command, ImageAssetInput, SceneBlendMode } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import { MIXED } from '../support/v134-adjust.js';
import { readZip } from '../support/v72-zip.js';
import {
  addEffects,
  BLACK,
  board,
  BOARD,
  exportFile,
  GLASS,
  edges,
  matchesSvg,
  ok,
  opacity,
  openStudio,
  pixels,
  png,
  rectangle,
  RED,
  save,
  SHADE,
  TEAL,
  WHITE,
  type EffectInput,
  type Frame,
  type Rgb,
} from './support.js';

// V-72 contract (docs/plans/viz-v72-export-formats-contract.md) in the browser: JPEG against PNG
// (A01), PDFs and the PNGs that tooling/compare-export-pdf.py compares them with (A03, written
// under V72_OUTPUT_DIR), a batch in one ZIP or PDF (A04), background blur in SVG (A06) and the
// panel (A07). Runs in playwright.v30-export.config.ts.

const DIRECTORY = process.env.V72_OUTPUT_DIR;
const BLUE = { r: 0.1, g: 0.2, b: 0.9, a: 1 };
const GOLD = { r: 1, g: 0.8, b: 0.1, a: 1 };

test.beforeEach(({ page }) => openStudio(page));

type Gradient = Readonly<{
  kind: 'linear' | 'radial' | 'angular' | 'diamond';
  transform: readonly [number, number, number, number, number, number];
  stops: readonly Readonly<{ offset: number; color: Rgb }>[];
  spread: 'pad' | 'reflect' | 'repeat';
}>;
const gradient = (
  kind: Gradient['kind'],
  transform: Gradient['transform'],
  stops: readonly (readonly [number, Rgb])[],
  spread: Gradient['spread'] = 'pad',
): Gradient => ({
  kind,
  transform,
  stops: stops.map(([offset, color]) => ({ offset, color })),
  spread,
});

const RAMP = [
  [0, RED],
  [0.4, BLUE],
  [1, GOLD],
] as const;

const style = (page: Page, id: string, value: object) =>
  ok(page, { type: 'setStyle', ids: [id], style: value });
const stroke = (color: Rgb | Gradient, width: number, extra: object = {}) => ({
  color,
  width,
  cap: 'butt',
  join: 'miter',
  miterLimit: 4,
  dash: null,
  ...extra,
});
const text = (
  page: Page,
  parent: string,
  frame: Frame,
  content: string,
  size: number,
  extra: object = {},
) =>
  ok(page, {
    type: 'createText',
    frame,
    runs: [{ text: content, family: 'Noto Sans KR', size, color: BLACK, ...extra }],
    parent,
  });
const blend = (page: Page, id: string, mode: SceneBlendMode) =>
  ok(page, { type: 'setNodeProps', id, props: { blendMode: mode } });
const blur = (radius: number): EffectInput => ({ kind: 'backgroundBlur', radius });
const drop = (radius: number, offsetX: number, offsetY: number): EffectInput => ({
  kind: 'dropShadow',
  radius,
  offsetX,
  offsetY,
  color: SHADE,
});

/** An image of `width` × `height` drawn in the page by `kind`, as a command input. */
async function asset(
  page: Page,
  kind: 'small' | 'photo' | 'lossless' | 'alpha' | 'tile',
): Promise<ImageAssetInput> {
  const [width, height] = {
    small: [20, 15],
    photo: [160, 120],
    lossless: [160, 120],
    alpha: [160, 120],
    tile: [16, 16],
  }[kind] as [number, number];
  const mimeType = kind === 'photo' ? 'image/jpeg' : 'image/png';
  const data = await page.evaluate(
    ([what, w, h, type]) => {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const context = canvas.getContext('2d')!;
      const box = (color: string, ...rect: [number, number, number, number]) => {
        context.fillStyle = color;
        context.fillRect(...rect);
      };
      if (what === 'tile') {
        box('#f0e0a0', 0, 0, 16, 16);
        box('#205080', 0, 0, 8, 4);
      } else {
        // Different in each corner, so a flipped or turned image shows.
        context.scale(w / 80, h / 60);
        const ramp = context.createLinearGradient(0, 0, 80, 60);
        ramp.addColorStop(0, '#e03020');
        ramp.addColorStop(1, what === 'alpha' ? 'rgba(20, 60, 220, 0)' : '#103cdc');
        context.fillStyle = ramp;
        context.fillRect(0, 0, 80, 60);
        box('#10c040', 50, 5, 25, 15);
      }
      return canvas.toDataURL(type, 0.95).split(',')[1]!;
    },
    [kind, width, height, mimeType] as const,
  );
  const key = createHash('sha256').update(Buffer.from(data, 'base64')).digest('hex');
  return { key, mimeType, width, height, data };
}

/** Black and white stripes over the board, `width` wide each. */
async function stripes(page: Page, root: string, width = 20) {
  for (let x = 0; x < BOARD.width; x += width) {
    const color = (x / width) % 2 === 0 ? BLACK : WHITE;
    await rectangle(page, root, { x, y: 0, width, height: BOARD.height }, color);
  }
}

const SHAPE: Frame = { x: 20, y: 20, width: 120, height: 80 };

/** Two images, one of them turned, a text with a shadow and an instance, each flipped (V-67). */
async function flippedContent(page: Page, root: string) {
  const photo = await rectangle(page, root, { x: 10, y: 10, width: 80, height: 50 }, WHITE);
  const turned = await rectangle(page, root, { x: 110, y: 20, width: 70, height: 50 }, WHITE, 0.3);
  await ok(page, {
    type: 'setImageFill',
    ids: [photo, turned],
    asset: await asset(page, 'photo'),
    scaleMode: 'stretch',
  });
  const word = await text(page, root, { x: 5, y: 80, width: 110, height: 70 }, 'F가', 50);
  await addEffects(page, word, [drop(4, 8, 0)]);
  await ok(page, { type: 'flipNodes', ids: [photo], axis: 'horizontal' });
  await ok(page, { type: 'flipNodes', ids: [turned], axis: 'vertical' });
  await ok(page, { type: 'flipNodes', ids: [word], axis: 'horizontal' });
  // A symbol beside the board, different in each corner, and its instance.
  const symbol = await ok(page, {
    type: 'createFrame',
    frame: { x: 0, y: 400, width: 70, height: 60 },
    fill: GOLD,
    stroke: null,
  });
  const ramp = await rectangle(page, symbol, { x: 0, y: 400, width: 40, height: 30 }, RED);
  await style(page, ramp, {
    fill: gradient(
      'linear',
      [1, 0, 0, 1, 0, 0],
      [
        [0, BLUE],
        [1, TEAL],
      ],
    ),
  });
  await text(page, symbol, { x: 30, y: 430, width: 40, height: 30 }, 'R', 22);
  await ok(page, { type: 'createSymbol', ids: [symbol] });
  const instance = await ok(page, {
    type: 'createInstance',
    symbol,
    frame: { x: 120, y: 90, width: 70, height: 60 },
  });
  await ok(page, { type: 'moveNodes', ids: [instance], parent: root, index: 3 });
  await addEffects(page, instance, [drop(4, 4, 4)]);
  await ok(page, { type: 'flipNodes', ids: [instance], axis: 'horizontal' });
}

/** Two cropped pictures, a turned and mirrored rectangle's and an ellipse's (V-83). */
async function croppedImages(page: Page, root: string, kind: 'photo' | 'lossless' = 'photo') {
  const turned = await rectangle(page, root, { x: 15, y: 20, width: 90, height: 40 }, WHITE, 0.3);
  const round = await ok(page, {
    type: 'createEllipse',
    frame: { x: 110, y: 70, width: 80, height: 80 },
    parent: root,
  });
  await ok(page, {
    type: 'setImageFill',
    ids: [turned, round],
    asset: await asset(page, kind),
  });
  await ok(page, { type: 'setImagePaint', ids: [turned], crop: { x: 0.8, y: 0.1, zoom: 1.5 } });
  await ok(page, { type: 'setImagePaint', ids: [round], crop: { x: 0.9, zoom: 2 } });
  await ok(page, { type: 'flipNodes', ids: [turned], axis: 'horizontal' });
}

/**
 * Adjusted images of a PNG, a JPEG and a half-transparent PNG, and a pattern (V-134). None is
 * turned: this scene is for the colours, and PDFium places a turned image up to half a pixel off.
 * The JPEG gets values that bring its colours together: the PDF writes it as a JPEG again (V72-P2),
 * whose colour has half the resolution, and with M3 that alone is 26/255 next to an edge.
 */
async function adjustedImages(page: Page, root: string) {
  const place = async (
    frame: Frame,
    kind: Parameters<typeof asset>[1],
    scaleMode: string,
    adjust: object,
  ) => {
    const id = await rectangle(page, root, frame, WHITE);
    const value = await asset(page, kind);
    await ok(page, { type: 'setImageFill', ids: [id], asset: value, scaleMode } as Command);
    await ok(page, { type: 'setImagePaint', ids: [id], adjust });
  };
  await place({ x: 10, y: 5, width: 80, height: 60 }, 'lossless', 'stretch', MIXED.M3);
  await place({ x: 110, y: 15, width: 80, height: 60 }, 'photo', 'fill', {
    exposure: -0.5,
    saturation: -0.4,
  });
  await place({ x: 10, y: 75, width: 80, height: 80 }, 'alpha', 'fit', MIXED.M2);
  await place({ x: 110, y: 95, width: 80, height: 55 }, 'tile', 'tile', MIXED.M2);
}

/** A turned rectangle with a fading stroke inside its edge (V-71). */
async function insideStroke(page: Page, root: string): Promise<string> {
  const id = await rectangle(page, root, { x: 20, y: 20, width: 70, height: 50 }, GOLD, 0.2);
  const fade = gradient(
    'linear',
    [1, 0, 0, 1, 0, 0],
    [
      [0, BLUE],
      [1, { ...TEAL, a: 0.2 }],
    ],
  );
  await style(page, id, { stroke: stroke(fade, 10, { align: 'inside' }) });
  return id;
}

/** Closed shapes whose last dash ends where the first one starts, by cap, join and position. */
async function dashedCorners(page: Page, root: string): Promise<void> {
  const dashed = (pattern: readonly number[], phase: number, extra: object = {}) =>
    stroke({ ...BLUE, a: 0.5 }, 8, { dash: { pattern, phase }, ...extra });
  // Each box is 150 units around. No dash has a leg past a corner shorter than half the drawn
  // width, where PDFium leaves a nick inside any corner.
  const boxes = [
    dashed([20, 13], 0),
    dashed([20, 20], 10, { join: 'round' }),
    dashed([18, 18], 5, { cap: 'round', join: 'round' }),
    dashed([30, 20], 15, { align: 'inside', color: RED }),
    dashed([30, 20], 15, { align: 'outside' }),
    // A gap at the start: the last dash ends there with its own cap.
    dashed([20, 20], 20),
  ];
  for (const [index, value] of boxes.entries()) {
    const frame = { x: 15 + 65 * (index % 3), y: 12 + 52 * Math.floor(index / 3) };
    const id = await rectangle(page, root, { ...frame, width: 45, height: 30 }, GOLD);
    await style(page, id, { stroke: value, ...(index === 4 ? {} : { fill: null }) });
  }
  const sharp = await ok(page, {
    type: 'createPath',
    verbs: ['move', 'line', 'line', 'close'],
    points: [55, 110, 90, 145, 20, 145],
    fill: null,
    parent: root,
  });
  await style(page, sharp, { stroke: dashed([20, 9], 14, { cap: 'square', width: 5 }) });
  const oval = await ok(page, {
    type: 'createEllipse',
    frame: { x: 120, y: 112, width: 60, height: 32 },
    fill: null,
    parent: root,
  });
  await style(page, oval, { stroke: dashed([20, 9], 12) });
}

/** V-89: a last dash that ends exactly at the start, where the first one begins. */
async function dashedEnds(page: Page, root: string): Promise<void> {
  const half = { ...BLUE, a: 0.5 };
  const shapes = [
    // 200 units around, 6 × 30 + 20.
    stroke(half, 12, { dash: { pattern: [20, 10], phase: 0 } }),
    stroke(half, 12, { dash: { pattern: [40, 40], phase: 0 }, join: 'bevel' }),
    // A butt dash without length draws nothing.
    stroke(half, 12, { dash: { pattern: [20, 10, 0, 10], phase: 10 } }),
  ];
  for (const [index, value] of shapes.entries()) {
    const at = { x: 20 + 90 * (index % 2), y: 20 + 75 * Math.floor(index / 2) };
    const id = await rectangle(page, root, { ...at, width: 60, height: 40 }, GOLD);
    await style(page, id, { stroke: value, fill: null });
  }
}

/** V-89: a first segment shorter than the stroke is wide, which the first dash goes past. */
async function dashedShortStart(page: Page, root: string): Promise<void> {
  const half = { ...BLUE, a: 0.5 };
  for (const [index, extra] of [
    { cap: 'round', join: 'bevel' },
    { cap: 'square', join: 'round' },
  ].entries()) {
    const x = 20 + 90 * index;
    const id = await ok(page, {
      type: 'createPath',
      verbs: ['move', 'line', 'line', 'line', 'line', 'line', 'close'],
      points: [x, 50, x + 9, 50, x + 9, 130, x + 70, 130, x + 70, 20, x, 20],
      fill: null,
      parent: root,
    });
    await style(page, id, {
      stroke: stroke(half, 16, { dash: { pattern: [40, 32], phase: 10 }, ...extra }),
    });
  }
}

/** V133-A09: one gradient as a fill, a stroke and the colour of a text. */
const everyPaint = (kind: 'angular' | 'diamond') => async (page: Page, root: string) => {
  const paint = gradient(
    kind,
    [0.4, 0.15, -0.2, 0.4, 0.5, 0.5],
    [
      [0.1, BLUE],
      [0.5, GOLD],
      [0.9, TEAL],
    ],
  );
  const filled = await rectangle(page, root, { x: 10, y: 10, width: 80, height: 60 }, RED);
  await style(page, filled, { fill: paint });
  const line = await rectangle(page, root, { x: 115, y: 20, width: 65, height: 40 }, RED, 0.2);
  await style(page, line, { fill: null, stroke: stroke(paint, 14) });
  await text(page, root, { x: 10, y: 80, width: 180, height: 75 }, 'HEM', 60, { color: paint });
};

/** V72-A03's scenes, each drawn into a 200 × 160 board without a fill. */
const SCENES: Readonly<Record<string, (page: Page, root: string) => Promise<unknown>>> = {
  'adjusted-images': adjustedImages,
  'cropped-images': croppedImages,
  'flipped-content': flippedContent,
  'gradients-angular': everyPaint('angular'),
  'gradients-diamond': everyPaint('diamond'),
  'gradients-linear': async (page, root) => {
    const pad = await rectangle(page, root, { x: 10, y: 10, width: 180, height: 40 }, RED);
    await style(page, pad, {
      fill: gradient(
        'linear',
        [0.6, 0.2, -0.2, 0.6, 0.2, 0],
        [
          [0.1, BLUE],
          [0.5, GOLD],
          [1, TEAL],
        ],
      ),
    });
    const alpha = await rectangle(page, root, { x: 10, y: 60, width: 180, height: 40 }, RED);
    await style(page, alpha, {
      fill: gradient(
        'linear',
        [1, 0, 0, 1, 0, 0],
        [
          [0, BLUE],
          [1, { ...BLUE, a: 0 }],
        ],
      ),
    });
    const repeat = await rectangle(page, root, { x: 10, y: 110, width: 180, height: 40 }, RED);
    await style(page, repeat, {
      fill: gradient(
        'linear',
        [0.1, 0, 0, 1, 0, 0],
        [
          [0, BLUE],
          [1, GOLD],
        ],
        'repeat',
      ),
    });
  },
  'gradient-hard-stop': async (page, root) => {
    const id = await rectangle(page, root, { x: 10, y: 10, width: 180, height: 100 }, RED);
    await style(page, id, {
      fill: gradient(
        'linear',
        [0.6, 0.2, -0.2, 0.6, 0.2, 0],
        [
          [0.1, BLUE],
          [0.5, GOLD],
          [0.5, RED],
          [1, TEAL],
        ],
      ),
    });
  },
  'gradients-radial-stroke': async (page, root) => {
    const radial = await rectangle(page, root, { x: 10, y: 10, width: 80, height: 60 }, RED);
    await style(page, radial, {
      fill: gradient(
        'radial',
        [0.5, 0, 0, 0.5, 0.5, 0.5],
        [
          [0, GOLD],
          [1, BLUE],
        ],
      ),
    });
    const outline = await rectangle(page, root, { x: 110, y: 20, width: 70, height: 50 }, WHITE);
    await style(page, outline, {
      stroke: stroke(
        gradient(
          'linear',
          [1, 0, 0, 1, 0, 0],
          [
            [0, RED],
            [1, BLUE],
          ],
        ),
        12,
      ),
    });
    const moved = await ok(page, {
      type: 'createFrame',
      frame: { x: 40, y: 90, width: 120, height: 50 },
      fill: null,
      stroke: null,
      parent: root,
    });
    const inside = await rectangle(page, moved, { x: 50, y: 100, width: 100, height: 30 }, RED);
    await style(page, inside, {
      fill: gradient(
        'linear',
        [1, 0, 0, 1, 0, 0],
        [
          [0, BLACK],
          [1, TEAL],
        ],
      ),
    });
    await opacity(page, moved, 0.5);
  },
  strokes: async (page, root) => {
    const dashed = await ok(page, {
      type: 'createPath',
      verbs: ['move', 'line', 'cubic'],
      points: [20, 30, 100, 30, 180, 30, 180, 120, 100, 120],
      fill: null,
      parent: root,
    });
    await style(page, dashed, {
      stroke: stroke(BLACK, 6, { cap: 'round', dash: { pattern: [14, 10], phase: 5 } }),
    });
    const thin = await rectangle(page, root, { x: 20, y: 60, width: 60, height: 80 }, WHITE, 0.4);
    await style(page, thin, { fill: null, stroke: stroke(BLACK, 1) });
    const sharp = await ok(page, {
      type: 'createPath',
      verbs: ['move', 'line', 'line'],
      points: [110, 140, 130, 60, 150, 140],
      fill: null,
      parent: root,
    });
    await style(page, sharp, { stroke: stroke(RED, 5, { miterLimit: 10 }) });
  },
  // V-89: the dashes that meet at a closed outline's start are one.
  'dashed-corners': dashedCorners,
  'dashed-ends': dashedEnds,
  'dashed-short-start': dashedShortStart,
  // V-71 (docs/plans/viz-v71-stroke-position-contract.md): strokes inside and outside the edge.
  'aligned-strokes': async (page, root) => {
    const inside = await insideStroke(page, root);
    await style(page, inside, { fill: null });
    const outside = await rectangle(
      page,
      root,
      { x: 120, y: 25, width: 50, height: 35 },
      GOLD,
      0.3,
    );
    await style(page, outside, { stroke: stroke(BLUE, 9, { align: 'outside' }) });
    const nested = (points: readonly number[], fillRule: 'evenodd' | 'nonzero') =>
      ok(page, {
        type: 'createPath',
        verbs: ['move', 'line', 'line', 'line', 'close', 'move', 'line', 'line', 'line', 'close'],
        points,
        fillRule,
        fill: null,
        parent: root,
      });
    const ring = await nested(
      [20, 95, 90, 95, 90, 145, 20, 145, 40, 110, 70, 110, 70, 130, 40, 130],
      'evenodd',
    );
    await style(page, ring, { stroke: stroke({ ...RED, a: 0.5 }, 6, { align: 'outside' }) });
    // With `nonzero` the inner square is part of the shape, so its edge has no outside.
    const solid = await nested(
      [120, 95, 180, 95, 180, 140, 120, 140, 135, 105, 165, 105, 165, 125, 135, 125],
      'nonzero',
    );
    const fade = gradient(
      'linear',
      [1, 0, 0, 1, 0, 0],
      [
        [0, { ...BLACK, a: 0.2 }],
        [1, BLACK],
      ],
    );
    await style(page, solid, { stroke: stroke(fade, 8, { align: 'outside' }) });
  },
  'inside-stroke-over-fill': insideStroke,
  // V-86 (docs/plans/viz-v86-multiple-strokes-contract.md): three strokes on a layer.
  'multiple-strokes': async (page, root) => {
    const strokes = [
      stroke(BLUE, 14),
      stroke({ ...GOLD, a: 0.5 }, 5, { align: 'inside' }),
      stroke(RED, 3, { align: 'outside' }),
    ];
    const box = await rectangle(page, root, { x: 25, y: 25, width: 60, height: 40 }, TEAL, 0.3);
    const oval = await ok(page, {
      type: 'createEllipse',
      frame: { x: 115, y: 20, width: 65, height: 50 },
      fill: null,
      parent: root,
    });
    const line = await ok(page, {
      type: 'createLine',
      start: { x: 25, y: 120 },
      end: { x: 90, y: 100 },
      parent: root,
    });
    for (const id of [box, oval, line]) await style(page, id, { strokes });
    const card = await ok(page, {
      type: 'createFrame',
      frame: { x: 120, y: 95, width: 60, height: 45 },
      fill: WHITE,
      parent: root,
    });
    await style(page, card, { strokes });
    await rectangle(page, card, { x: 40, y: 25, width: 40, height: 40 }, TEAL);
  },
  // V-167 (docs/plans/viz-v167-stroke-sides-contract.md): a width for each side of a box.
  'sided-strokes': async (page, root) => {
    const sides = { top: 10, right: 3, bottom: 0, left: 6 };
    const square = await rectangle(page, root, { x: 25, y: 25, width: 60, height: 40 }, TEAL, 0.3);
    await style(page, square, { stroke: stroke(BLUE, 1, { sides }) });
    const card = await ok(page, {
      type: 'createFrame',
      frame: { x: 115, y: 20, width: 65, height: 50 },
      fill: WHITE,
      parent: root,
    });
    await ok(page, { type: 'setNodeProps', id: card, props: { cornerRadii: [12, 12, 12, 12] } });
    await style(page, card, { stroke: stroke(RED, 1, { sides, align: 'outside' }) });
    await rectangle(page, card, { x: 140, y: 40, width: 60, height: 40 }, GOLD);
    const round = await rectangle(page, root, { x: 25, y: 95, width: 65, height: 45 }, GOLD);
    await ok(page, { type: 'setNodeProps', id: round, props: { cornerRadii: [20, 4, 20, 0] } });
    await style(page, round, {
      stroke: stroke({ ...BLUE, a: 0.5 }, 1, { sides, align: 'inside' }),
    });
    const under = await rectangle(page, root, { x: 120, y: 100, width: 55, height: 30 }, TEAL);
    await style(page, under, {
      fill: null,
      strokes: [stroke(RED, 1, { sides: { ...sides, bottom: 12 } }), stroke(BLACK, 2)],
    });
  },
  // V-168 (docs/plans/viz-v168-arrowheads-contract.md): heads on paths and lines.
  arrowheads: async (page, root) => {
    const bow = (x: number, y: number, ends: { startArrow?: Arrow; endArrow?: Arrow }) =>
      ok(page, {
        type: 'createPath',
        verbs: ['move', 'cubic'],
        points: [x, y + 45, x, y, x + 30, y + 45, x + 45, y + 5],
        fill: null,
        parent: root,
        ...ends,
      });
    for (const [i, kinds] of (
      [
        { startArrow: 'triangle', endArrow: 'reversedTriangle' },
        { startArrow: 'circle', endArrow: 'diamond' },
        { startArrow: 'line', endArrow: 'line' },
      ] as const
    ).entries()) {
      const id = await bow(20 + 60 * i, 20, kinds);
      await style(page, id, { stroke: stroke(BLUE, 4, i === 2 ? { cap: 'round' } : {}) });
    }
    const dashed = await bow(20, 90, { endArrow: 'triangle' });
    await style(page, dashed, {
      stroke: stroke({ ...RED, a: 0.5 }, 5, { dash: { pattern: [9, 6], phase: 0 } }),
    });
    // Filled heads of two widths share their tip and the edge beside it, where the thin rest of the
    // wider one is smoothed differently in each file; "V168-A09" compares those away from edges.
    const two = await bow(80, 90, { endArrow: 'line' });
    await style(page, two, { strokes: [stroke(BLACK, 6), stroke(GOLD, 3)] });
    const line = await ok(page, {
      ...{ type: 'createLine', start: { x: 142, y: 135 }, end: { x: 182, y: 95 } },
      ...{ startArrow: 'diamond', endArrow: 'triangle', parent: root },
    });
    await style(page, line, { stroke: stroke(TEAL, 4) });
  },
  'clips-and-mask': async (page, root) => {
    const outer = await ok(page, {
      type: 'createFrame',
      frame: { x: 10, y: 10, width: 90, height: 140 },
      fill: GOLD,
      stroke: null,
      parent: root,
    });
    const nested = await ok(page, {
      type: 'createFrame',
      frame: { x: 50, y: 40, width: 90, height: 60 },
      fill: BLUE,
      stroke: null,
      parent: outer,
    });
    await rectangle(page, nested, { x: 30, y: 60, width: 50, height: 100 }, RED, 0.3);
    const source = await ok(page, {
      type: 'createPath',
      verbs: ['move', 'line', 'line', 'line', 'close'],
      points: [150, 20, 190, 80, 150, 140, 110, 80],
      fill: RED,
      parent: root,
    });
    const content = await rectangle(page, root, { x: 100, y: 50, width: 100, height: 60 }, TEAL);
    await ok(page, { type: 'groupNodes', ids: [source, content], kind: 'maskGroup' });
  },
  'opacity-and-blend': async (page, root) => {
    await rectangle(page, root, { x: 20, y: 20, width: 100, height: 80 }, GOLD);
    const multiply = await rectangle(page, root, { x: 60, y: 10, width: 60, height: 60 }, TEAL);
    await blend(page, multiply, 'multiply');
    const over = await rectangle(page, root, { x: 100, y: 70, width: 80, height: 70 }, BLUE);
    await blend(page, over, 'difference');
    const both = await rectangle(page, root, { x: 20, y: 80, width: 60, height: 60 }, RED);
    await style(page, both, { stroke: stroke(BLACK, 10) });
    await opacity(page, both, 0.5);
  },
  images: async (page, root) => {
    const place = async (frame: Frame, kind: Parameters<typeof asset>[1], scaleMode: string) => {
      const id = await rectangle(page, root, frame, WHITE, kind === 'photo' ? 0.2 : 0);
      const command = {
        type: 'setImageFill',
        ids: [id],
        asset: await asset(page, kind),
        scaleMode,
      };
      await ok(page, command as Command);
    };
    await place({ x: 10, y: 4, width: 80, height: 50 }, 'small', 'stretch');
    await place({ x: 105, y: 15, width: 80, height: 60 }, 'photo', 'fill');
    await place({ x: 10, y: 60, width: 80, height: 90 }, 'alpha', 'fit');
    await place({ x: 110, y: 95, width: 80, height: 55 }, 'tile', 'tile');
  },
  text: async (page, root) => {
    await text(page, root, { x: 10, y: 4, width: 180, height: 24 }, 'Small text 가나다', 14);
    await text(page, root, { x: 10, y: 16, width: 180, height: 130 }, 'H가', 120);
    // The weight and the strikethrough of V-70.
    const face = { weight: 700, strikethrough: true };
    const pale = await text(
      page,
      root,
      { x: 10, y: 130, width: 180, height: 30 },
      'Pale',
      20,
      face,
    );
    await opacity(page, pale, 0.5);
  },
  'text-list': async (page, root) => {
    // V-70's bullets, wrapped, at the bottom and in the middle of taller boxes.
    const list = { list: 'bullet' };
    const place = (x: number, verticalAlign: string, content: string, paragraphs: object[]) =>
      ok(page, {
        type: 'createText',
        frame: { x, y: 10, width: 85, height: 140 },
        sizing: 'fixed',
        verticalAlign,
        paragraphs,
        runs: [{ text: content, family: 'Noto Sans KR', size: 16, color: BLACK }],
        parent: root,
      } as Command);
    await place(10, 'bottom', '가나 one two three\nLast', [list, list]);
    await place(105, 'middle', 'Plain\nPoint', [{}, list]);
  },
  shadows: async (page, root) => {
    const id = await rectangle(page, root, { x: 40, y: 30, width: 100, height: 70 }, GOLD);
    await addEffects(page, id, [
      drop(14, 8, 14),
      { kind: 'innerShadow', radius: 12, offsetX: 5, offsetY: 6, color: SHADE },
    ]);
    await text(page, root, { x: 50, y: 50, width: 80, height: 30 }, 'Card', 22);
  },
  'shadow-over-blend': async (page, root) => {
    // The blended child is over its parent's own shadow, which it must not see.
    const parent = await ok(page, {
      type: 'createFrame',
      frame: SHAPE,
      fill: null,
      stroke: null,
      parent: root,
    });
    const child = await rectangle(page, parent, { x: 40, y: 35, width: 70, height: 45 }, GOLD);
    await blend(page, child, 'multiply');
    const second = await rectangle(page, parent, { x: 90, y: 50, width: 40, height: 45 }, TEAL);
    await blend(page, second, 'screen');
    await addEffects(page, parent, [drop(8, 0, 4), drop(4, 20, 16)]);
  },
  'layer-blur': async (page, root) => {
    const id = await rectangle(page, root, SHAPE, BLUE, 0.3);
    await addEffects(page, id, [drop(6, 20, 20), { kind: 'layerBlur', radius: 10 }]);
    await opacity(page, id, 0.5);
  },
  'glass-middle': async (page, root) => {
    await stripes(page, root);
    const id = await rectangle(page, root, { x: 50, y: 40, width: 90, height: 60 }, GLASS);
    await addEffects(page, id, [blur(12), drop(10, 0, 8)]);
  },
  'glass-turned': async (page, root) => {
    await stripes(page, root);
    const id = await rectangle(page, root, { x: 50, y: 40, width: 90, height: 60 }, GLASS, 0.2);
    await addEffects(page, id, [blur(12), drop(10, 0, 8)]);
  },
  'glass-edge-opacity': async (page, root) => {
    await stripes(page, root);
    const id = await rectangle(page, root, { x: 0, y: 0, width: 120, height: 50 }, GLASS);
    await addEffects(page, id, [blur(12)]);
    await opacity(page, id, 0.5);
    const mode = await rectangle(page, root, { x: 60, y: 90, width: 100, height: 50 }, GOLD);
    await addEffects(page, mode, [blur(8)]);
    await blend(page, mode, 'multiply');
  },
  'glass-over-glass': async (page, root) => {
    await stripes(page, root);
    const large = await rectangle(page, root, { x: 20, y: 10, width: 160, height: 140 }, GLASS);
    await addEffects(page, large, [blur(40)]);
    const small = await rectangle(page, root, { x: 80, y: 60, width: 40, height: 30 }, GLASS);
    await addEffects(page, small, [blur(4)]);
  },
};

/** The streams and page sizes of a PDF, read by following its cross-reference table. */
function readPdf(file: Buffer) {
  const raw = file.toString('latin1');
  expect(raw.startsWith('%PDF-1.4\n')).toBe(true);
  const start = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(raw)![1]);
  const [, count] = /^xref\n0 (\d+)\n/.exec(raw.slice(start))!;
  const rows = raw.slice(raw.indexOf('\n', start + 5) + 1).split('\n');
  const contents: string[] = [];
  const sizes: [number, number][] = [];
  for (let id = 1; id < Number(count); id += 1) {
    const at = Number(rows[id]!.slice(0, 10));
    expect(raw.slice(at, at + 20)).toContain(`${id} 0 obj`);
    const head = raw.slice(at, at + 4000);
    const box = /\/Type \/Page .*\/MediaBox \[0 0 (\S+) (\S+)\] \/Contents (\d+)/.exec(
      head.split('\nendobj')[0]!,
    );
    if (box === null) continue;
    sizes.push([Number(box[1]), Number(box[2])]);
    const from = Number(rows[Number(box[3])]!.slice(0, 10));
    const length = Number(/\/Length (\d+)/.exec(raw.slice(from, from + 200))![1]);
    const data = raw.indexOf('stream\n', from) + 7;
    contents.push(inflateSync(file.subarray(data, data + length)).toString('latin1'));
  }
  return { contents, sizes };
}

for (const [name, build] of Object.entries(SCENES)) {
  test(`V72-A03 PDF of ${name}`, async ({ page }) => {
    const root = await board(page);
    await build(page, root);
    const file = await exportFile(page, root, 'pdf');
    save(`${name}.pdf`, file, DIRECTORY);
    save(`${name}.png`, await exportFile(page, root, 'png', 2), DIRECTORY);
    const { sizes, contents } = readPdf(file);
    expect(sizes).toEqual([[BOARD.width, BOARD.height]]);
    expect(contents[0]).toContain(' cm');
  });
}

test('V134-A06 PDF of one image with two sets of values on two pages', async ({ page }) => {
  const picture = await asset(page, 'lossless');
  const boards: string[] = [];
  for (const [index, adjust] of [MIXED.M1, MIXED.M3].entries()) {
    const root = await board(page, { ...BOARD, x: 300 * index });
    const frame = { x: 300 * index + 20, y: 20, width: 160, height: 120 };
    const id = await rectangle(page, root, frame, WHITE);
    await ok(page, { type: 'setImageFill', ids: [id], asset: picture });
    await ok(page, { type: 'setImagePaint', ids: [id], adjust });
    save(
      `adjusted-pages${index === 0 ? '' : '-page2'}.png`,
      await exportFile(page, root, 'png', 2),
      DIRECTORY,
    );
    boards.push(root);
  }
  await ok(page, { type: 'setSelection', ids: boards });
  await page.getByLabel('Each layer separately').check();
  await page.getByLabel('Export format').selectOption('pdf');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-button').click(),
  ]);
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
  const file = Buffer.concat(chunks);
  save('adjusted-pages.pdf', file, DIRECTORY);
  expect(readPdf(file).sizes).toEqual(boards.map(() => [BOARD.width, BOARD.height]));
  expect(file.toString('latin1').match(/\/Subtype \/Image/g)).toHaveLength(2);
});

test('V83-A06 the SVG of cropped pictures is the PNG', async ({ page }) => {
  const root = await board(page);
  // As a PNG: a JPEG holds its colour at half resolution, and Chromium on a GPU enlarges that colour
  // while it draws an SVG's image, but before for the PNG export, about 5/255 apart next to an edge.
  await croppedImages(page, root, 'lossless');
  await matchesSvg(page, root, 'v83-cropped-images', await png(page, root, 1));
});

for (const [name, draw] of [
  ['dashed-corners', dashedCorners],
  ['dashed-ends', dashedEnds],
  ['dashed-short-start', dashedShortStart],
] as const) {
  test(`V-89 the SVG of ${name} is the PNG`, async ({ page }) => {
    const root = await board(page);
    await draw(page, root);
    await matchesSvg(page, root, `v89-${name}`, await png(page, root, 1));
  });
}

for (const [name, paint, turn] of [
  ['linear pad', gradient('linear', [0.7, 0.4, -0.4, 0.7, 0.1, 0.1], RAMP), 0],
  [
    'linear reflect, turned and flipped',
    gradient('linear', [0.6, 0, 0, 1, 0, 0], RAMP, 'reflect'),
    0.2,
  ],
  ['radial repeat', gradient('radial', [0.6, 0, 0, 0.6, 0.3, 0.4], RAMP, 'repeat'), 0],
] as const) {
  test(`V85-A7 the SVG of ${name} text is the PNG`, async ({ page }) => {
    const root = await board(page);
    // Stems and bars wide enough to have an inside: `matchesSvg` leaves out the edges.
    const id = await text(page, root, BOARD, 'H', 150, {
      color: paint,
      weight: 900,
      underline: true,
    });
    if (turn !== 0) {
      await ok(page, { type: 'setFrames', frames: [{ id, frame: BOARD, rotation: turn }] });
      await ok(page, { type: 'flipNodes', ids: [id], axis: 'horizontal' });
    }
    const image = await png(page, root, 1);
    const edge = edges(image);
    let compared = 0;
    for (let y = 0; y < image.height; y += 1) {
      for (let x = 0; x < image.width; x += 1) {
        if (image.data[(y * image.width + x) * 4 + 3]! > 0.1 && !edge(x, y)) compared += 1;
      }
    }
    expect(compared, 'inked pixels compared').toBeGreaterThan(2000);
    await matchesSvg(page, root, `v85-${name.replaceAll(/\W+/g, '-')}`, image);
  });
}

/** What the JPEG tests draw into the board; V-134's is an adjusted picture that fills it. */
const JPEG_SCENES: typeof SCENES = {
  'V72-A01 a JPEG': async (page, root) => {
    await SCENES['opacity-and-blend']!(page, root);
    await SCENES.shadows!(page, root);
  },
  'V134-A06 a JPEG of an adjusted image': async (page, root) => {
    const id = await rectangle(page, root, BOARD, WHITE);
    await ok(page, { type: 'setImageFill', ids: [id], asset: await asset(page, 'lossless') });
    await ok(page, { type: 'setImagePaint', ids: [id], adjust: MIXED.M1 });
  },
};

for (const [name, build] of Object.entries(JPEG_SCENES)) {
  test(`${name} is the PNG on white`, async ({ page }) => {
    const root = await board(page);
    await build(page, root);
    for (const scale of [1, 2]) {
      const expected = await png(page, root, scale);
      for (let at = 0; at < expected.data.length; at += 4) {
        const white = 1 - expected.data[at + 3]!;
        for (let c = at; c < at + 4; c += 1) expected.data[c]! += white;
      }
      const file = await exportFile(page, root, 'jpg', scale);
      expect([file[0], file[1]]).toEqual([0xff, 0xd8]);
      const actual = await pixels(page, file);
      expect([actual.width, actual.height]).toEqual([expected.width, expected.height]);
      // A JPEG spreads an edge over its block of 16 × 16 pixels, so blocks are compared: every
      // pixel of one without an edge in or beside it, and the mean of the others.
      let [flat, mean, flats] = [0, 0, 0];
      for (let y = 0; y < actual.height; y += 16) {
        for (let x = 0; x < actual.width; x += 16) {
          let [edge, worst] = [false, 0];
          for (let c = 0; c < 4; c += 1) {
            let [low, high, sum, count] = [1, 0, 0, 0];
            for (let v = Math.max(0, y - 2); v < Math.min(y + 18, actual.height); v += 1) {
              for (let u = Math.max(0, x - 2); u < Math.min(x + 18, actual.width); u += 1) {
                const at = (v * actual.width + u) * 4 + c;
                const want = expected.data[at]!;
                [low, high] = [Math.min(low, want), Math.max(high, want)];
                if (v < y || u < x || v >= y + 16 || u >= x + 16) continue;
                const off = (actual.data[at]! - want) * 255;
                [worst, sum, count] = [Math.max(worst, Math.abs(off)), sum + off, count + 1];
              }
            }
            mean = Math.max(mean, Math.abs(sum / count));
            edge ||= (high - low) * 255 > 32;
          }
          if (edge) continue;
          flat = Math.max(flat, worst);
          flats += 1;
        }
      }
      console.log(`A01 ${scale}x: flat ${flat.toFixed(2)}/255, mean ${mean.toFixed(2)}/255`);
      expect(flats).toBeGreaterThan(20);
      expect(flat).toBeLessThanOrEqual(6);
      expect(mean).toBeLessThanOrEqual(16);
    }
  });
}

const GLASS_FRAME: Frame = { x: 60, y: 50, width: 80, height: 50 };
const GLASS_CASES: Readonly<Record<string, (page: Page, root: string) => Promise<unknown>>> = {
  stripes: async (page, root) => {
    await stripes(page, root);
    await addEffects(page, await rectangle(page, root, GLASS_FRAME, GLASS), [blur(12)]);
  },
  opacity: async (page, root) => {
    await stripes(page, root);
    const id = await rectangle(page, root, GLASS_FRAME, GLASS);
    await addEffects(page, id, [blur(12)]);
    await opacity(page, id, 0.5);
  },
  'under-a-clip': async (page, root) => {
    await stripes(page, root);
    const parent = await ok(page, {
      type: 'createFrame',
      frame: { x: 30, y: 20, width: 70, height: 120 },
      fill: GOLD,
      stroke: null,
      parent: root,
    });
    await addEffects(page, await rectangle(page, parent, GLASS_FRAME, GLASS), [blur(12)]);
  },
  rotated: async (page, root) => {
    await stripes(page, root);
    await addEffects(page, await rectangle(page, root, GLASS_FRAME, GLASS, 0.5), [blur(12)]);
  },
  overlapping: async (page, root) => {
    await stripes(page, root);
    const first = { x: 60, y: 40, width: 70, height: 50 };
    await addEffects(page, await rectangle(page, root, first, GLASS), [blur(12)]);
    const second = { x: 90, y: 60, width: 60, height: 60 };
    await addEffects(page, await rectangle(page, root, second, GLASS), [blur(6)]);
  },
  'drop-shadow': async (page, root) => {
    await stripes(page, root);
    const id = await rectangle(page, root, GLASS_FRAME, GLASS);
    await addEffects(page, id, [blur(12), drop(10, 0, 12)]);
  },
  'layer-blur': async (page, root) => {
    await stripes(page, root);
    const id = await rectangle(page, root, GLASS_FRAME, { ...TEAL, a: 0.5 });
    await addEffects(page, id, [blur(12), { kind: 'layerBlur', radius: 6 }]);
  },
  'blend-mode': async (page, root) => {
    await stripes(page, root);
    const id = await rectangle(page, root, GLASS_FRAME, GOLD);
    await addEffects(page, id, [blur(12)]);
    await blend(page, id, 'multiply');
  },
  'flipped-text': async (page, root) => {
    await stripes(page, root);
    const id = await text(page, root, { x: 30, y: 20, width: 140, height: 120 }, 'F', 110);
    await addEffects(page, id, [blur(8)]);
    await opacity(page, id, 0.5);
    await ok(page, { type: 'flipNodes', ids: [id], axis: 'horizontal' });
  },
  corner: async (page, root) => {
    await rectangle(page, root, { ...BOARD }, TEAL);
    const frame = { x: 0, y: 0, width: 90, height: 60 };
    await addEffects(page, await rectangle(page, root, frame, GLASS), [blur(12)]);
  },
};

for (const [name, build] of Object.entries(GLASS_CASES)) {
  test(`V72-A06 background blur in SVG, ${name}`, async ({ page }) => {
    const root = await board(page);
    await build(page, root);
    // The turned glass takes V45-A05's rule of a turned node.
    const turned = name === 'rotated';
    await matchesSvg(page, root, `v72-glass-${name}`, await png(page, root, 1), turned);
    // The panel has nothing to report.
    await expect(page.getByTestId('export-message')).toHaveCount(0);
  });
}

test('V72-A04 every artboard in one ZIP, and in one PDF', async ({ page }) => {
  const place = async (name: string, x: number, y: number, fill: Rgb) =>
    ok(page, {
      type: 'createFrame',
      frame: { x, y, width: 60, height: 40 },
      name,
      fill,
      stroke: null,
    });
  const right = await place('Home', 100, 5, RED);
  const below = await place('홈 / 메뉴', 0, 60, BLUE);
  const left = await place('Home', 0, 0, TEAL);
  const hidden = await place('Hidden', 200, 0, GOLD);
  await ok(page, { type: 'setNodeProps', id: hidden, props: { visible: false } });
  const single = async (id: string) => exportFile(page, id, 'png', 2);
  const alone = [await single(left), await single(right), await single(below)];
  await ok(page, { type: 'setSelection', ids: [] });
  const each = page.getByLabel('Each artboard separately');
  await each.check();
  const button = page.getByTestId('export-button');
  await expect(button).toHaveText('Export 3 artboards');
  const click = async () => {
    const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
    const chunks: Buffer[] = [];
    for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
    return { name: download.suggestedFilename(), data: Buffer.concat(chunks) };
  };
  const zip = await click();
  expect(zip.name).toMatch(/\.zip$/);
  save('batch.zip', zip.data, DIRECTORY);
  const entries = readZip(zip.data);
  expect(entries.map(({ name }) => name)).toEqual([
    'Home@2x.png',
    'Home 2@2x.png',
    '홈 _ 메뉴@2x.png',
  ]);
  entries.forEach(({ data }, index) => expect(data.equals(alone[index]!)).toBe(true));

  await page.getByLabel('Export format').selectOption('pdf');
  await expect(page.getByLabel('Export scale')).toBeDisabled();
  const pdf = await click();
  expect(pdf.name).toMatch(/\.pdf$/);
  save('batch.pdf', pdf.data, DIRECTORY);
  expect(readPdf(pdf.data).sizes).toEqual([
    [60, 40],
    [60, 40],
    [60, 40],
  ]);

  // One target that cannot be painted: nothing downloads and the message names it.
  await ok(page, {
    type: 'setFrames',
    frames: [{ id: below, frame: { x: 0, y: 60, width: 9000, height: 9000 } }],
  });
  await page.getByLabel('Export format').selectOption('jpg');
  await page.getByLabel('Export scale').selectOption('4');
  await button.click();
  await expect(page.getByTestId('export-message')).toHaveText('Image too large at 4x: 홈 / 메뉴');

  await ok(page, { type: 'setSelection', ids: [left, right] });
  await expect(button).toHaveText('Export 2 layers');
  await expect(page.getByLabel('Each layer separately')).toBeChecked();
  await ok(page, { type: 'setSelection', ids: [left] });
  await expect(page.getByTestId('export-separate')).toHaveCount(0);
  await expect(button).toHaveText('Export Home');
});

test('V72-A04, A07 what a batch leaves out, and its messages', async ({ page }) => {
  const place = (name: string, x: number) =>
    ok(page, {
      type: 'createFrame',
      frame: { x, y: 0, width: 60, height: 40 },
      name,
      fill: TEAL,
      stroke: null,
    });
  const boards = [await place('A', 0), await place('B', 100), await place('C', 200)];
  const button = page.getByTestId('export-button');
  const message = page.getByTestId('export-message');
  const format = page.getByLabel('Export format');
  const separate = page.getByLabel('Each artboard separately');
  const click = async () => {
    const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
    const chunks: Buffer[] = [];
    for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks);
  };
  await ok(page, { type: 'setSelection', ids: [] });
  await separate.check();

  // Glasses over each other double the copies: the last ones of 16 are over the limit (G3).
  const glasses: string[] = [];
  for (const [index, x] of [0, 100].entries()) {
    for (let i = 0; i < 16; i += 1) {
      const frame = { x: x + 10, y: 10, width: 20, height: 20 };
      const id = await rectangle(page, boards[index]!, frame, GLASS);
      await addEffects(page, id, [blur(4)]);
      glasses.push(id);
    }
  }
  const omitted = await page.evaluate(
    (ids) =>
      ids.map(
        (id) =>
          (
            window as unknown as {
              __p5Host: { editor: { query(query: object): readonly unknown[] } };
            }
          ).__p5Host.editor.query({ type: 'exportSvgOmissions', ids: [id] }).length,
      ),
    boards,
  );
  expect(omitted[0]).toBeGreaterThan(0);
  expect(omitted[1]).toBeGreaterThan(0);
  await format.selectOption('svg');
  await click();
  await expect(message).toHaveText(
    `Background blur is left out of SVG (${omitted[0]! + omitted[1]!} layers). Use PNG to keep it.`,
  );

  // Targets that do not project, such as an invalid instance: `exportScene` answers null.
  const unproject = (ids: readonly string[]) =>
    page.evaluate((gone) => {
      type Query = (query: { type: string; ids?: readonly string[] }) => unknown;
      const { editor } = (window as unknown as { __p5Host: { editor: { query: Query } } }).__p5Host;
      const holder = window as unknown as { ownQuery?: Query };
      const own = (holder.ownQuery ??= editor.query.bind(editor));
      editor.query = (query) =>
        query.type === 'exportScene' && query.ids?.every((id) => gone.includes(id)) === true
          ? null
          : own(query);
    }, ids);
  await unproject([boards[2]!]);
  expect(readZip(await click()).map(({ name }) => name)).toEqual(['A.svg', 'B.svg']);
  await unproject(boards);
  await button.click();
  await expect(message).toHaveText('Nothing to export');
  await unproject([]);

  // More than a ZIP holds, as if each file were 4 GiB.
  await page.evaluate(() => {
    const own = Object.getOwnPropertyDescriptor(Blob.prototype, 'size')!;
    Object.defineProperty(Blob.prototype, 'size', { configurable: true, get: () => 2 ** 32 });
    (window as unknown as { restore: () => void }).restore = () =>
      Object.defineProperty(Blob.prototype, 'size', own);
  });
  await button.click();
  await expect(message).toHaveText('Too much for one ZIP file');
  await page.evaluate(() => (window as unknown as { restore: () => void }).restore());

  // A layer over the limits of a scratch surface, on the second PDF page.
  await ok(page, { type: 'deleteNodes', ids: glasses });
  const huge = { x: -9000, y: -9000, width: 19_000, height: 19_000 };
  const layer = await rectangle(page, boards[1]!, huge, RED);
  await ok(page, {
    type: 'setFrames',
    frames: [{ id: boards[1]!, frame: { x: 100, y: 0, width: 1000, height: 1000 } }],
  });
  await addEffects(page, layer, [drop(1000, 0, 0), { kind: 'layerBlur', radius: 1000 }]);
  await format.selectOption('pdf');
  await button.click();
  await expect(message).toHaveText('Too large for a PDF: B');
});
