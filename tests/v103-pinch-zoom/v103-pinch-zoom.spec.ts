import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-103 contract (docs/plans/viz-v103-pinch-zoom-contract.md), V103-A06: two fingers on the studio
// canvas (`?test=1&layout=studio`) zoom and pan the view. The fingers are `Input.dispatchTouchEvent`
// of the DevTools protocol, which reaches only this page; the browser turns them into the pointer
// events a touch screen gives. Runs in playwright.v103-pinch-zoom.config.ts.
// V-105 contract (docs/plans/viz-v105-pen-path-pinch-contract.md), V105-A04: a pinch keeps a pen
// path that is being drawn.

type Hook = Readonly<{ editor: Editor }>;
type Finger = Readonly<{ id: number; x: number; y: number }>;
const GREEN = { r: 0.17, g: 0.54, b: 0.24, a: 1 };

async function run(page: Page, command: Command): Promise<readonly string[]> {
  const result = await page.evaluate((text: string) => {
    const value = (window as unknown as { __p5Host: Hook }).__p5Host.editor.execute(
      JSON.parse(text) as Command,
    );
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.ids;
}

/**
 * The studio with one 100 × 100 square at the page's origin, which lies 100 px from the canvas's
 * corner at zoom 1. `touch` sets the fingers on the screen, in canvas px; none lifts them all.
 */
async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?test=1&layout=studio');
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  const children = await page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { document, activePage } = editor.getSnapshot();
    return document.pages.find((entry) => entry.id === activePage)!.children;
  });
  if (children.length > 0) await run(page, { type: 'deleteNodes', ids: children });
  const frame = { x: 0, y: 0, width: 100, height: 100 };
  const [square] = await run(page, { type: 'createRectangle', frame, fill: GREEN, stroke: null });
  await run(page, { type: 'setSelection', ids: [] });
  await run(page, { type: 'setSnapping', enabled: false });
  await run(page, { type: 'setViewport', camera: { position: { x: -100, y: -100 }, zoom: 1 } });
  const canvas = page.locator('[data-testid="canvas-host"] canvas');
  const box = await canvas.boundingBox();
  if (box === null) throw new Error('no canvas');
  const session = await page.context().newCDPSession(page);
  let held = 0;
  const touch = async (...fingers: Finger[]) => {
    // A finger added is a start and a finger lifted an end, each with the fingers still down.
    const kind =
      fingers.length > held ? 'touchStart' : fingers.length < held ? 'touchEnd' : 'touchMove';
    await session.send('Input.dispatchTouchEvent', {
      type: kind,
      touchPoints: fingers.map(({ id, x, y }) => ({ id, x: box.x + x, y: box.y + y })),
    });
    held = fingers.length;
  };
  const read = () =>
    page.evaluate((id) => {
      const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
      const { document, viewport, history, tool } = editor.getSnapshot();
      return {
        viewport,
        tool,
        frame: document.nodes[id]!.frame,
        nodes: Object.keys(document.nodes).length,
        undo: history.undoDepth,
        pageScale: window.visualViewport?.scale ?? 1,
        scroll: [window.scrollX, window.scrollY],
      };
    }, square!);
  /** The page point under a canvas point. */
  const pageAt = async (x: number, y: number) => {
    const { position, zoom } = (await read()).viewport;
    return { x: position.x + x / zoom, y: position.y + y / zoom };
  };
  return { errors, box, touch, read, pageAt, canvas };
}

function near(actual: { x: number; y: number }, expected: { x: number; y: number }) {
  expect(actual.x).toBeCloseTo(expected.x, 6);
  expect(actual.y).toBeCloseTo(expected.y, 6);
}

test('two fingers zoom about their middle and pan, and change nothing else', async ({ page }) => {
  const s = await open(page);
  const before = await s.read();
  const middle = await s.pageAt(400, 300);
  await s.touch({ id: 0, x: 350, y: 300 });
  await s.touch({ id: 0, x: 350, y: 300 }, { id: 1, x: 450, y: 300 });
  for (let step = 1; step <= 10; step += 1) {
    await s.touch({ id: 0, x: 350 - 5 * step, y: 300 }, { id: 1, x: 450 + 5 * step, y: 300 });
  }
  await expect.poll(async () => (await s.read()).viewport.zoom).toBeCloseTo(2, 6);
  near(await s.pageAt(400, 300), middle);
  // Both fingers the same way: a pan at the same zoom.
  for (let step = 1; step <= 6; step += 1) {
    await s.touch(
      { id: 0, x: 300 + 10 * step, y: 300 + 5 * step },
      { id: 1, x: 500 + 10 * step, y: 300 + 5 * step },
    );
  }
  await expect.poll(async () => (await s.pageAt(460, 330)).x).toBeCloseTo(middle.x, 6);
  near(await s.pageAt(460, 330), middle);
  expect((await s.read()).viewport.zoom).toBeCloseTo(2, 6);
  // Closing the fingers zooms out again.
  for (let step = 1; step <= 10; step += 1) {
    await s.touch({ id: 0, x: 360 + 7.5 * step, y: 330 }, { id: 1, x: 560 - 7.5 * step, y: 330 });
  }
  await expect.poll(async () => (await s.read()).viewport.zoom).toBeCloseTo(0.5, 6);
  near(await s.pageAt(460, 330), middle);
  await s.touch({ id: 1, x: 485, y: 330 });
  await s.touch();
  const after = await s.read();
  expect(after.viewport.zoom).toBeCloseTo(0.5, 6);
  expect(after).toMatchObject({
    frame: before.frame,
    nodes: before.nodes,
    undo: before.undo,
    pageScale: 1,
    scroll: [0, 0],
  });
  expect(s.errors).toEqual([]);
});

test('a second finger undoes what the first one began; one finger alone still drags', async ({
  page,
}) => {
  const s = await open(page);
  const before = await s.read();
  // One finger on the square drags it, as a mouse does.
  await s.touch({ id: 0, x: 150, y: 150 });
  await s.touch({ id: 0, x: 170, y: 160 });
  await s.touch({ id: 0, x: 190, y: 170 });
  await expect.poll(async () => (await s.read()).frame.x).toBe(40);
  // The second finger takes the drag back and pinches.
  await s.touch({ id: 0, x: 190, y: 170 }, { id: 1, x: 290, y: 170 });
  await expect.poll(async () => (await s.read()).frame.x).toBe(0);
  await s.touch({ id: 0, x: 140, y: 170 }, { id: 1, x: 340, y: 170 });
  await expect.poll(async () => (await s.read()).viewport.zoom).toBeCloseTo(2, 6);
  // The finger left over moves nothing.
  await s.touch({ id: 0, x: 140, y: 170 });
  await s.touch({ id: 0, x: 300, y: 400 });
  await s.touch();
  const pinched = await s.read();
  expect(pinched).toMatchObject({ frame: before.frame, nodes: before.nodes, undo: before.undo });
  expect(pinched.viewport.zoom).toBeCloseTo(2, 6);
  // Drawing with one finger, then a pinch: no shape is left.
  await run(page, { type: 'setTool', tool: 'rectangle' });
  await s.touch({ id: 0, x: 500, y: 400 });
  await s.touch({ id: 0, x: 560, y: 460 });
  await s.touch({ id: 0, x: 560, y: 460 }, { id: 1, x: 660, y: 460 });
  await s.touch({ id: 0, x: 570, y: 460 }, { id: 1, x: 650, y: 460 });
  await s.touch();
  expect(await s.read()).toMatchObject({ nodes: before.nodes, undo: before.undo });
  // And one finger alone draws one.
  await s.touch({ id: 0, x: 500, y: 400 });
  await s.touch({ id: 0, x: 530, y: 430 });
  await s.touch({ id: 0, x: 560, y: 460 });
  await s.touch();
  await expect.poll(async () => (await s.read()).nodes).toBe(before.nodes + 1);
  expect(s.errors).toEqual([]);
});

test('a trackpad pinch, which the browser sends as Ctrl+wheel, zooms about the pointer', async ({
  page,
}) => {
  const s = await open(page);
  const under = await s.pageAt(400, 300);
  await page.mouse.move(s.box.x + 400, s.box.y + 300);
  await s.canvas.evaluate((canvas) => {
    const rect = canvas.getBoundingClientRect();
    // The small, fractional steps of a pinch on a precision trackpad.
    for (const deltaY of [-1.25, -3.5, -7.75, -12.5, -25]) {
      canvas.dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          ctrlKey: true,
          deltaY,
          clientX: rect.left + 400,
          clientY: rect.top + 300,
        }),
      );
    }
  });
  expect((await s.read()).viewport.zoom).toBeCloseTo(2 ** 0.5, 9);
  near(await s.pageAt(400, 300), under);
  // The browser's own wheel event with Ctrl held, as a mouse wheel gives it.
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, 50);
  await page.keyboard.up('Control');
  await expect.poll(async () => (await s.read()).viewport.zoom).toBeCloseTo(1, 9);
  near(await s.pageAt(400, 300), under);
  expect((await s.read()).pageScale).toBe(1);
  expect(s.errors).toEqual([]);
});

test('V-105: a pinch in the middle of a pen path keeps its anchors', async ({ page }) => {
  const s = await open(page);
  const before = await s.read();
  await run(page, { type: 'setTool', tool: 'path' });
  const tap = async (x: number, y: number) => {
    await s.touch({ id: 0, x, y });
    await s.touch();
  };
  await tap(300, 300);
  await tap(400, 300);
  await tap(400, 400);
  const pending = () =>
    page.evaluate(() => {
      const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
      const overlay = editor.query({ type: 'overlay' });
      return overlay?.kind === 'path' ? overlay.anchors.map(({ point }) => [point.x, point.y]) : [];
    });
  const anchors = [
    [200, 200],
    [300, 200],
    [300, 300],
  ];
  await expect.poll(pending).toEqual(anchors);
  // The first finger of the pinch places a fourth anchor; the second takes it back.
  await s.touch({ id: 0, x: 500, y: 450 });
  await expect.poll(async () => (await pending()).length).toBe(4);
  await s.touch({ id: 0, x: 500, y: 450 }, { id: 1, x: 600, y: 450 });
  await expect.poll(pending).toEqual(anchors);
  await s.touch({ id: 0, x: 450, y: 450 }, { id: 1, x: 650, y: 450 });
  await expect.poll(async () => (await s.read()).viewport.zoom).toBeCloseTo(2, 6);
  await s.touch();
  expect(await pending()).toEqual(anchors);
  expect((await s.read()).nodes).toBe(before.nodes);
  // The path goes on: one more anchor under the new camera, then Enter.
  const { position, zoom } = (await s.read()).viewport;
  await tap((200 - position.x) * zoom, (300 - position.y) * zoom);
  await expect.poll(pending).toEqual([...anchors, [200, 300]]);
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await s.read()).nodes).toBe(before.nodes + 1);
  expect((await s.read()).undo).toBe(before.undo + 1);
  expect(await pending()).toEqual([]);
  expect(s.errors).toEqual([]);
});
