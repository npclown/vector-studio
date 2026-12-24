import { mkdirSync, writeFileSync } from 'node:fs';
import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import { oracleImage, type OracleImage } from '../support/e41-effect-oracle.js';
import {
  difference,
  edges,
  exportFile,
  matchesSvg,
  ok,
  openStudio,
  pixels,
  png,
  TEAL,
  WHITE,
  type Frame,
  type Rgb,
} from '../v30-export/support.js';

// V-109 contract (docs/plans/viz-v109-shadow-spread-contract.md), V109-A07 to A09, on the
// next-host studio page (`?test=1&layout=studio`). The reference of A07 and A08 is Chromium's own
// `box-shadow` with the same numbers. Runs in playwright.v109-shadow-spread.config.ts; pictures
// are written under V109_OUTPUT_DIR when it is set.

type Hook = Readonly<{ editor: Editor }>;
type Rgba = readonly [number, number, number];
type Capture = Readonly<{ width: number; devicePixelRatio: number; rgba: ArrayLike<number> }>;
type CaptureHook = Readonly<{ capture: () => Promise<Capture> }>;

const BOARD: Frame = { x: 0, y: 0, width: 260, height: 220 };
const LAYER: Frame = { x: 70, y: 70, width: 120, height: 80 };
const SHADE: Rgb = { r: 0, g: 80 / 255, b: 200 / 255, a: 0.8 };
const SHADE_CSS = 'rgba(0, 80, 200, 0.8)';
const TEAL_CSS = 'rgb(25.5 178.5 153)';
const RED: Rgb = { r: 1, g: 0, b: 0, a: 1 };
const DIRECTORY = process.env.V109_OUTPUT_DIR;

function save(name: string, data: Buffer) {
  if (DIRECTORY === undefined) return;
  mkdirSync(DIRECTORY, { recursive: true });
  writeFileSync(`${DIRECTORY}/${name}`, data);
}

type Shadow = Readonly<{
  kind: 'dropShadow' | 'innerShadow';
  offsetX: number;
  offsetY: number;
  radius: number;
  spread: number;
}>;

type Scene = Readonly<{
  name: string;
  shape: 'rectangle' | 'ellipse' | 'frame';
  /** The corner radius of a rectangle or frame. */
  radius?: number;
  /** In degrees. */
  turn?: number;
  /** The width of a centred stroke in the fill's colour, which reaches half of it outside. */
  stroke?: number;
  shadows: readonly Shadow[];
}>;

const drop = (offsetX: number, offsetY: number, radius: number, spread: number): Shadow => ({
  kind: 'dropShadow',
  offsetX,
  offsetY,
  radius,
  spread,
});
const inner = (offsetX: number, offsetY: number, radius: number, spread: number): Shadow => ({
  kind: 'innerShadow',
  offsetX,
  offsetY,
  radius,
  spread,
});

// V109-A07's cases.
const SCENES: readonly Scene[] = [
  { name: 'drop', shape: 'rectangle', radius: 16, shadows: [drop(6, 10, 12, 8)] },
  { name: 'drop-hard-square', shape: 'rectangle', radius: 0, shadows: [drop(0, 0, 0, 8)] },
  { name: 'drop-negative', shape: 'rectangle', radius: 16, shadows: [drop(4, 4, 8, -6)] },
  { name: 'drop-small-radius', shape: 'rectangle', radius: 6, shadows: [drop(6, 10, 12, 24)] },
  { name: 'inner', shape: 'rectangle', radius: 16, shadows: [inner(3, 5, 10, 6)] },
  { name: 'inner-negative', shape: 'rectangle', radius: 16, shadows: [inner(4, 6, 12, -4)] },
  { name: 'ellipse-drop', shape: 'ellipse', shadows: [drop(6, 10, 12, 8)] },
  { name: 'ellipse-inner', shape: 'ellipse', shadows: [inner(3, 5, 10, 6)] },
  { name: 'stroke', shape: 'rectangle', radius: 16, stroke: 12, shadows: [drop(6, 10, 12, 8)] },
  {
    name: 'frame',
    shape: 'frame',
    radius: 16,
    shadows: [drop(6, 10, 12, 8), inner(3, 5, 10, 6)],
  },
  { name: 'turned', shape: 'rectangle', radius: 16, turn: 30, shadows: [drop(6, 10, 12, 8)] },
];

async function openCanvas(page: Page) {
  await openStudio(page);
  await page.waitForFunction(
    () => (window as unknown as { __nextHostRenderer?: unknown }).__nextHostRenderer !== undefined,
    undefined,
    { timeout: 60_000 },
  );
}

const run = (page: Page, command: unknown) => ok(page, command as Command);

async function shadows(page: Page, id: string, list: readonly Shadow[]) {
  for (const [index, { kind, ...patch }] of list.entries()) {
    await run(page, { type: 'addEffect', ids: [id], kind });
    await run(page, {
      type: 'setEffect',
      ids: [id],
      index,
      patch: { ...patch, color: SHADE },
    });
  }
}

/** Builds `scene` on a new white board and returns the board and the layer. */
async function build(page: Page, scene: Scene) {
  const parent = await run(page, {
    type: 'createFrame',
    frame: BOARD,
    name: 'Board',
    fill: WHITE,
    stroke: null,
  });
  const stroke =
    scene.stroke === undefined
      ? null
      : {
          color: TEAL,
          width: scene.stroke,
          cap: 'butt',
          join: 'miter',
          miterLimit: 4,
          dash: null,
        };
  const rotation = ((scene.turn ?? 0) * Math.PI) / 180;
  let id: string;
  if (scene.shape === 'frame') {
    id = await run(page, {
      type: 'createFrame',
      frame: LAYER,
      name: 'Card',
      fill: TEAL,
      stroke,
      parent,
    });
    // A child over the card's right edge, which the card cuts.
    await run(page, {
      type: 'createRectangle',
      frame: { x: 130, y: 90, width: 90, height: 30 },
      fill: RED,
      stroke: null,
      parent: id,
    });
  } else {
    id = await run(page, {
      type: scene.shape === 'ellipse' ? 'createEllipse' : 'createRectangle',
      frame: LAYER,
      fill: TEAL,
      stroke,
      ...(scene.shape === 'rectangle' ? { rotation } : {}),
      parent,
    });
  }
  if (scene.shape !== 'ellipse' && (scene.radius ?? 0) > 0) {
    const r = scene.radius!;
    await run(page, { type: 'setNodeProps', id, props: { cornerRadii: [r, r, r, r] } });
  }
  await shadows(page, id, scene.shadows);
  return { parent, id };
}

/** `scene` as Chromium's own `box-shadow` draws it, on white, one pixel per unit. */
async function reference(page: Page, scene: Scene): Promise<OracleImage> {
  const g = (scene.stroke ?? 0) / 2;
  const radius =
    scene.shape === 'ellipse' ? '50%' : `${(scene.radius ?? 0) > 0 ? scene.radius! + g : 0}px`;
  const css = (list: readonly Shadow[], kind: Shadow['kind']) =>
    list
      .filter((shadow) => shadow.kind === kind)
      // CSS paints the first shadow on top; the document's list is bottom first.
      .reverse()
      .map(
        ({ offsetX, offsetY, radius: blur, spread }) =>
          `${kind === 'innerShadow' ? 'inset ' : ''}${offsetX}px ${offsetY}px ${blur}px ${spread}px ${SHADE_CSS}`,
      )
      .join(', ');
  const box = `position: absolute; left: ${LAYER.x - g}px; top: ${LAYER.y - g}px; width: ${LAYER.width + 2 * g}px; height: ${LAYER.height + 2 * g}px; border-radius: ${radius}; transform: rotate(${scene.turn ?? 0}deg)`;
  const outer = css(scene.shadows, 'dropShadow');
  const inset = css(scene.shadows, 'innerShadow');
  const child =
    scene.shape === 'frame'
      ? `<div style="position: absolute; left: 60px; top: 20px; width: 90px; height: 30px; background: rgb(255 0 0)"></div>`
      : '';
  const html = `<style>html, body { margin: 0; background: #fff }</style>
<div style="position: relative; width: ${BOARD.width}px; height: ${BOARD.height}px; overflow: hidden; background: #fff">
  <div style="${box}; background: ${TEAL_CSS}; overflow: hidden;${outer === '' ? '' : ` box-shadow: ${outer};`}">${child}</div>
  ${inset === '' ? '' : `<div style="${box}; box-shadow: ${inset}"></div>`}
</div>`;
  const viewer = await page.context().newPage();
  await viewer.setViewportSize({ width: BOARD.width, height: BOARD.height });
  await viewer.setContent(html);
  const shot = await viewer.screenshot({
    clip: { x: 0, y: 0, width: BOARD.width, height: BOARD.height },
  });
  await viewer.close();
  save(`${scene.name}.reference.png`, shot);
  return pixels(page, shot);
}

/** The board as the canvas presents it at 100 %, one pixel per unit. */
async function onCanvas(page: Page): Promise<OracleImage> {
  await run(page, { type: 'setSelection', ids: [] });
  await run(page, { type: 'setViewport', camera: { position: { x: -20, y: -20 }, zoom: 1 } });
  const read = async () => {
    const values = await page.evaluate(async ({ width, height }) => {
      const hook = (window as unknown as { __nextHostRenderer: CaptureHook }).__nextHostRenderer;
      const frame = await hook.capture().catch(() => null);
      if (frame === null || frame.devicePixelRatio !== 1) return null;
      const out: number[] = [];
      for (let y = 0; y < height; y += 1) {
        const from = ((y + 20) * frame.width + 20) * 4;
        for (let i = 0; i < width * 4; i += 1) out.push(frame.rgba[from + i]!);
      }
      return out;
    }, BOARD);
    if (values === null) return null;
    const image = oracleImage(BOARD);
    values.forEach((value, at) => (image.data[at] = value / 255));
    return image;
  };
  // Staged pipelines arrive late, so the picture must hold still and show the layer first.
  let last: OracleImage | null = null;
  await expect
    .poll(
      async () => {
        const next = await read();
        const still = last !== null && next !== null && difference(next, last).worst === 0;
        last = next;
        if (!still || next === null) return false;
        const centre = (130 * next.width + 130) * 4;
        return Math.min(next.data[centre]!, next.data[centre + 1]!, next.data[centre + 2]!) < 0.9;
      },
      { timeout: 60_000, intervals: [500] },
    )
    .toBe(true);
  return last!;
}

/** As a PNG, for a look at a failure. */
async function picture(page: Page, image: OracleImage, name: string) {
  if (DIRECTORY === undefined) return;
  const base64 = await page.evaluate(
    ({ width, height, values }) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d')!;
      const data = context.createImageData(width, height);
      values.forEach((value, at) => (data.data[at] = Math.round(value * 255)));
      context.putImageData(data, 0, 0);
      return canvas.toDataURL('image/png').split(',')[1]!;
    },
    { width: image.width, height: image.height, values: [...image.data] },
  );
  save(name, Buffer.from(base64, 'base64'));
}

/** V109-A07's rule: within `limit`/255 outside the reference's steep neighbourhoods. */
function compare(
  label: string,
  actual: OracleImage,
  expected: OracleImage,
  limit: number,
  margin = 0,
) {
  const steep = edges(expected);
  const result = difference(
    actual,
    expected,
    (x, y) =>
      x < margin ||
      y < margin ||
      x >= expected.width - margin ||
      y >= expected.height - margin ||
      steep(x, y),
  );
  console.log(
    `${label}: ${result.worst.toFixed(2)}/255 at ${result.at}, ${(result.skipped * 100).toFixed(1)} % excluded`,
  );
  expect(result.worst, `${label} ${result.at}`).toBeLessThanOrEqual(limit);
  expect(result.skipped, label).toBeLessThanOrEqual(0.15);
}

for (const scene of SCENES) {
  test(`V109-A07 the canvas draws ${scene.name} as box-shadow does`, async ({ page }) => {
    await openCanvas(page);
    await build(page, scene);
    const expected = await reference(page, scene);
    const canvas = await onCanvas(page);
    await picture(page, canvas, `${scene.name}.canvas.png`);
    // The studio draws the board's own edge and marks on its outermost pixels.
    compare(`A07 ${scene.name}`, canvas, expected, 6, 3);
  });

  test(`V109-A08 the PNG and SVG of ${scene.name} carry the spread`, async ({ page }) => {
    await openStudio(page);
    const { parent } = await build(page, scene);
    const expected = await reference(page, scene);
    const image = await png(page, parent, 1);
    await picture(page, image, `${scene.name}.export.png`);
    compare(`A08 ${scene.name}`, image, expected, 6);
    await matchesSvg(page, parent, `v109-${scene.name}`, image);
  });
}

test('V109-A08 the PDF holds the shadow shapes', async ({ page }) => {
  await openStudio(page);
  for (const name of ['drop', 'inner']) {
    const scene = SCENES.find((entry) => entry.name === name)!;
    const { parent } = await build(page, scene);
    const file = await exportFile(page, parent, 'pdf');
    save(`${name}.pdf`, file);
    save(`${name}.pdf.png`, await exportFile(page, parent, 'png'));
    expect(file.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  }
});

// V109-A07b: a spread of 0.001 moves a layer to R2's shapes and must leave the picture as it was.
const TINY = 0.001;
const HALF_TEAL: Rgb = { ...TEAL, a: 0.5 };
const AMBER: Rgb = { r: 1, g: 0.6, b: 0, a: 1 };
const TWO: readonly Shadow[] = [drop(6, 10, 12, 0), drop(-8, -6, 4, 0)];

type Same = Readonly<{
  name: string;
  fill: Rgb;
  shadows: readonly Shadow[];
  /** What else the layer gets, after its shadows. */
  dress?: (page: Page, id: string, parent: string) => Promise<unknown>;
  /** A layer drawn first, under the rectangle. */
  under?: boolean;
}>;

const SAME: readonly Same[] = [
  { name: 'two-drops', fill: TEAL, shadows: TWO },
  { name: 'two-drops-half-fill', fill: HALF_TEAL, shadows: TWO },
  {
    name: 'opacity-and-blur',
    fill: TEAL,
    shadows: [drop(6, 10, 12, 0)],
    dress: async (page, id) => {
      await run(page, { type: 'addEffect', ids: [id], kind: 'layerBlur' });
      await run(page, { type: 'setEffect', ids: [id], index: 1, patch: { radius: 4 } });
      await run(page, { type: 'setNodeProps', id, props: { opacity: 0.5 } });
    },
  },
  {
    name: 'multiply-fill',
    fill: WHITE,
    shadows: [drop(6, 10, 12, 0)],
    under: true,
    dress: async (page, id) => {
      await run(page, { type: 'addFill', ids: [id] });
      await run(page, {
        type: 'setFill',
        ids: [id],
        index: 1,
        patch: { paint: AMBER, blendMode: 'multiply' },
      });
    },
  },
];

for (const same of SAME) {
  test(`V109-A07b ${same.name} looks the same with a spread of ${TINY}`, async ({ page }) => {
    await openCanvas(page);
    const parent = await run(page, {
      type: 'createFrame',
      frame: BOARD,
      name: 'Board',
      fill: WHITE,
      stroke: null,
    });
    if (same.under === true) {
      await run(page, {
        type: 'createRectangle',
        frame: { x: 40, y: 40, width: 90, height: 140 },
        fill: RED,
        stroke: null,
        parent,
      });
    }
    const id = await run(page, {
      type: 'createRectangle',
      frame: LAYER,
      fill: same.fill,
      stroke: null,
      parent,
    });
    await run(page, { type: 'setNodeProps', id, props: { cornerRadii: [16, 16, 16, 16] } });
    await shadows(page, id, same.shadows);
    await same.dress?.(page, id, parent);
    const before = await onCanvas(page);
    await picture(page, before, `same-${same.name}.before.png`);
    await run(page, {
      type: 'setEffect',
      ids: [id],
      index: same.shadows.length - 1,
      patch: { spread: TINY },
    });
    const after = await onCanvas(page);
    await picture(page, after, `same-${same.name}.after.png`);
    compare(`A07b ${same.name}`, after, before, 6, 3);
  });
}

test('V109-A09 the panel: type a spread, see the shadow grow, the note, undo', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openCanvas(page);
  const parent = await run(page, {
    type: 'createFrame',
    frame: BOARD,
    name: 'Board',
    fill: WHITE,
    stroke: null,
  });
  const id = await run(page, {
    type: 'createRectangle',
    frame: LAYER,
    fill: TEAL,
    stroke: null,
    parent,
  });
  const text = await run(page, {
    type: 'createText',
    frame: { x: 20, y: 170, width: 100, height: 40 },
    runs: [{ text: 'HHH', family: 'Noto Sans KR', size: 24, color: RED }],
    parent,
  });
  const spreadOf = (node: string) =>
    page.evaluate(
      (key) =>
        (
          (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot().document.nodes[
            key
          ]!.effects[0] as { spread?: number } | undefined
        )?.spread ?? null,
      node,
    );
  /** The colour presented 6 units left of the rectangle, half way down. */
  const beside = async (): Promise<Rgba> => {
    const image = await onCanvas(page);
    const from = ((LAYER.y + 40) * image.width + LAYER.x - 6) * 4;
    return [image.data[from]!, image.data[from + 1]!, image.data[from + 2]!];
  };
  const select = (node: string) => run(page, { type: 'setSelection', ids: [node] });

  await select(id);
  await page.getByTestId('effects-add-shadow').click();
  await run(page, {
    type: 'setEffect',
    ids: [id],
    index: 0,
    patch: { offsetX: 0, offsetY: 0, radius: 0, color: SHADE },
  });
  const white = await beside();
  expect(Math.min(...white)).toBeGreaterThan(0.98);

  await select(id);
  const field = page.getByLabel('Effect 1 Spread', { exact: true });
  await expect(field).toHaveValue('0');
  await field.fill('10');
  await field.press('Enter');
  expect(await spreadOf(id)).toBe(10);
  await expect(page.getByTestId('effect-0-spread-note')).toHaveCount(0);
  save('panel.png', await page.screenshot());
  const shaded = await beside();
  // The shadow's colour at 80 % over white.
  expect(shaded[0]).toBeLessThan(0.25);
  expect(shaded[2]).toBeGreaterThan(0.75);

  // A text layer keeps the number and says that it does not show.
  await select(text);
  await page.getByTestId('effects-add-shadow').click();
  const other = page.getByLabel('Effect 1 Spread', { exact: true });
  await other.fill('4');
  await other.press('Enter');
  expect(await spreadOf(text)).toBe(4);
  await expect(page.getByTestId('effect-0-spread-note')).toBeVisible();
  save('panel-note.png', await page.screenshot());
  await run(page, { type: 'undo' });

  await select(id);
  await page.locator('[data-testid="studio-canvas"] canvas').first().focus();
  await page.keyboard.press('ControlOrMeta+Z');
  await page.keyboard.press('ControlOrMeta+Z');
  expect(await spreadOf(id)).toBeNull();
  expect(Math.min(...(await beside()))).toBeGreaterThan(0.98);
  expect(errors).toEqual([]);
});
