import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-48 contract (docs/plans/viz-v48-layer-drag-contract.md), V48-A04 and A05: dragging rows of the
// layer tree on the next-host studio page with the real mouse. Runs in
// playwright.v48-layer-drag.config.ts (headed Chrome and Edge, or the headless smoke project).

type Hook = Readonly<{ editor: Editor }>;
type Point = Readonly<{ x: number; y: number }>;

const INDENT = 12;
const hookOf = `window.__p5Host.editor`;

async function open(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?test=1&layout=studio');
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.getByTestId('studio')).toBeVisible();
  return errors;
}

async function ok(page: Page, command: Command): Promise<readonly string[]> {
  const result = await page.evaluate((text: string) => {
    const hook = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = hook.editor.execute(JSON.parse(text) as Command);
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.ids;
}

/** Child names of the page or of a container, back first; the selection by name; undo depth. */
async function read(page: Page) {
  return page.evaluate(() => {
    const snapshot = (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot();
    const { document, activePage } = snapshot;
    const name = (id: string) => document.nodes[id]!.name;
    const orders: Record<string, string[]> = {
      page: document.pages.find((entry) => entry.id === activePage)!.children.map(name),
    };
    for (const node of Object.values(document.nodes)) {
      if ('children' in node) orders[node.name] = node.children.map(name);
    }
    return {
      orders,
      selection: snapshot.selection.map(name),
      undo: snapshot.history.undoDepth,
      scope: snapshot.scope,
      ids: Object.fromEntries(Object.values(document.nodes).map((node) => [node.name, node.id])),
    };
  });
}

/** Rectangles `names`, back first, on the active page. */
async function rectangles(page: Page, names: readonly string[]) {
  for (const [at, name] of names.entries()) {
    await ok(page, {
      type: 'createRectangle',
      name,
      frame: { x: at * 30, y: at * 30, width: 80, height: 80 },
    });
  }
}

const group = async (page: Page, names: readonly string[], name: string) => {
  const { ids } = await read(page);
  const [id] = await ok(page, {
    type: 'groupNodes',
    ids: names.map((entry) => ids[entry]!),
    kind: 'group',
  });
  await ok(page, { type: 'setNodeProps', id: id!, props: { name } });
};

/** The client point at `fraction` of the height of the named row, on its name. */
async function at(page: Page, name: string, fraction: number): Promise<Point> {
  const id = (await read(page)).ids[name]!;
  const row = (await page.getByTestId(`layer-${id}`).boundingBox())!;
  const label = (await page.getByTestId(`layer-name-${id}`).boundingBox())!;
  return { x: label.x + 30, y: row.y + row.height * fraction };
}

/**
 * Presses on a row and moves to `to` in one step, without releasing. A stop on the way could rest on
 * a closed group for 600 ms while the page starts WebGPU, which opens it (V48-D6).
 */
async function drag(page: Page, name: string, to: Point) {
  const from = await at(page, name, 0.5);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y);
}

async function drop(page: Page, name: string, over: string, fraction: number, indents = 0) {
  const from = await at(page, name, 0.5);
  const target = await at(page, over, fraction);
  await drag(page, name, { x: from.x + indents * INDENT, y: target.y });
  await page.mouse.up();
}

const row = async (page: Page, name: string) =>
  page.getByTestId(`layer-${(await read(page)).ids[name]!}`);
const line = (page: Page) => page.getByTestId('layer-drop-line');
const select = async (page: Page, names: readonly string[]) => {
  const { ids } = await read(page);
  await ok(page, { type: 'setSelection', ids: names.map((name) => ids[name]!) });
};

test('V48-A04 reorders a row, shows the line, selects the row and undoes in one step', async ({
  page,
}) => {
  const errors = await open(page);
  await rectangles(page, ['a', 'b', 'c']);
  await select(page, []);
  const before = await read(page);
  await drag(page, 'a', await at(page, 'c', 0.2));
  await expect(line(page)).toHaveAttribute('data-gap', '0');
  await expect(await row(page, 'a')).toHaveAttribute('data-dragging', '');
  expect((await read(page)).orders.page).toEqual(['a', 'b', 'c']);
  await page.mouse.up();
  await expect(line(page)).toHaveCount(0);
  const after = await read(page);
  expect(after.orders.page).toEqual(['b', 'c', 'a']);
  expect(after.selection).toEqual(['a']);
  expect(after.undo).toBe(before.undo + 1);
  await ok(page, { type: 'undo' });
  expect((await read(page)).orders.page).toEqual(['a', 'b', 'c']);
  expect(errors).toEqual([]);
});

test('V48-A04 drops inside a closed container, opens it, and drags out by moving left', async ({
  page,
}) => {
  await open(page);
  await rectangles(page, ['a', 'b', 'c', 'd']);
  await group(page, ['b', 'c'], 'G');
  await drag(page, 'a', await at(page, 'G', 0.5));
  await expect(await row(page, 'G')).toHaveAttribute('data-drop', 'inside');
  await expect(line(page)).toHaveCount(0);
  await page.mouse.up();
  let state = await read(page);
  expect(state.orders).toEqual({ page: ['G', 'd'], G: ['b', 'c', 'a'] });
  await expect(await row(page, 'a')).toBeVisible();
  // Straight down from the last child keeps the level, which changes nothing; left leaves the group.
  await drop(page, 'b', 'b', 0.9);
  expect((await read(page)).undo).toBe(state.undo);
  await drop(page, 'b', 'b', 0.9, -1);
  state = await read(page);
  expect(state.orders).toEqual({ page: ['b', 'G', 'd'], G: ['c', 'a'] });
});

test('V48-A04 moves the whole selection, and locked and hidden rows', async ({ page }) => {
  await open(page);
  await rectangles(page, ['a', 'b', 'c', 'd']);
  const { ids } = await read(page);
  await ok(page, { type: 'setLayerState', ids: [ids.a!], locked: true });
  await ok(page, { type: 'setLayerState', ids: [ids.c!], visible: false });
  await select(page, ['a', 'c']);
  await drop(page, 'a', 'd', 0.2);
  const state = await read(page);
  expect(state.orders.page).toEqual(['b', 'd', 'a', 'c']);
  expect(state.selection).toEqual(['a', 'c']);
  // The click the release made did not reduce the selection, and the next click works.
  await page.getByTestId(`layer-name-${ids.b!}`).click();
  expect((await read(page)).selection).toEqual(['b']);
});

test('V48-A04 opens a closed container under a resting pointer', async ({ page }) => {
  await open(page);
  await rectangles(page, ['a', 'b', 'c']);
  await group(page, ['b', 'c'], 'G');
  await drag(page, 'a', await at(page, 'G', 0.5));
  await expect(await row(page, 'c')).toBeVisible();
  const target = await at(page, 'c', 0.9);
  await page.mouse.move(target.x, target.y, { steps: 3 });
  await page.mouse.up();
  expect((await read(page)).orders).toEqual({ page: ['G'], G: ['b', 'a', 'c'] });
});

test('V48-A04 scrolls a long list at its edge while the pressed row leaves the window', async ({
  page,
}) => {
  await open(page);
  const names = Array.from({ length: 150 }, (_, i) => `r${i}`);
  await rectangles(page, names);
  const top = await row(page, 'r149');
  const viewport = page.getByTestId('layer-list-viewport');
  await viewport.evaluate((element) => {
    element.scrollTop = 200;
  });
  const pressed = (await read(page)).ids.r140!;
  // The focused row stays mounted (V-20), so drop the focus the press gives.
  const box = (await viewport.boundingBox())!;
  const from = await at(page, 'r140', 0.5);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, box.y + box.height - 4, { steps: 5 });
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await expect
    .poll(() => viewport.evaluate((e) => e.scrollTop + e.clientHeight >= e.scrollHeight - 1), {
      timeout: 20_000,
    })
    .toBe(true);
  await expect(page.getByTestId(`layer-${pressed}`)).toHaveCount(0);
  await expect(line(page)).toBeVisible();
  const last = await at(page, 'r0', 0.95);
  await page.mouse.move(last.x, last.y);
  await page.mouse.up();
  const { orders } = await read(page);
  expect(orders.page!.slice(0, 2)).toEqual(['r140', 'r0']);
  await expect(top).toHaveCount(1);
});

test('V48-A04 shows the reason of a refused drop and changes nothing', async ({ page }) => {
  await open(page);
  await rectangles(page, ['a', 'b', 'c']);
  const { ids } = await read(page);
  const [symbol] = await ok(page, { type: 'createSymbol', ids: [ids.a!] });
  await ok(page, { type: 'setNodeProps', id: symbol!, props: { name: 'S' } });
  const [instance] = await ok(page, { type: 'createInstance', symbol: symbol! });
  await ok(page, { type: 'setNodeProps', id: instance!, props: { name: 'I' } });
  const before = await read(page);
  await drop(page, 'I', 'S', 0.5);
  await expect(page.getByTestId('layers-refusal')).toHaveText('A component cannot contain itself.');
  const after = await read(page);
  expect(after.orders).toEqual(before.orders);
  expect(after.undo).toBe(before.undo);
});

test('V48-A04 ends without a change on Escape, cancel, a page switch and a far release', async ({
  page,
}) => {
  await open(page);
  await rectangles(page, ['a', 'b', 'c']);
  await select(page, ['a', 'b']);
  const before = await read(page);
  const start = async () => {
    await drag(page, 'a', await at(page, 'c', 0.2));
    await expect(line(page)).toBeVisible();
  };
  const unchanged = async () => {
    await expect(line(page)).toHaveCount(0);
    await page.mouse.up();
    await expect(page.locator('[data-dragging]')).toHaveCount(0);
    expect(await read(page)).toEqual(before);
  };

  // Another key first: it reaches nothing (Delete would remove the selection).
  await start();
  await page.keyboard.press('Delete');
  await expect(line(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await unchanged();

  await start();
  await page.evaluate(() => {
    window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1 }));
  });
  await unchanged();

  // The left button released while the right one stays down sends a move, not a `pointerup`.
  await start();
  await page.evaluate(() => {
    window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, buttons: 2 }));
  });
  await unchanged();

  // A release missed after Escape does not swallow a later click.
  await start();
  await page.keyboard.press('Escape');
  await page.getByTestId(`layer-lock-${before.ids.c!}`).evaluate((element) => {
    window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, buttons: 0 }));
    (element as HTMLElement).click();
  });
  await expect(await row(page, 'c')).toHaveAttribute('data-locked', 'true');
  await ok(page, { type: 'undo' });
  await unchanged();

  await start();
  const { x, y } = (await page.getByTestId('studio-canvas').boundingBox())!;
  await page.mouse.move(x + 300, y + 300);
  await unchanged();

  await start();
  const [other] = await ok(page, { type: 'addPage' });
  const first = await page.evaluate(`${hookOf}.getSnapshot().activePage`);
  await ok(page, { type: 'setActivePage', id: other! });
  await expect(line(page)).toHaveCount(0);
  await page.mouse.up();
  await ok(page, { type: 'setActivePage', id: first as string });
  expect((await read(page)).orders).toEqual(before.orders);
});

test('V48-A04 keeps the drag through a window blur, and follows a document change', async ({
  page,
}) => {
  await open(page);
  await rectangles(page, ['a', 'b', 'c']);
  await drag(page, 'a', await at(page, 'c', 0.2));
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(line(page)).toHaveAttribute('data-gap', '0');
  // A new row under the resting pointer: the same place is now above `d`.
  await rectangles(page, ['d']);
  await page.mouse.up();
  expect((await read(page)).orders.page).toEqual(['b', 'c', 'd', 'a']);

  await drag(page, 'b', await at(page, 'a', 0.2));
  await ok(page, { type: 'deleteNodes', ids: [(await read(page)).ids.b!] });
  await expect(line(page)).toHaveCount(0);
  await page.mouse.up();
  expect((await read(page)).orders.page).toEqual(['c', 'd', 'a']);
});

test('V48-A04 ends the scope only when a moved node leaves it', async ({ page }) => {
  await open(page);
  await rectangles(page, ['a', 'b', 'c', 'd']);
  await group(page, ['b', 'c'], 'G');
  const { ids } = await read(page);
  await ok(page, { type: 'setScope', id: ids.G! });
  await drop(page, 'a', 'd', 0.2);
  let state = await read(page);
  expect(state.orders.page).toEqual(['G', 'd', 'a']);
  expect(state.scope).toBe(ids.G);
  await page.getByTestId(`layer-toggle-${ids.G!}`).click();
  await drop(page, 'b', 'a', 0.2);
  state = await read(page);
  expect(state.orders).toEqual({ page: ['G', 'd', 'a', 'b'], G: ['c'] });
  expect(state.scope).toBeNull();
});

test('V48-A04 leaves clicks, buttons and touch alone', async ({ page }) => {
  await open(page);
  await rectangles(page, ['a', 'b', 'c']);
  await group(page, ['b', 'c'], 'G');
  const before = await read(page);
  const id = before.ids;

  // A press that moves less than 4 px is a click.
  const from = await at(page, 'a', 0.5);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 2, from.y + 2);
  await page.mouse.up();
  expect((await read(page)).selection).toEqual(['a']);
  await page.getByTestId(`layer-name-${id.a!}`).dblclick();
  await expect(page.getByLabel('layer name')).toBeFocused();
  await page.keyboard.press('Escape');

  // The caret, lock and eye buttons, Shift, and a touch press start no drag.
  const top = await at(page, 'G', 0.1);
  for (const testId of [`layer-toggle-${id.G!}`, `layer-lock-${id.a!}`, `layer-visible-${id.a!}`]) {
    const box = (await page.getByTestId(testId).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(top.x, top.y + 60, { steps: 4 });
    await expect(page.locator('[data-dragging]')).toHaveCount(0);
    await page.mouse.up();
  }
  await page.keyboard.down('Shift');
  await drag(page, 'a', top);
  await expect(page.locator('[data-dragging]')).toHaveCount(0);
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await page.getByTestId(`layer-name-${id.a!}`).evaluate((element, point) => {
    const init = { bubbles: true, pointerType: 'touch', pointerId: 7, button: 0, buttons: 1 };
    element.dispatchEvent(new PointerEvent('pointerdown', init));
    window.dispatchEvent(
      new PointerEvent('pointermove', { ...init, clientX: point.x, clientY: point.y }),
    );
  }, top);
  await expect(page.locator('[data-dragging]')).toHaveCount(0);
  const after = await read(page);
  expect(after.orders).toEqual(before.orders);
  expect(after.undo).toBe(before.undo);
});

test('V48-A04 renders no row while the target is unchanged', async ({ page }) => {
  await open(page);
  await rectangles(page, ['a', 'b', 'c', 'd', 'e']);
  await group(page, ['b', 'c'], 'G');
  const target = await at(page, 'e', 0.1);
  await drag(page, 'a', target);
  await expect(line(page)).toBeVisible();
  await page.evaluate(() => {
    const counts: Record<string, number> = {};
    Object.assign(window, {
      __v48Counts: counts,
      __vsRenderProbe: (id: string) => {
        counts[id] = (counts[id] ?? 0) + 1;
      },
    });
  });
  const counts = () =>
    page.evaluate(() => (window as unknown as { __v48Counts: Record<string, number> }).__v48Counts);
  await page.mouse.move(target.x + 3, target.y + 2, { steps: 5 });
  await page.waitForTimeout(100);
  expect(await counts()).toEqual({});
  // Another gap renders the tree but no row; a target inside a group renders that row alone.
  await page.mouse.move(target.x, (await at(page, 'd', 0.8)).y);
  await expect(line(page)).toHaveAttribute('data-gap', '2');
  expect((await counts()).layers).toBeGreaterThan(0);
  expect((await counts())['layer-row'] ?? 0).toBe(0);
  const closed = (await read(page)).ids.G!;
  await page.mouse.move(target.x, (await at(page, 'G', 0.5)).y);
  // Read with the attribute in one call: `G` is closed and opens after a rest of 600 ms, which
  // renders every row.
  const rendered = await page.waitForFunction(
    (id) =>
      document.querySelector(`[data-testid="layer-${id}"]`)?.getAttribute('data-drop') === 'inside'
        ? {
            rows: (window as unknown as { __v48Counts: Record<string, number> }).__v48Counts[
              'layer-row'
            ],
          }
        : null,
    closed,
  );
  expect(await rendered.jsonValue()).toEqual({ rows: 1 });
  await page.mouse.up();
});

test('V48-A05 the canvas stacking follows a drop', async ({ page }, info) => {
  test.skip(info.project.name === 'smoke', 'needs WebGPU pixels');
  await open(page);
  const paint = (r: number, g: number) => ({ r, g, b: 0, a: 1 });
  const frame = { x: 0, y: 0, width: 200, height: 200 };
  await ok(page, { type: 'createRectangle', name: 'red', frame, fill: paint(1, 0), stroke: null });
  await ok(page, {
    type: 'createRectangle',
    name: 'green',
    frame: { ...frame, x: 50, y: 50 },
    fill: paint(0, 1),
    stroke: null,
  });
  await select(page, []);
  const canvas = page.locator('[data-testid="studio-canvas"] canvas');
  // The middle of the overlap, page point (125, 125).
  const overlap = async () => {
    const point = await page.evaluate(() => {
      const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
      const { position, zoom } = editor.getSnapshot().viewport;
      const rect = document
        .querySelector('[data-testid="studio-canvas"] canvas')!
        .getBoundingClientRect();
      return {
        x: rect.left + (125 - position.x) * zoom,
        y: rect.top + (125 - position.y) * zoom,
      };
    });
    const shot = await page.screenshot({ clip: { ...point, width: 1, height: 1 }, type: 'png' });
    return page.evaluate(async (data) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const target = document.createElement('canvas');
      const context = target.getContext('2d')!;
      context.drawImage(image, 0, 0);
      const [r, g] = context.getImageData(0, 0, 1, 1).data;
      if (r! > 200 && g! < 60) return 'red';
      if (g! > 200 && r! < 60) return 'green';
      return `neither (${r}, ${g})`;
    }, shot.toString('base64'));
  };
  await expect(canvas).toBeVisible();
  // The page is grey until the renderer is ready, about 8 s on the reference PC.
  await expect.poll(overlap, { timeout: 30_000 }).toBe('green');
  await drop(page, 'red', 'green', 0.2);
  await select(page, []);
  await expect.poll(overlap, { timeout: 15_000 }).toBe('red');
  await page.screenshot({ path: info.outputPath('stacking.png') });
});
