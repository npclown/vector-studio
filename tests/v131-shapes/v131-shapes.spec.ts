import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { exportFile, pixels } from '../v30-export/support.js';
import {
  box,
  canvas,
  documentOf,
  home,
  ok,
  open,
  paint,
  pointAt,
  read,
  ready,
  shows,
  WHITE,
  type Hook,
  type Spot,
} from '../v129-editable-booleans/support.js';

// V-131 contract (docs/plans/viz-v131-editable-polygons-arcs-contract.md), units U2 and U3, V131-A11, A12,
// A14 and A15: polygons and arcs made and changed with the studio's own controls. Runs in
// playwright.v131-shapes.config.ts (headed Chrome and Edge, or the headless smoke project).
// V131_SHOTS names a folder for the screenshots and the exported files.

/** The default fill of a new shape (V-60). */
const GREEN = { r: 43 / 255, g: 138 / 255, b: 62 / 255, a: 1 };

function board() {
  const { add, document } = documentOf(['board']);
  add('board', 'page', 'frame', box(0, 0, 440, 340), { children: [], ...paint(WHITE) });
  return document;
}
async function shoot(page: Page, name: string) {
  const folder = process.env.V131_SHOTS;
  if (folder === undefined) return;
  await page.screenshot({ path: path.join(folder, `${name}-${test.info().project.name}.png`) });
}

const field = (page: Page, label: string) =>
  page.getByTestId('property-panel').getByRole('textbox', { name: label, exact: true });
const depth = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot().history.undoDepth,
  );
/** Types `text` in a field and presses Enter; the field then shows `shown`. */
async function type(page: Page, label: string, text: string, shown = text) {
  await field(page, label).fill(text);
  await page.keyboard.press('Enter');
  await expect(field(page, label)).toHaveValue(shown);
}
async function values(page: Page, start: string, sweep: string, ratio: string) {
  await expect(field(page, 'Start')).toHaveValue(start);
  await expect(field(page, 'Sweep')).toHaveValue(sweep);
  await expect(field(page, 'Ratio')).toHaveValue(ratio);
}
/** Picks a tool in the toolbar and drags its box; the ID of what it drew. */
async function draw(
  page: Page,
  tool: 'polygon' | 'ellipse',
  from: readonly [number, number],
  to: readonly [number, number],
) {
  await page.getByTestId(`tool-${tool}`).click();
  await page.mouse.move(...(await pointAt(page, ...from)));
  await page.mouse.down();
  await page.mouse.move(...(await pointAt(page, ...to)), { steps: 8 });
  await page.mouse.up();
  const { selection } = await read(page);
  expect(selection).toHaveLength(1);
  return selection[0]!;
}
const shapeOf = async (page: Page, id: string) => (await read(page)).nodes[id];

/** `shows` without a selection, whose arc handles lie on the shape. */
async function bare(page: Page, spots: readonly Spot[]) {
  const { selection } = await read(page);
  await ok(page, { type: 'setSelection', ids: [] });
  await shows(page, spots);
  await ok(page, { type: 'setSelection', ids: selection });
}

test('V131-A12 a polygon and an ellipse are drawn, shaped, flipped, stored and exported', async ({
  page,
}) => {
  await open(page, board());
  await ok(page, { type: 'setSnapping', enabled: false });

  // A triangle that becomes a hexagon.
  const polygon = await draw(page, 'polygon', [20, 20], [140, 140]);
  await expect(field(page, 'Sides')).toHaveValue('3');
  await bare(page, [
    [80, 90, GREEN],
    [36, 65, WHITE],
  ]);
  await type(page, 'Sides', '6');
  expect(await shapeOf(page, polygon)).toMatchObject({
    type: 'path',
    name: 'Polygon',
    shape: { kind: 'polygon', sides: 6 },
  });
  const hexagon: readonly Spot[] = [
    [80, 90, GREEN],
    [36, 65, GREEN],
    [30, 32, WHITE],
  ];
  await bare(page, hexagon);
  await shoot(page, 'v131-u2-hexagon');

  // An ellipse that becomes a slice, and then a part of a ring.
  const round = await draw(page, 'ellipse', [200, 20], [360, 140]);
  expect((await shapeOf(page, round))!.type).toBe('ellipse');
  await values(page, '0', '360', '0');
  await bare(page, [
    [280, 80, GREEN],
    [240, 60, GREEN],
  ]);
  await type(page, 'Sweep', '90');
  expect(await shapeOf(page, round)).toMatchObject({
    type: 'path',
    name: 'Ellipse',
    shape: { kind: 'arc', start: 0, sweep: 90, ratio: 0 },
  });
  await bare(page, [
    [295, 88, GREEN],
    [335, 102, GREEN],
    [240, 60, WHITE],
    [240, 100, WHITE],
  ]);
  await shoot(page, 'v131-u2-slice');
  await type(page, 'Ratio', '50');
  await bare(page, [
    [295, 88, WHITE],
    [335, 102, GREEN],
    [240, 60, WHITE],
  ]);
  await type(page, 'Sweep', '360');
  await bare(page, [
    [280, 80, WHITE],
    [225, 102, GREEN],
    [335, 102, GREEN],
    [335, 58, GREEN],
  ]);
  await shoot(page, 'v131-u2-ring');

  // Flipped, the fields show the region that is drawn.
  await type(page, 'Sweep', '90');
  await page.getByTestId('flip-horizontal').click();
  await values(page, '90', '90', '50');
  const band: readonly Spot[] = [
    [225, 102, GREEN],
    [335, 102, WHITE],
    [265, 88, WHITE],
  ];
  await bare(page, band);
  await shoot(page, 'v131-u2-flipped');

  // Stored and read back, with the fields.
  const before = await read(page);
  const written = () =>
    page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  await expect.poll(written).toBe(true);
  await page.reload();
  await ready(page);
  const after = await read(page);
  expect([after.id, after.nodes]).toEqual([before.id, before.nodes]);
  await home(page);
  await bare(page, [...hexagon, ...band]);
  await ok(page, { type: 'setSelection', ids: [round] });
  await values(page, '90', '90', '50');
  await ok(page, { type: 'setSelection', ids: [polygon] });
  await expect(field(page, 'Sides')).toHaveValue('6');

  // The exported picture has the same colours at the same places.
  const png = await exportFile(page, 'board', 'png');
  const picture = await pixels(page, png);
  expect([picture.width, picture.height]).toEqual([440, 340]);
  for (const [x, y, { r, g, b }] of [...hexagon, ...band]) {
    const at = (y * picture.width + x) * 4;
    [r, g, b].forEach((wanted, channel) => {
      const off = Math.abs(picture.data[at + channel]! - wanted) * 255;
      expect(off, `${x}, ${y}`).toBeLessThanOrEqual(3);
    });
  }
  // The SVG, drawn by the browser, too.
  const svg = (await exportFile(page, 'board', 'svg')).toString('utf8');
  // The artboard's white background is the third path.
  expect(svg.match(/<path/gu)).toHaveLength(3);
  const drawn = await page.evaluate(
    async ({ text, points }) => {
      const image = new Image();
      image.src = `data:image/svg+xml,${encodeURIComponent(text)}`;
      await image.decode();
      const target = document.createElement('canvas');
      [target.width, target.height] = [440, 340];
      const context = target.getContext('2d')!;
      context.drawImage(image, 0, 0, 440, 340);
      return points.map(([x, y]) => [...context.getImageData(x!, y!, 1, 1).data.slice(0, 3)]);
    },
    { text: svg, points: [...hexagon, ...band].map(([x, y]) => [x, y]) },
  );
  [...hexagon, ...band].forEach(([x, y, { r, g, b }], i) => {
    [r, g, b].forEach((wanted, channel) => {
      const off = Math.abs(drawn[i]![channel]! - wanted * 255);
      expect(off, `${x}, ${y}`).toBeLessThanOrEqual(3);
    });
  });
});

test('V131-A11 the fields take calculations and arrow keys, and refuse what is out of range', async ({
  page,
}) => {
  await open(page, board());
  await ok(page, { type: 'setSnapping', enabled: false });
  const round = await draw(page, 'ellipse', [200, 20], [360, 140]);

  /** `steps` undo steps come from `edit`, and the field shows `shown`. */
  const edits = async (
    label: string,
    edit: () => Promise<unknown>,
    shown: string,
    steps: number,
    invalid = false,
  ) => {
    const before = await depth(page);
    await edit();
    await expect(field(page, label)).toHaveValue(shown);
    await expect(field(page, label)).toHaveAttribute('aria-invalid', String(invalid));
    expect(await depth(page), `${label} ${shown}`).toBe(before + steps);
  };
  const enter = (label: string, text: string) => async () => {
    await field(page, label).fill(text);
    await page.keyboard.press('Enter');
  };
  const press = (label: string, key: string) => async () => {
    await field(page, label).focus();
    await page.keyboard.press(key);
  };

  // Nothing is sent for the values a plain ellipse shows.
  await edits('Start', enter('Start', '360'), '0', 0);
  await edits('Sweep', enter('Sweep', '180*2'), '360', 0);
  await edits('Ratio', enter('Ratio', '0%'), '0', 0);
  expect((await shapeOf(page, round))!.type).toBe('ellipse');

  await edits('Start', enter('Start', '45'), '45', 1);
  expect((await shapeOf(page, round))!.type).toBe('path');
  await edits('Start', enter('Start', '-45'), '315', 1);
  await edits('Start', press('Start', 'ArrowUp'), '316', 1);
  await edits('Start', press('Start', 'Shift+ArrowUp'), '331', 1);
  await edits('Start', press('Start', 'Shift+ArrowDown'), '316', 1);
  await edits('Start', enter('Start', '359.5'), '359.5', 1);
  await edits('Start', press('Start', 'ArrowUp'), '359.5', 0);
  await edits('Sweep', enter('Sweep', '360/4'), '90', 1);
  await edits('Sweep', press('Sweep', 'Shift+ArrowDown'), '75', 1);
  await edits('Sweep', enter('Sweep', '361'), '361', 0, true);
  await edits('Sweep', enter('Sweep', '0'), '0', 0, true);
  await edits('Sweep', enter('Sweep', ''), '', 0, true);
  await edits('Ratio', enter('Ratio', '20+5'), '25', 1);
  await edits('Ratio', press('Ratio', 'Shift+ArrowUp'), '35', 1);
  await edits('Ratio', enter('Ratio', '100'), '100', 0, true);
  // On blur too.
  await edits(
    'Ratio',
    async () => {
      await field(page, 'Ratio').fill('40');
      await field(page, 'Start').focus();
    },
    '40',
    1,
  );
  await canvas(page).focus();
  await page.keyboard.press('ControlOrMeta+Z');
  await expect(field(page, 'Ratio')).toHaveValue('35');

  const polygon = await draw(page, 'polygon', [20, 20], [140, 140]);
  await edits('Sides', enter('Sides', '2*4'), '8', 1);
  await edits('Sides', press('Sides', 'ArrowUp'), '9', 1);
  await edits('Sides', press('Sides', 'Shift+ArrowUp'), '19', 1);
  await edits('Sides', enter('Sides', '61'), '61', 0, true);
  await edits('Sides', enter('Sides', '4.5'), '4.5', 0, true);
  await edits('Sides', enter('Sides', '3'), '3', 1);
  await edits('Sides', press('Sides', 'ArrowDown'), '3', 0);

  // The layer list says what the shapes are, and a search by name finds them.
  await page.getByTestId('layer-toggle-board').click();
  await expect(page.getByTestId(`layer-${round}`)).toContainText('ellipse');
  await expect(page.getByTestId(`layer-${polygon}`)).toContainText('polygon');
  await page.getByTestId('layer-search').fill('ellipse');
  await expect(page.getByTestId(`layer-${round}`)).toBeVisible();
  await expect(page.getByTestId(`layer-${polygon}`)).toHaveCount(0);
  await page.getByTestId('layer-search-clear').click();

  // Two layers have no such fields; neither has a polygon whose points were edited (L3, E4).
  await ok(page, { type: 'setSelection', ids: [round, polygon] });
  await expect(field(page, 'Sides')).toHaveCount(0);
  await expect(field(page, 'Sweep')).toHaveCount(0);
  await ok(page, { type: 'setSelection', ids: [polygon] });
  await page.mouse.dblclick(...(await pointAt(page, 80, 110)));
  await expect(field(page, 'Sides')).toHaveValue('3');
  await page.mouse.move(...(await pointAt(page, 80, 20)));
  await page.mouse.down();
  await page.mouse.move(...(await pointAt(page, 100, 30)), { steps: 6 });
  await page.mouse.up();
  await expect(field(page, 'Sides')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId(`layer-${polygon}`)).toContainText('path');
});

test('V131-A12 the document of every fixture opens, draws and shows its fields', async ({
  page,
}) => {
  const text = readFileSync(
    path.resolve(import.meta.dirname, '../fixtures/v131/page.json'),
    'utf8',
  );
  await open(page, JSON.parse(text));
  const { nodes } = await read(page);
  expect(nodes['styled-arc']).toMatchObject({
    shape: { kind: 'arc', start: 30, sweep: 200, ratio: 0.4 },
  });
  await ok(page, { type: 'setSelection', ids: ['styled-arc'] });
  await values(page, '30', '200', '40');
  // Out of step: the path of a triangle beside the recipe of a square (O3).
  await ok(page, { type: 'setSelection', ids: ['out-of-step'] });
  await expect(field(page, 'Sides')).toHaveValue('4');
  await ok(page, { type: 'setSelection', ids: [] });
  // The first fixture, a triangle, and the same one turned.
  const drawn = { r: 0.5, g: 0, b: 0, a: 1 };
  await shows(page, [
    [30, 40, drawn],
    [270, 30, drawn],
  ]);
  await ok(page, { type: 'zoomTo', target: 'fit' });
  if (process.env.V131_SHOTS !== undefined) {
    // The next frames, with every shape's mesh.
    await page.waitForTimeout(1500);
    await shoot(page, 'v131-u2-every');
  }
});

test('V131-A14 the arc handles are dragged on an ellipse and on a turned, stretched arc', async ({
  page,
}) => {
  await open(page, board());
  await ok(page, { type: 'setSnapping', enabled: false });
  const dots = page.getByTestId('arc-handle');
  /** Drags a handle's disc by a movement on the screen. */
  const drag = async (name: string, dx: number, dy: number, modifier?: 'Shift') => {
    const at = (await page
      .locator(`[data-testid="arc-handle"][data-handle="${name}"]`)
      .boundingBox())!;
    const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
    await page.mouse.move(x, y);
    await expect(page.locator('[data-cursor="arc"]')).toHaveCount(1);
    if (modifier !== undefined) await page.keyboard.down(modifier);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 8 });
    await page.mouse.up();
    if (modifier !== undefined) await page.keyboard.up(modifier);
  };

  // A circle of radius 60 about (280, 80): the handles are at half the radius.
  const round = await draw(page, 'ellipse', [220, 20], [340, 140]);
  await expect(dots).toHaveCount(3);
  // The first drawing is there before the screenshots.
  await bare(page, [[280, 80, GREEN]]);
  await shoot(page, 'v131-u3-ellipse');
  const before = await depth(page);
  // From three o'clock to six o'clock.
  await drag('end', -30, 30);
  await values(page, '0', '90', '0');
  expect(await depth(page)).toBe(before + 1);
  expect(await shapeOf(page, round)).toMatchObject({
    type: 'path',
    shape: { kind: 'arc', start: 0, sweep: 90, ratio: 0 },
  });
  await bare(page, [
    [305, 105, GREEN],
    [255, 105, WHITE],
    [255, 55, WHITE],
  ]);
  await shoot(page, 'v131-u3-slice');
  // The start from three o'clock to twelve o'clock.
  await drag('start', -30, -30);
  await values(page, '270', '180', '0');
  // The hole, along the middle of the arc.
  await drag('ratio', 24, 0);
  await values(page, '270', '180', '40');
  await shoot(page, 'v131-u3-band');
  await bare(page, [
    [320, 80, GREEN],
    [295, 80, WHITE],
    [240, 80, WHITE],
  ]);
  // With Shift the end stops at steps of 15 degrees; it stands at six o'clock, 42 below the centre.
  await drag('end', -20, -4, 'Shift');
  await values(page, '270', '210', '40');
  await canvas(page).focus();
  await page.keyboard.press('ControlOrMeta+Z');
  await values(page, '270', '180', '40');
  // Escape takes a drag back.
  const [x, y] = await pointAt(page, 280, 80);
  await page.mouse.move(x, y + 42);
  await page.mouse.down();
  await page.mouse.move(x - 40, y, { steps: 4 });
  await expect(field(page, 'Sweep')).toHaveValue('270');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await values(page, '270', '180', '40');

  // Turned by 30 degrees and stretched to 200 x 100.
  const [turned] = await page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const result = editor.execute({
      type: 'createShape',
      frame: { x: 60, y: 190, width: 200, height: 100 },
      rotation: Math.PI / 6,
      shape: { kind: 'arc', start: 0, sweep: 120, ratio: 0.5 },
    });
    return result.ok ? result.ids : [];
  });
  await ok(page, { type: 'setSelection', ids: [turned!] });
  await expect(dots).toHaveCount(3);
  await values(page, '0', '120', '50');
  // The page point at an angle and a radius fraction of the stretched, turned circle.
  const spot = (degrees: number, fraction: number) => {
    const angle = (degrees * Math.PI) / 180;
    const [u, v] = [100 * fraction * Math.cos(angle), 50 * fraction * Math.sin(angle)];
    const [cos, sin] = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)];
    return [160 + u * cos - v * sin, 240 + u * sin + v * cos] as const;
  };
  const between = (from: readonly [number, number], to: readonly [number, number]) =>
    [to[0] - from[0], to[1] - from[1]] as const;
  // The inset of 16 pixels keeps them at 0.68 of the radius.
  await drag('end', ...between(spot(120, 0.68), spot(210, 0.68)));
  await values(page, '0', '210', '50');
  await drag('start', ...between(spot(0, 0.68), spot(30, 0.68)));
  await values(page, '30', '180', '50');
  await drag('ratio', ...between(spot(120, 0.5), spot(120, 0.3)));
  await values(page, '30', '180', '30');
  await shoot(page, 'v131-u3-turned');
  await bare(page, [
    [...spot(120, 0.65), GREEN],
    [...spot(60, 0.8), GREEN],
    [...spot(120, 0.15), WHITE],
    [...spot(300, 0.6), WHITE],
  ]);
});

test('V131-A15 the section stands in view below Align and shows its own refusals', async ({
  page,
}) => {
  await open(page, board());
  const round = await draw(page, 'ellipse', [200, 20], [360, 140]);
  const section = page.getByRole('group', { name: 'Arc', exact: true });
  await expect(section).toBeInViewport({ ratio: 1 });
  const [align, arc, fill] = await Promise.all(
    ['Align', 'Arc', 'Fill'].map(
      async (name) => (await page.getByRole('group', { name, exact: true }).first().boundingBox())!,
    ),
  );
  expect(align!.y).toBeLessThan(arc!.y);
  expect(arc!.y).toBeLessThan(fill!.y);
  await bare(page, [[280, 80, GREEN]]);
  await shoot(page, 'v131-u3-panel');

  /** The next change of a shape is refused. */
  const refuseNext = () =>
    page.evaluate(() => {
      const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
      const execute = editor.execute.bind(editor);
      const set = (value: typeof execute) =>
        Object.defineProperty(editor, 'execute', { configurable: true, writable: true, value });
      set((command) => {
        if (command.type !== 'setNodeShape') return execute(command);
        set(execute);
        return { ok: false, code: 'editor.gesture-active' };
      });
    });
  const refusal = section.getByTestId('shape-refusal');
  const enter = async (text: string) => {
    await field(page, 'Sweep').fill(text);
    await page.keyboard.press('Enter');
  };
  await refuseNext();
  await enter('90');
  await expect(refusal).toHaveText('editor.gesture-active');
  await expect(page.getByTestId('property-refusal')).toHaveCount(0);
  await enter('120');
  await expect(refusal).toHaveCount(0);
  await refuseNext();
  await enter('90');
  await expect(refusal).toBeVisible();
  await ok(page, { type: 'setSelection', ids: [] });
  await ok(page, { type: 'setSelection', ids: [round] });
  await expect(section).toBeVisible();
  await expect(refusal).toHaveCount(0);
});
