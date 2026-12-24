import type { Command, Editor, Gradient, PagePoint, TextNodeV8 } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-91 contract (docs/plans/viz-v91-gradient-handles-contract.md), V91-A06: in the studio, a
// gradient's ends and stops dragged with the mouse, the presented canvas read against the
// gradient, and the focus after stops are removed with the keyboard. Runs in
// playwright.v91-gradient-handles.config.ts.

type Hook = Readonly<{ editor: Editor }>;
type Frame = Readonly<{ width: number; devicePixelRatio: number; rgba: ArrayLike<number> }>;
type Hooks = Readonly<{
  __p5Host: Hook;
  __nextHostRenderer: Readonly<{ capture: () => Promise<Frame> }>;
}>;

const RED = { r: 1, g: 0, b: 0, a: 1 };
const BLUE = { r: 0, g: 0, b: 1, a: 1 };
const paint = (kind: Gradient['kind'], transform: Gradient['transform']): Gradient => ({
  kind,
  transform,
  stops: [
    { offset: 0, color: RED },
    { offset: 1, color: BLUE },
  ],
  spread: 'pad',
});

async function ok(page: Page, command: Command): Promise<readonly string[]> {
  const result = await page.evaluate((text: string) => {
    const { editor } = (window as unknown as Hooks).__p5Host;
    const value = editor.execute(JSON.parse(text) as Command);
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.ids;
}

const state = (page: Page) =>
  page.evaluate(() => {
    const { editor } = (window as unknown as Hooks).__p5Host;
    const { history, gradientEdit, textEdit, selection, document, activePage } =
      editor.getSnapshot();
    return {
      undo: history.undoDepth,
      mode: gradientEdit,
      text: textEdit === null ? null : [textEdit.anchor, textEdit.focus],
      selection: [...selection],
      guides: document.pages.find((entry) => entry.id === activePage)!.guides ?? [],
      overlay: editor.query({ type: 'gradientOverlay' }),
    };
  });

/** The fill of a shape, and the presented colours at page points. */
const fillOf = (page: Page, id: string) =>
  page.evaluate((key) => {
    const { editor } = (window as unknown as Hooks).__p5Host;
    const node = editor.getSnapshot().document.nodes[key]!;
    return ('fills' in node ? node.fills[0]!.paint : null) as Gradient;
  }, id);
const pixels = (page: Page, at: readonly PagePoint[]) =>
  page.evaluate(async (list) => {
    const hooks = window as unknown as Hooks;
    const { position, zoom } = hooks.__p5Host.editor.getSnapshot().viewport;
    const frame = await hooks.__nextHostRenderer.capture().catch(() => null);
    if (frame === null) return [];
    return list.map((p) => {
      const x = Math.floor((p.x - position.x) * zoom * frame.devicePixelRatio);
      const y = Math.floor((p.y - position.y) * zoom * frame.devicePixelRatio);
      return [0, 1, 2].map((lane) => frame.rgba[(y * frame.width + x) * 4 + lane]!);
    });
  }, at);

/** The canvas shows `share` of the way from red to blue at each point, to within 6 of 255. */
const shows = (page: Page, points: readonly (readonly [number, number, number])[]) =>
  expect
    .poll(
      async () => {
        const read = await pixels(
          page,
          points.map(([x, y]) => ({ x, y })),
        );
        return Math.max(
          read.length === 0 ? 999 : 0,
          ...read.flatMap(([r, g, b], index) => {
            const share = points[index]![2];
            return [Math.abs(r! - 255 * (1 - share)), g!, Math.abs(b! - 255 * share)];
          }),
        );
      },
      { timeout: 60_000 },
    )
    .toBeLessThanOrEqual(6);

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?test=1&layout=studio');
  await page.waitForFunction(
    () => {
      const hooks = window as unknown as Partial<Hooks>;
      return hooks.__p5Host !== undefined && hooks.__nextHostRenderer !== undefined;
    },
    undefined,
    { timeout: 60_000 },
  );
  await ok(page, { type: 'setViewport', camera: { position: { x: -50, y: 0 }, zoom: 1 } });
  const canvas = page.locator('[data-testid="studio-canvas"] canvas').first();
  const box = (await canvas.boundingBox())!;
  const border = await canvas.evaluate((element) => element.clientLeft);
  const move = (p: PagePoint, steps = 1) =>
    page.mouse.move(box.x + border + p.x + 50, box.y + border + p.y, { steps });
  const drag = async (from: PagePoint, to: PagePoint) => {
    await move(from);
    await page.mouse.down();
    await move(to, 6);
    await page.mouse.up();
  };
  const press = async (p: PagePoint) => {
    await move(p);
    await page.mouse.down();
    await page.mouse.up();
  };
  return { errors, move, drag, press };
}

test('V91-A06 the ends and the stops of a shape', async ({ page }) => {
  const { errors, move, drag, press } = await open(page);
  const [id] = await ok(page, {
    type: 'createRectangle',
    frame: { x: 100, y: 100, width: 200, height: 200 },
  });
  const start = paint('linear', [1, 0, 0, 1, 0, 0]);
  await ok(page, { type: 'setStyle', ids: [id!], style: { fill: start } });
  const pageId = await page.evaluate(
    () => (window as unknown as Hooks).__p5Host.editor.getSnapshot().activePage,
  );
  await ok(page, { type: 'setGuides', page: pageId, guides: [{ axis: 'x', value: 298 }] });
  await ok(page, { type: 'setSelection', ids: [id!] });
  await shows(page, [
    [150, 200, 0.25],
    [250, 200, 0.75],
    [200, 150, 0.5],
  ]);

  const toggle = page.getByTestId('fill-gradient-edit');
  await expect(toggle).toHaveText('Edit on canvas');
  await toggle.click();
  await expect(toggle).toHaveText('Done');
  await expect(page.getByTestId('gradient-stop')).toHaveCount(2);
  await expect(page.getByTestId('handle')).toHaveCount(0);
  const before = await state(page);

  // The end lies beside a ruler guide; the drag turns the gradient and leaves the guide.
  const host = page.getByTestId('canvas-host');
  await move({ x: 298, y: 100 });
  await expect(host).toHaveCSS('cursor', 'move');
  await drag({ x: 300, y: 100 }, { x: 100, y: 300 });
  await shows(page, [
    [200, 150, 0.25],
    [200, 250, 0.75],
    [150, 200, 0.5],
    [250, 200, 0.5],
  ]);
  let now = await state(page);
  expect(now).toMatchObject({ undo: before.undo + 1, guides: before.guides, mode: before.mode });
  expect(now.overlay!.end.x).toBeCloseTo(100, 6);
  expect(now.overlay!.end.y).toBeCloseTo(300, 6);
  await page.getByTestId('studio').screenshot({ path: test.info().outputPath('linear.png') });

  // The line runs down, so its squares lie to the right. The last stop goes to the middle.
  await drag({ x: 116, y: 300 }, { x: 116, y: 200 });
  await shows(page, [
    [200, 150, 0.5],
    [200, 250, 1],
  ]);
  expect((await fillOf(page, id!)).stops.map((stop) => stop.offset)).toEqual([0, 0.5]);
  expect((await state(page)).undo).toBe(before.undo + 2);

  // The focus is on the canvas after each press, so the keys act there.
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+z');
  await shows(page, [
    [150, 200, 0.25],
    [250, 200, 0.75],
  ]);
  expect(await fillOf(page, id!)).toEqual(start);

  // A near miss keeps the mode; Escape ends it, and so does a press away.
  await press({ x: 200, y: 220 });
  await page.keyboard.press('Delete');
  expect((await state(page)).mode).toEqual(before.mode);
  await page.keyboard.press('Escape');
  now = await state(page);
  expect([now.mode, now.selection]).toEqual([null, [id]]);
  await expect(page.getByTestId('gradient-edit')).toHaveCount(0);
  await expect(page.getByTestId('handle').first()).toBeVisible();
  await toggle.click();
  await press({ x: 420, y: 420 });
  now = await state(page);
  expect([now.mode, now.selection]).toEqual([null, []]);

  // A radial gradient: its start moves all of it.
  const round = paint('radial', [0.5, 0, 0, 0.5, 0.5, 0.5]);
  await ok(page, { type: 'setStyle', ids: [id!], style: { fill: round } });
  await ok(page, { type: 'setSelection', ids: [id!] });
  await shows(page, [
    [250, 200, 0.5],
    [200, 150, 0.5],
  ]);
  await toggle.click();
  await drag({ x: 200, y: 200 }, { x: 150, y: 200 });
  await shows(page, [
    [200, 200, 0.5],
    [150, 250, 0.5],
    [290, 200, 1],
  ]);
  await page.getByTestId('studio').screenshot({ path: test.info().outputPath('radial.png') });
  expect(errors).toEqual([]);
});

test('V91-A06 the selected letters of a text', async ({ page }) => {
  const { errors, drag } = await open(page);
  const green = { r: 0, g: 1, b: 0, a: 1 };
  const [id] = await ok(page, {
    type: 'createText',
    frame: { x: 100, y: 100, width: 0, height: 0 },
    runs: [{ text: 'HHHH', family: 'Arial', size: 80, color: green }],
    sizing: 'autoWidth',
  });
  const color = paint('linear', [1, 0, 0, 1, 0, 0]);
  await ok(page, { type: 'setTextStyle', id: id!, start: 1, end: 3, style: { color } });
  await ok(page, { type: 'enterTextEdit', id: id!, anchor: 1, focus: 3 });
  const toggle = page.getByTestId('text-gradient-edit');
  await toggle.click();
  await expect(toggle).toHaveText('Done');
  const { overlay, mode, text } = await state(page);
  expect([mode?.paint, text]).toEqual([{ kind: 'text', start: 1, end: 3 }, null]);
  await drag(overlay!.end, { x: 100, y: 190 });
  const runs = await page.evaluate((key) => {
    const { editor } = (window as unknown as Hooks).__p5Host;
    return (editor.getSnapshot().document.nodes[key] as TextNodeV8).runs;
  }, id!);
  expect(runs.map((run) => run.text)).toEqual(['H', 'HH', 'H']);
  expect([runs[0]!.color, runs[2]!.color]).toEqual([green, green]);
  const turned = (runs[1]!.color as Gradient).transform;
  expect(turned[0]).toBeCloseTo(0, 6);
  expect(turned[1]).toBeGreaterThan(0.5);
  // In the rows 30 and 65 below the start, 90 long, some pixel lies inside a stem and has the colour.
  for (const down of [30, 65]) {
    const share = (down + 0.5) / 90;
    const row = Array.from({ length: 220 }, (_, x) => ({ x: 100 + x, y: 100 + down }));
    await expect
      .poll(
        async () =>
          Math.min(
            999,
            ...(await pixels(page, row)).map(([r, g, b]) =>
              Math.max(Math.abs(r! - 255 * (1 - share)), g!, Math.abs(b! - 255 * share)),
            ),
          ),
        { timeout: 60_000 },
      )
      .toBeLessThanOrEqual(6);
  }
  await page.getByTestId('studio').screenshot({ path: test.info().outputPath('text.png') });
  await toggle.click();
  expect((await state(page)).mode).toBeNull();
  expect(errors).toEqual([]);
});

const focused = (page: Page) =>
  page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? null);

test('V91-A06 the focus after stops are removed with a key', async ({ page }) => {
  const { errors } = await open(page);
  const four = {
    ...paint('linear', [1, 0, 0, 1, 0, 0]),
    stops: [0, 0.3, 0.6, 1].map((offset) => ({ offset, color: RED })),
  };
  const [id] = await ok(page, {
    type: 'createRectangle',
    frame: { x: 100, y: 100, width: 200, height: 200 },
  });
  await ok(page, { type: 'setStyle', ids: [id!], style: { fill: four } });
  await ok(page, { type: 'setSelection', ids: [id!] });
  const count = async () => (await fillOf(page, id!)).stops.length;
  await page.getByLabel('Remove fill stop 2').focus();
  await page.keyboard.press('Enter');
  expect([await count(), await focused(page)]).toEqual([3, 'Remove fill stop 2']);
  await page.getByLabel('Remove fill stop 3').focus();
  // A held Enter: the presses after the first are repeats.
  for (let i = 0; i < 4; i += 1) await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  expect([await count(), await focused(page)]).toEqual([2, 'Remove fill stop 2']);
  await page.keyboard.press('Space');
  expect([await count(), await focused(page)]).toEqual([1, 'Add fill stop']);
  await page.keyboard.press('Enter');
  expect([await count(), await focused(page)]).toEqual([2, 'Add fill stop']);

  // In text edit the text edit goes on.
  const [letters] = await ok(page, {
    type: 'createText',
    frame: { x: 100, y: 400, width: 0, height: 0 },
    runs: [{ text: 'HHHH', family: 'Arial', size: 60, color: four }],
    sizing: 'autoWidth',
  });
  await ok(page, { type: 'enterTextEdit', id: letters!, anchor: 1, focus: 3 });
  await page.getByLabel('Remove text stop 4').focus();
  for (const next of ['Remove text stop 3', 'Remove text stop 2', 'Add text stop']) {
    await page.keyboard.press('Enter');
    expect([await focused(page), (await state(page)).text]).toEqual([next, [1, 3]]);
  }
  expect(errors).toEqual([]);
});

test('V91-A06 the line on a green, a white and a black layer', async ({ page }) => {
  const { errors } = await open(page);
  const layers = [
    { r: 43 / 255, g: 138 / 255, b: 62 / 255, a: 1 },
    { r: 1, g: 1, b: 1, a: 1 },
    { r: 0, g: 0, b: 0, a: 1 },
  ];
  for (const [index, color] of layers.entries()) {
    const [id] = await ok(page, {
      type: 'createRectangle',
      frame: { x: 100, y: 100, width: 300, height: 200 },
    });
    const flat: Gradient = {
      ...paint('linear', [0.6, 0.5, -0.5, 0.6, 0.2, 0.3]),
      stops: [0, 0.4, 1].map((offset) => ({ offset, color })),
    };
    await ok(page, { type: 'setStyle', ids: [id!], style: { fill: flat } });
    await ok(page, { type: 'enterGradientEdit', id: id!, paint: { kind: 'fill', index: 0 } });
    const wanted = [color.r, color.g, color.b].map((lane) => Math.round(lane * 255));
    await expect
      .poll(async () => (await pixels(page, [{ x: 120, y: 280 }]))[0], { timeout: 60_000 })
      .toEqual(wanted);
    await page
      .getByTestId('studio-canvas')
      .screenshot({ path: test.info().outputPath(`layer-${index}.png`) });
  }
  expect(errors).toEqual([]);
});
