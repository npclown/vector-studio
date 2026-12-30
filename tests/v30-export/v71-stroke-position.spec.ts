import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import type { Command, DocumentV8, Editor } from '@vector-studio/editor-core';
import { createCounterIdSource, createEditor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import { documentFixtures, type DocumentFixture } from '../support/v71-stroke-documents.js';
import {
  check,
  polygons,
  rectangle,
  RED,
  ROTATED,
  GREEN,
  shape,
  type Outcome,
} from '../support/v71-stroke-oracle.js';
import { sidedFixtures } from '../support/v167-stroke-documents.js';
import { arrowFixtures } from '../support/v168-arrow-documents.js';
import { strokeListFixtures } from '../support/v86-stroke-documents.js';

// V-71 contract (docs/plans/viz-v71-stroke-position-contract.md), V71-A09: the PNG that the studio
// exports, and the exported SVG as the browser draws it, against V71-G1 for the shapes of V71-A06,
// at 1x and 2x. A pixel 1 px or more from a region's edge is within 6/255; a PNG of a shape whose
// fill and stroke are on one node also keeps V71-A06's seam limit, and the other seams are only
// logged. Runs in playwright.v30-export.config.ts. The files are written under V71_OUTPUT_DIR when
// it is set.

type Hook = Readonly<{ editor: Editor }>;
const TOLERANCE = 6;
const ROTATED_CORNERS = rectangle(20, 15, 60, 50).map(
  ([x, y]) =>
    [
      ROTATED[0] * x + ROTATED[2] * y + ROTATED[4],
      ROTATED[1] * x + ROTATED[3] * y + ROTATED[5],
    ] as const,
);

async function ok(page: Page, command: Command): Promise<void> {
  const code = await page.evaluate((text: string) => {
    const hook = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = hook.editor.execute(JSON.parse(text) as Command);
    return value.ok ? '' : value.code;
  }, JSON.stringify(command));
  expect(code, command.type).toBe('');
}

/** Exports the selection with the studio's button. */
async function exportFile(page: Page, format: 'png' | 'svg', scale: number): Promise<Buffer> {
  await page.getByLabel('Export format').selectOption(format);
  if (format === 'png') await page.getByLabel('Export scale').selectOption(String(scale));
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-button').click(),
  ]);
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

/** The file as the browser draws it over black, `scale` times its own size. */
async function draw(page: Page, file: Buffer, type: string, scale: number) {
  const drawn = await page.evaluate(
    async ({ url, by }) => {
      const image = new Image();
      image.src = url;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth * by;
      canvas.height = image.naturalHeight * by;
      const context = canvas.getContext('2d')!;
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      let text = '';
      for (let i = 0; i < data.length; i += 8192) {
        text += String.fromCharCode(...data.subarray(i, i + 8192));
      }
      return { width: canvas.width, height: canvas.height, base64: btoa(text) };
    },
    { url: `data:${type};base64,${file.toString('base64')}`, by: scale },
  );
  return {
    width: drawn.width,
    height: drawn.height,
    rgba: new Uint8Array(Buffer.from(drawn.base64, 'base64')),
  };
}

/** A small square whose outside stroke is wider than SVG's default mask region (V71-E4). */
function smallSquare(): DocumentFixture {
  const editor = createEditor({ ids: createCounterIdSource('n') });
  const stroke = {
    color: GREEN,
    width: 10,
    cap: 'butt',
    join: 'round',
    miterLimit: 4,
    dash: null,
    align: 'outside',
  } as const;
  const frame = { x: 20, y: 20, width: 20, height: 20 };
  const made = editor.execute({ type: 'createRectangle', frame, fill: RED, stroke });
  if (!made.ok) throw new Error(made.code);
  const document: DocumentV8 = editor.query({ type: 'document' });
  return {
    id: 'small square outside',
    document,
    root: made.ids[0]!,
    oneNode: true,
    seams: 'outside',
    shapes: [shape(polygons(rectangle(20, 20, 20, 20)), { width: 10, align: 'outside' })],
  };
}

/** An 8 by 8 opaque PNG of the oracle's red. */
function redImage() {
  const rows = Buffer.alloc((1 + 8 * 3) * 8);
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) rows[y * 25 + 1 + x * 3] = 255;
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
  header.writeUInt32BE(8, 0);
  header.writeUInt32BE(8, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const bytes = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  const key = createHash('sha256').update(bytes).digest('hex');
  return {
    key,
    mimeType: 'image/png',
    width: 8,
    height: 8,
    data: bytes.toString('base64'),
  } as const;
}

/** The rotated rectangle filled with a red image in place of the red (V71-E5). */
function imageFills(fixtures: readonly DocumentFixture[]): DocumentFixture[] {
  const base = fixtures.find(({ id }) => id.startsWith('rotated rectangle'))!;
  return (['tile', 'stretch', 'fill'] as const).map((scaleMode) => {
    const editor = createEditor({ ids: createCounterIdSource('z') });
    for (const command of [
      { type: 'loadDocument', document: base.document },
      { type: 'setImageFill', ids: [base.root], asset: redImage(), scaleMode },
    ] as const) {
      const made = editor.execute(command);
      if (!made.ok) throw new Error(made.code);
    }
    return {
      ...base,
      id: `${base.id} ${scaleMode} image`,
      document: editor.query({ type: 'document' }),
      // The image ends at the shape's edge, where its extended texels begin (contract section 11).
      ...(scaleMode === 'tile' ? {} : { seamLimit: 240 }),
    };
  });
}

/** The rotated rectangle with a gradient from red to the same red, which has its own layer. */
function gradientFill(fixtures: readonly DocumentFixture[]): DocumentFixture {
  const base = fixtures.find(({ id }) => id.startsWith('rotated rectangle'))!;
  const editor = createEditor({ ids: createCounterIdSource('z') });
  const stops = [0, 1].map((offset) => ({ offset, color: RED }));
  const fill = { kind: 'linear', transform: [1, 0, 0, 1, 0, 0], stops, spread: 'pad' } as const;
  for (const command of [
    { type: 'loadDocument', document: base.document },
    { type: 'setStyle', ids: [base.root], style: { fill } },
  ] as const) {
    const made = editor.execute(command);
    if (!made.ok) throw new Error(made.code);
  }
  const document = editor.query({ type: 'document' });
  return { ...base, id: `${base.id} gradient fill`, document };
}

const positions = (align: 'inside' | 'outside') => {
  const shapes = documentFixtures(align);
  return [
    ...shapes,
    ...imageFills(shapes),
    gradientFill(shapes),
    ...(align === 'outside' ? [smallSquare()] : []),
  ];
};

for (const [name, fixturesOf] of [
  ['V71-A09 inside strokes', () => positions('inside')],
  ['V71-A09 outside strokes', () => positions('outside')],
  // V-86 contract (docs/plans/viz-v86-multiple-strokes-contract.md).
  ['V86-A06 three strokes of a layer', strokeListFixtures],
  // V-167 contract (docs/plans/viz-v167-stroke-sides-contract.md).
  ['V167-A07 strokes with a width for each side', sidedFixtures],
  // V-168 contract (docs/plans/viz-v168-arrowheads-contract.md); the tight loop within the limit too.
  ['V168-A09 arrowheads', arrowFixtures],
] as const) {
  test(`${name} in an exported PNG and SVG`, async ({ page }) => {
    // Up to 27 fixtures; the outside strokes took over 5 minutes in a run with 4 workers (V-133 U2).
    test.setTimeout(600_000);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/?test=1&layout=studio');
    await page.waitForFunction(
      () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
    );
    await expect(page.getByTestId('export-panel')).toBeVisible();
    const failures: Record<string, string[]> = {};
    const report: Record<string, Omit<Outcome, 'failures'>> = {};
    const fixtures = fixturesOf();
    for (const fixture of fixtures) {
      await ok(page, { type: 'loadDocument', document: fixture.document });
      await ok(page, { type: 'setSelection', ids: [fixture.root] });
      const origin = await page.evaluate((id) => {
        const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
        const { x, y } = editor.query({ type: 'exportScene', ids: [id] })!.bounds;
        return { x, y };
      }, fixture.root);
      const svg = await exportFile(page, 'svg', 1);
      for (const scale of [1, 2]) {
        const png = await exportFile(page, 'png', scale);
        for (const [format, drawing] of [
          ['png', await draw(page, png, 'image/png', 1)],
          ['svg', await draw(page, svg, 'image/svg+xml', scale)],
        ] as const) {
          const key = `${fixture.id} ${format}@${scale}x`;
          const { failures: failed, ...outcome } = check(
            {
              ...fixture,
              // The cracks are the canvas renderer's; a file has none.
              cracks: 0,
              // The corners of the rotated rectangle; see the oracle's `corners`.
              ...(format === 'png' && fixture.id.startsWith('rotated')
                ? { corners: ROTATED_CORNERS }
                : {}),
              ...(format === 'svg' || !fixture.oneNode ? { recorded: true } : {}),
            },
            { ...drawing, scale, origin },
            TOLERANCE,
          );
          report[key] = outcome;
          if (failed.length > 0) failures[key] = failed;
        }
        const directory = process.env.V71_OUTPUT_DIR;
        if (directory !== undefined) {
          mkdirSync(directory, { recursive: true });
          const name = `${directory}/${fixture.id.replaceAll(/[ ,.]+/gu, '-')}`;
          writeFileSync(`${name}@${scale}x.png`, png);
          writeFileSync(`${name}.svg`, svg);
        }
      }
    }
    const lines = Object.entries(report).map(([key, { worst, worstAt, seamWorst }]) => {
      const place = worst > 2 ? ` at ${worstAt}` : '';
      return `${key}: ${worst.toFixed(1)}, ${seamWorst}${place}`;
    });
    console.log(
      [
        `Worst settled difference, worst seam: ${name}, ${test.info().project.name}, ${fixtures.length} fixtures`,
        ...lines,
      ].join('\n'),
    );
    expect(errors).toEqual([]);
    expect(failures, JSON.stringify(failures, null, 2)).toEqual({});
  });
}

test('V167-A07 the SVG of a stroke on one side is one filled path', async ({ page }) => {
  await page.goto('/?test=1&layout=studio');
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.getByTestId('export-panel')).toBeVisible();
  const { document, root } = sidedFixtures().find(({ id }) => id === 'sides, bottom centred')!;
  await ok(page, { type: 'loadDocument', document });
  await ok(page, { type: 'setSelection', ids: [root] });
  const svg = (await exportFile(page, 'svg', 1)).toString();
  expect(svg.match(/<(path|rect|ellipse|polygon|line|use|image)\b/gu)).toEqual(['<path']);
  expect(svg).toMatch(/<path[^>]* fill="#00ff00"/iu);
  expect(svg).not.toMatch(/ stroke="(?!none)/u);
});

test('V168-A09 the SVG of a filled head is one filled path, without a marker', async ({ page }) => {
  await page.goto('/?test=1&layout=studio');
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.getByTestId('export-panel')).toBeVisible();
  const drawn = async (name: string) => {
    const { document, root } = arrowFixtures().find(({ id }) => id === `arrowheads, ${name}`)!;
    await ok(page, { type: 'loadDocument', document });
    await ok(page, { type: 'setSelection', ids: [root] });
    const svg = (await exportFile(page, 'svg', 1)).toString();
    expect(svg).not.toContain('marker');
    expect(svg.match(/<(path|rect|ellipse|polygon|line|use|image)\b/gu)).toEqual(['<path']);
    return svg;
  };
  const filled = await drawn('curve, triangle');
  expect(filled).toMatch(/<path[^>]* fill="#00ff00"/iu);
  expect(filled).not.toMatch(/ stroke="(?!none)/u);
  expect(await drawn('curve, line')).toMatch(/<path[^>]* stroke="#00ff00"/iu);
});
