import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import { readZip } from '../support/v72-zip.js';

// V-174 contract (docs/plans/viz-v174-sections-contract.md), the browser part of V174-A12, A13 to
// A15 and A17, with the real mouse and keyboard on the next-host studio page. Every key goes to the page.
// Runs in playwright.v174-sections.config.ts. V174_SHOTS names a folder for the screenshots.

type Hook = Readonly<{ editor: Editor }>;
type Point = readonly [x: number, y: number];

const SHOTS = process.env.V174_SHOTS;
if (SHOTS !== undefined) test.use({ deviceScaleFactor: 2 });

const WHITE = { r: 1, g: 1, b: 1, a: 1 };
const TEAL = { r: 0.1, g: 0.7, b: 0.6, a: 1 };

let errors: string[] = [];
test.beforeEach(({ page }) => {
  errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
});
test.afterEach(() => expect(errors).toEqual([]));

async function open(page: Page, query = '') {
  await page.goto(`/?test=1&layout=studio${query}`);
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.getByTestId('property-panel')).toBeVisible();
  await ok(page, { type: 'setViewport', camera: { position: { x: -40, y: -40 }, zoom: 1 } });
}

async function ok(page: Page, command: Command): Promise<readonly string[]> {
  const result = await page.evaluate((text: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = editor.execute(JSON.parse(text) as Command);
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.ids;
}
const one = async (page: Page, command: Command) => (await ok(page, command))[0]!;
const select = (page: Page, ...ids: string[]) => ok(page, { type: 'setSelection', ids });

const read = (page: Page) =>
  page.evaluate(() => {
    const snapshot = (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot();
    const { document, selection, tool, history, scope } = snapshot;
    return {
      page: document.pages.find(({ id }) => id === snapshot.activePage)!.children,
      nodes: document.nodes,
      ...{ selection, tool, scope, undo: history.undoDepth },
    };
  });
const childrenOf = async (page: Page, id: string) => {
  const node = (await read(page)).nodes[id]!;
  return 'children' in node ? node.children : [];
};
const placeOf = async (page: Page, id: string) => {
  const { x, y } = (await read(page)).nodes[id]!.frame;
  return [x, y];
};

const box = (x: number, y: number, width: number, height: number) => ({
  frame: { x, y, width, height },
});
const frame = (page: Page, name: string, x: number, y: number, parent?: string) =>
  one(page, {
    ...{ type: 'createFrame', ...box(x, y, 100, 80), name, fill: WHITE, stroke: null },
    ...(parent === undefined ? {} : { parent }),
  });
const rectangle = (page: Page, name: string, x: number, y: number, parent?: string) =>
  one(page, {
    ...{ type: 'createRectangle', ...box(x, y, 60, 40), name, fill: TEAL, stroke: null },
    ...(parent === undefined ? {} : { parent }),
  });
const section = (page: Page, name: string, x: number, y: number, parent?: string) =>
  one(page, {
    ...{ type: 'createSection', ...box(x, y, 300, 200), name },
    ...(parent === undefined ? {} : { parent }),
  });

/** The client point of a page point. */
const client = (page: Page, [x, y]: Point) =>
  page.evaluate(
    ([px, py]) => {
      const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
      const { position, zoom } = editor.query({ type: 'viewport' });
      const rect = document.querySelector('canvas[data-text-edit-focus]')!.getBoundingClientRect();
      return { x: rect.x + (px - position.x) * zoom, y: rect.y + (py - position.y) * zoom };
    },
    [x, y] as const,
  );
async function drag(page: Page, from: Point, to: Point) {
  const [a, b] = [await client(page, from), await client(page, to)];
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.mouse.up();
}
const canvas = (page: Page) => page.locator('canvas[data-text-edit-focus]');
const shot = async (page: Page, name: string) => {
  if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

test('V174-A12 Shift+S and a drag make a section around the frames inside it', async ({ page }) => {
  await open(page);
  await ok(page, { type: 'setSnapping', enabled: false });
  const a = await frame(page, 'A', 20, 30);
  const b = await frame(page, 'B', 160, 30);
  const c = await frame(page, 'C', 400, 30);
  await select(page);
  const { undo } = await read(page);

  // A click makes nothing.
  await canvas(page).focus();
  await page.keyboard.press('Shift+S');
  expect((await read(page)).tool).toBe('section');
  await expect(page.getByTestId('tool-section')).toHaveAttribute('aria-pressed', 'true');
  const at = await client(page, [300, 300]);
  await page.mouse.click(at.x, at.y);
  expect(await read(page)).toMatchObject({ page: [a, b, c], undo });

  await canvas(page).focus();
  await page.keyboard.press('Shift+S');
  await drag(page, [0, 0], [300, 200]);
  const made = await read(page);
  const [id] = made.selection as [string];
  expect(made).toMatchObject({ tool: 'select', undo: undo + 1, selection: [id] });
  expect(made.nodes[id]).toMatchObject({
    type: 'section',
    children: [a, b],
    ...box(0, 0, 300, 200),
  });
  expect([...made.page].sort()).toEqual([c, id].sort());
  await ok(page, { type: 'undo' });
  expect(await read(page)).toMatchObject({ page: [a, b, c], undo });
});

test('V174-A12 presses inside a section', async ({ page }) => {
  await open(page);
  await ok(page, { type: 'setSnapping', enabled: false });
  const outer = await section(page, 'S', 0, 0);
  const a = await frame(page, 'A', 20, 30, outer);
  const b = await frame(page, 'B', 160, 30, outer);
  // It hangs out of the section's right edge: the marquee only touches it.
  const c = await rectangle(page, 'C', 270, 130, outer);
  await select(page, outer);

  // A press on a frame inside the selected section drags the frame alone.
  await drag(page, [60, 60], [70, 80]);
  expect(await placeOf(page, a)).toEqual([30, 50]);
  expect(await placeOf(page, outer)).toEqual([0, 0]);
  expect((await read(page)).selection).toEqual([a]);

  // With Mod the background starts a marquee, which moves nothing.
  const { undo } = await read(page);
  await page.keyboard.down('ControlOrMeta');
  await drag(page, [10, 190], [290, 20]);
  await page.keyboard.up('ControlOrMeta');
  const marked = await read(page);
  expect([...marked.selection].sort()).toEqual([a, b, c].sort());
  expect(marked).toMatchObject({ undo, scope: null });

  // A plain drag there moves the section and what it holds.
  await drag(page, [150, 180], [170, 220]);
  expect(await placeOf(page, outer)).toEqual([20, 40]);
  expect(await placeOf(page, a)).toEqual([30, 50]);
  expect((await read(page)).selection).toEqual([outer]);

  // A double click there leaves it selected and opens no scope.
  const at = await client(page, [170, 220]);
  await page.mouse.dblclick(at.x, at.y);
  expect(await read(page)).toMatchObject({ selection: [outer], scope: null });
});

const row = (page: Page, id: string) => page.getByTestId(`layer-${id}`);
const nameOf = (page: Page, id: string) => page.getByTestId(`layer-name-${id}`);
/** Drags the row of `id` onto `over`, at `fraction` of its height, in one step as in V-48's suite. */
async function dragRow(page: Page, id: string, over: string, fraction: number, dx = 0) {
  const from = (await nameOf(page, id).boundingBox())!;
  const to = (await row(page, over).boundingBox())!;
  await page.mouse.move(from.x + 10, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 10 + dx, to.y + to.height * fraction);
}

test('V174-A13 the layer list shows, opens, renames and fills a section', async ({ page }) => {
  await open(page);
  const outer = await section(page, 'Plan', 0, 0);
  const inside = await rectangle(page, 'inside', 20, 20, outer);
  const board = await frame(page, 'Board', 400, 0);
  const loose = await rectangle(page, 'loose', 400, 200);
  await select(page);

  await expect(row(page, outer)).toContainText('section');
  await expect(page.getByTestId(`layer-icon-${outer}`)).toHaveAttribute('data-icon', 'section');
  await expect(page.getByTestId(`layer-icon-${outer}`).locator('svg')).toBeVisible();
  await expect(row(page, inside)).toHaveCount(0);
  await page.getByTestId(`layer-toggle-${outer}`).click();
  await expect(row(page, inside)).toBeVisible();

  // Into the section and, by its last child's lower edge and one level to the left, out of it.
  await dragRow(page, loose, outer, 0.5);
  await expect(row(page, outer)).toHaveAttribute('data-drop', 'inside');
  await page.mouse.up();
  expect(await childrenOf(page, outer)).toEqual([inside, loose]);
  await dragRow(page, loose, inside, 0.9, -12);
  await page.mouse.up();
  expect(await childrenOf(page, outer)).toEqual([inside]);
  expect((await read(page)).page).toContain(loose);

  // A section does not go into a frame.
  const before = await read(page);
  await dragRow(page, outer, board, 0.5);
  await expect(row(page, board)).not.toHaveAttribute('data-drop', 'inside');
  await page.mouse.up();
  expect(await read(page)).toMatchObject({ nodes: before.nodes, undo: before.undo });

  await nameOf(page, outer).dblclick();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Checkout');
  await page.keyboard.press('Enter');
  expect((await read(page)).nodes[outer]!.name).toBe('Checkout');
  await expect(nameOf(page, outer)).toContainText('Checkout');
});

test('V174-A13 both menus and the command search wrap and ungroup', async ({ page }) => {
  await open(page);
  const a = await frame(page, 'A', 100, 100);
  const b = await frame(page, 'B', 260, 100);
  const wrapped = async () => {
    const state = await read(page);
    const [id] = state.selection as [string];
    expect(state.selection).toHaveLength(1);
    expect(state.nodes[id]).toMatchObject({
      ...{ type: 'section', children: [a, b] },
      ...box(20, 20, 420, 240),
    });
    return id;
  };
  const unwrapped = async () =>
    expect(await read(page)).toMatchObject({
      page: [a, b],
      nodes: { [a]: box(100, 100, 100, 80) },
    });

  // The layer list's menu.
  await select(page, a, b);
  await nameOf(page, a).click({ button: 'right' });
  const list = page.getByTestId('layer-context-menu');
  await expect(list.getByTestId('context-section-selection')).toHaveText('Wrap in new section');
  await shot(page, 'menu-en');
  await list.getByTestId('context-section-selection').click();
  const first = await wrapped();
  await nameOf(page, first).click({ button: 'right' });
  await list.getByTestId('context-sub-arrange').hover();
  for (const id of ['flip-horizontal', 'flip-vertical', 'rotate-right', 'rotate-left']) {
    await expect(page.getByTestId(`context-${id}`)).toBeDisabled();
  }
  for (const id of ['group', 'frame-selection']) {
    await expect(list.getByTestId(`context-${id}`)).toBeDisabled();
  }
  await list.getByTestId('context-ungroup').click();
  await unwrapped();

  // The canvas's menu.
  await select(page, a, b);
  const on = await client(page, [150, 140]);
  await page.mouse.click(on.x, on.y, { button: 'right' });
  await page.getByTestId('context-section-selection').click();
  await wrapped();
  const ground = await client(page, [30, 30]);
  await page.mouse.click(ground.x, ground.y, { button: 'right' });
  await page.getByTestId('context-ungroup').click();
  await unwrapped();

  // The command search.
  const search = async (text: string, id: string) => {
    await canvas(page).focus();
    await page.keyboard.press('ControlOrMeta+/');
    await page.keyboard.type(text);
    await expect(page.getByTestId(`command-${id}`)).toHaveAttribute('aria-selected', 'true');
  };
  await select(page, a, b);
  await search('wrap in new', 'sectionSelection');
  await page.keyboard.press('Enter');
  await wrapped();
  await canvas(page).focus();
  await page.keyboard.press('ControlOrMeta+/');
  await page.keyboard.type('flip hor');
  await expect(page.getByTestId('command-flip-horizontal')).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await page.keyboard.press('Escape');
  await search('ungroup', 'ungroup');
  await page.keyboard.press('Enter');
  await unwrapped();
});

test('V174-A13 "each artboard" takes the frames in sections', async ({ page }) => {
  await open(page);
  const outer = await section(page, 'S', 200, 0);
  await frame(page, 'Inside', 20, 30, outer);
  await frame(page, 'Outside', 0, 30);
  await select(page);
  await page.getByLabel('Each artboard separately').check();
  const button = page.getByTestId('export-button');
  await expect(button).toHaveText('Export 2 artboards');
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
  const names = readZip(Buffer.concat(chunks)).map(({ name }) => name);
  expect(names).toEqual(['Outside.png', 'Inside.png']);
});

/** The sections of the right panel: each legend with the accessible names of its controls. */
const sectionsOf = (page: Page) =>
  page
    .locator('.vs-right')
    .evaluate((panel) =>
      [...panel.querySelectorAll('fieldset')]
        .filter((set) => set.getClientRects().length > 0)
        .map((set) => [
          set.querySelector('legend')?.textContent ?? '',
          [...set.querySelectorAll<HTMLInputElement>('button, input, select, textarea')]
            .filter((control) => control.getClientRects().length > 0)
            .map(
              (control) =>
                control.getAttribute('aria-label') ??
                (control.labels?.[0] ?? control).textContent.trim(),
            ),
        ]),
    );

test('V174-A14 the panel of a section, alone and beside a rectangle', async ({ page }) => {
  await open(page);
  const outer = await section(page, 'S', 0, 0);
  const inside = await rectangle(page, 'R', 20, 20, outer);
  const loose = await rectangle(page, 'R', 400, 20);
  await select(page, loose);
  const alone = await sectionsOf(page);
  await select(page, inside);
  // A layer in a section is offered what the same layer on the page is offered.
  await expect.poll(() => sectionsOf(page)).toEqual(alone);
  const align = ['left', 'horizontal centres', 'right', 'top', 'vertical centres', 'bottom'];
  const shared = (more: readonly string[], fill: readonly string[], name: readonly string[]) => [
    [
      'Align',
      [
        ...align.map((way) => `Align ${way}`),
        ...['Distribute horizontal spacing', 'Distribute vertical spacing', ...more],
      ],
    ],
    ['Transform', ['X', 'Y', 'W', 'H']],
    ['Layer', ['Name', 'Visible', 'Visible variable']],
    ['Fill', ['Add fill', ...fill, 'Fill colour picker', 'Fill colour', 'Fill alpha']],
    ['Stroke', ['Stroke', 'Add stroke']],
    // Import is the studio's own panel, shown with every selection.
    ['Import', ['Import SVG…']],
    ['Export', ['Export format', 'Export scale', 'Add export setting', ...name]],
  ];
  await select(page, outer);
  const fill = ['Fill visible', 'Fill opacity', 'Fill blend mode', 'Fill type', 'Fill style'];
  await expect
    .poll(() => sectionsOf(page))
    .toEqual(shared([], [...fill, 'Remove fill'], ['Export S']));
  await select(page, outer, loose);
  await expect
    .poll(() => sectionsOf(page))
    .toEqual(
      shared(
        ['Tidy up', 'Horizontal spacing'],
        ['Fill type', 'Fill style'],
        ['Each layer separately', 'Export 2 layers'],
      ),
    );
});

for (const [lang, tooltip, type, wrap, ungroup] of [
  ['en', 'Section (Shift+S)', 'section', 'Wrap in new section', 'Ungroup'],
  ['ko', '섹션 (Shift+S)', '섹션', '새 섹션으로 감싸기', '그룹 해제'],
] as const) {
  test(`V174-A13, A15 the button and the row in ${lang}`, async ({ page }) => {
    await open(page, `&lang=${lang}`);
    const button = page.getByTestId('tool-section');
    await expect(button).toHaveAttribute('title', tooltip);
    await expect(button.locator('svg')).toBeVisible();
    // It follows the Frame button.
    await expect(
      page.locator('[data-testid="tool-frame"] + [data-testid="tool-section"]'),
    ).toHaveCount(1);
    await button.click();
    await drag(page, [0, 0], [300, 200]);
    const [id] = (await read(page)).selection as [string];
    await expect(row(page, id)).toContainText(type);
    await frame(page, 'Home', 30, 40, id);
    await page.getByTestId(`layer-toggle-${id}`).click();
    await shot(page, `section-${lang}`);
    await nameOf(page, id).click({ button: 'right' });
    const menu = page.getByTestId('layer-context-menu');
    await expect(menu.getByTestId('context-section-selection')).toHaveText(wrap);
    await expect(menu.getByTestId('context-ungroup')).toContainText(ungroup);
  });
}

test('V174-A13 the row in the dark theme', async ({ page }) => {
  await open(page, '&lang=ko&theme=dark');
  await expect(page.getByTestId('studio')).toHaveAttribute('data-theme', 'dark');
  const id = await section(page, 'Section', 0, 0);
  await frame(page, 'Home', 30, 40, id);
  await page.getByTestId(`layer-toggle-${id}`).click();
  // The icon is light on the dark row, as the type name beside it.
  const colour = await page
    .getByTestId(`layer-icon-${id}`)
    .locator('svg')
    .evaluate((icon) => getComputedStyle(icon).color);
  const [red = 0, green = 0, blue = 0] = (colour.match(/[\d.]+/gu) ?? []).map(Number);
  expect(Math.min(red, green, blue), colour).toBeGreaterThan(128);
  await shot(page, 'section-ko-dark');
});

const label = (page: Page, id: string) =>
  page.locator(`[data-testid="section-label-${id}"], [data-testid="artboard-label-${id}"]`);
/** The place of a name's lower left corner on the page. */
const labelAt = async (page: Page, id: string) => {
  const box = (await label(page, id).boundingBox())!;
  const origin = await client(page, [0, 0]);
  return [Math.round(box.x - origin.x), Math.round(box.y + box.height - origin.y)];
};

for (const theme of ['light', 'dark'] as const) {
  test(`V174-A17 names on the canvas, ${theme} theme`, async ({ page }) => {
    await open(page, `&lang=ko&theme=${theme}`);
    await expect(page.getByTestId('studio')).toHaveAttribute('data-theme', theme);
    const outer = await section(page, 'Plan', 0, 20);
    const inner = await section(page, 'Later', 320, 80, outer);
    const home = await frame(page, 'Home', 30, 70, outer);
    const cart = await frame(page, 'Cart', 360, 140, inner);
    await select(page);

    await expect(label(page, outer)).toHaveText('Plan');
    expect(await labelAt(page, outer)).toEqual([0, 20]);
    expect(await labelAt(page, inner)).toEqual([320, 80]);
    expect(await labelAt(page, home)).toEqual([30, 70]);
    expect(await labelAt(page, cart)).toEqual([360, 140]);
    const look = (id: string) =>
      label(page, id).evaluate((element) => {
        const { color, fontSize } = getComputedStyle(element);
        return [color, fontSize];
      });
    expect(await look(outer)).toEqual(await look(home));
    // The list has the frames alone.
    const list = page.getByRole('list', { name: '아트보드', exact: true });
    await expect(list.getByRole('button')).toHaveText([/^Home/u, /^Cart/u]);
    await shot(page, `names-${theme}`);

    await label(page, outer).click();
    expect((await read(page)).selection).toEqual([outer]);
    await expect(label(page, outer)).toHaveAttribute('aria-pressed', 'true');
    // Home and the nested section lie side by side, so one selection can hold both.
    await label(page, home).click();
    await label(page, inner).click({ modifiers: ['Shift'] });
    expect((await read(page)).selection).toEqual([home, inner]);
    await label(page, inner).click({ modifiers: ['ControlOrMeta'] });
    expect((await read(page)).selection).toEqual([home]);

    await label(page, outer).dblclick();
    const field = page.getByRole('textbox', { name: '섹션 이름', exact: true });
    await field.fill('Checkout');
    await page.keyboard.press('Enter');
    await expect(label(page, outer)).toHaveText('Checkout');
    await expect(canvas(page)).toBeFocused();
    await expect(nameOf(page, outer)).toContainText('Checkout');

    // A row of the list goes to its frame.
    await page.getByTestId(`artboard-${cart}`).click();
    expect((await read(page)).selection).toEqual([cart]);
    await expect(label(page, cart)).toBeInViewport();
    const centre = await client(page, [410, 180]);
    const view = (await canvas(page).boundingBox())!;
    expect(Math.abs(centre.x - (view.x + view.width / 2))).toBeLessThan(40);
    expect(Math.abs(centre.y - (view.y + view.height / 2))).toBeLessThan(40);
  });
}

test('V174-A17 a long name is cut, a locked one selects nothing, a hidden one is not shown', async ({
  page,
}) => {
  await open(page);
  const outer = await section(
    page,
    'A name that is far wider than its own section '.repeat(3),
    0,
    0,
  );
  const home = await frame(page, 'Home', 30, 50, outer);
  await select(page);
  const cut = await label(page, outer).evaluate((element) => ({
    width: element.getBoundingClientRect().width,
    full: element.scrollWidth,
    overflow: getComputedStyle(element).textOverflow,
  }));
  expect(cut.overflow).toBe('ellipsis');
  expect(cut.width).toBeLessThanOrEqual(300);
  expect(cut.full).toBeGreaterThan(300);

  await ok(page, { type: 'setLayerState', ids: [outer], locked: true });
  await label(page, outer).click();
  await label(page, home).click();
  expect((await read(page)).selection).toEqual([]);
  await ok(page, { type: 'setLayerState', ids: [outer], locked: false, visible: false });
  await expect(label(page, outer)).toHaveCount(0);
  await expect(label(page, home)).toHaveCount(0);
  await expect(page.getByTestId(`artboard-${home}`)).toBeVisible();
});

test('V174-A17 a preset goes right of a section, and text reads on one', async ({ page }) => {
  await open(page);
  await frame(page, 'Home', 0, 30);
  await ok(page, {
    ...{ type: 'createSection', ...box(200, 10, 300, 200), name: 'Plan' },
    fills: [{ paint: WHITE, opacity: 1, visible: true, blendMode: 'normal' }],
  });
  await select(page);
  await page.getByTestId('tool-text').click();
  const at = await client(page, [260, 120]);
  await page.mouse.click(at.x, at.y);
  await page.keyboard.type('Hello');
  await page.keyboard.press('Escape');
  // A typed text lies on the page, over a section as over a frame (M6b: the scope or the page).
  const [text] = (await read(page)).page.slice(-1) as [string];
  expect((await read(page)).nodes[text]).toMatchObject({
    ...{ type: 'text', runs: [{ text: 'Hello', color: { r: 0, g: 0, b: 0, a: 1 } }] },
  });
  await shot(page, 'text-on-section');

  await page.getByTestId('tool-frame').click();
  await page.getByTestId('artboard-preset-Phone').click();
  const [made] = (await read(page)).selection as [string];
  expect((await read(page)).nodes[made]).toMatchObject({
    ...{ type: 'frame', name: 'Phone' },
    ...box(600, 10, 393, 852),
  });
  expect((await read(page)).page).toContain(made);
});
