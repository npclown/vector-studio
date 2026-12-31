import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import { cutIn } from '../support/cut-text.js';

// V-171 contract (docs/plans/viz-v171-exposed-properties-preferred-values-contract.md). Unit U2:
// V171-A09, A11 and A15, the switch "Expose properties" and the sections of exposed instances in the
// studio. Unit U3: V171-A12 to A15, the preferred values of a swap property. No key is a system key
// and nothing touches the clipboard. Runs in playwright.v171-exposed-preferred.config.ts.
// V171_SHOTS names a folder for the screenshots.

type Hook = Readonly<{ editor: Editor }>;
type Frame = Readonly<{ width: number; devicePixelRatio: number; rgba: ArrayLike<number> }>;
type Hooks = Readonly<{
  __p5Host?: Hook;
  __nextHostRenderer?: Readonly<{ capture: () => Promise<Frame> }>;
}>;
type Box = Readonly<{ x: number; y: number; width: number; height: number }>;

const SHOTS = process.env.V171_SHOTS;
if (SHOTS !== undefined) test.use({ deviceScaleFactor: 2 });

const BLUE = { r: 0, g: 0, b: 1, a: 1 };
const ORANGE = { r: 1, g: 0.5, b: 0, a: 1 };
const GREY = { r: 0.8, g: 0.8, b: 0.8, a: 1 };
const WHITE = { r: 1, g: 1, b: 1, a: 1 };

let errors: string[] = [];
test.beforeEach(({ page }) => {
  errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
});
test.afterEach(() => expect(errors).toEqual([]));

async function ready(page: Page) {
  await page.waitForFunction(() => {
    const hooks = window as unknown as Hooks;
    return hooks.__p5Host !== undefined && hooks.__nextHostRenderer !== undefined;
  });
  await expect(page.getByTestId('property-panel')).toBeVisible();
}
async function open(page: Page, query = '') {
  await page.goto(`/?test=1&layout=studio&persist=1${query}`);
  await ready(page);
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
const select = (page: Page, id: string) => ok(page, { type: 'setSelection', ids: [id] });
const read = (page: Page) =>
  page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { document, history } = editor.getSnapshot();
    return { nodes: document.nodes, undo: history.undoDepth };
  });
const nodeOf = async (page: Page, id: string) =>
  (await read(page)).nodes[id] as unknown as Record<string, unknown>;

const panel = (page: Page) => page.getByTestId('property-panel');
const field = (page: Page, label: string) => panel(page).getByLabel(label, { exact: true });
const section = (page: Page, legend: string) =>
  panel(page).getByRole('group', { name: legend, exact: true });
const expose = (page: Page) => panel(page).getByTestId('expose-properties');

/** Runs `action`, which must record one undo step. */
async function step(page: Page, action: () => Promise<unknown>) {
  const { undo } = await read(page);
  await action();
  await expect.poll(async () => (await read(page)).undo).toBe(undo + 1);
}
const type = async (page: Page, label: string, text: string) => {
  await field(page, label).fill(text);
  await field(page, label).press('Enter');
};

/** The canvas pixels of a page box, red, green and blue; empty while there is no frame. */
const pixels = (page: Page, box: Box): Promise<number[]> =>
  page.evaluate(async ({ x, y, width, height }) => {
    const hooks = window as unknown as Required<Hooks>;
    const { viewport } = hooks.__p5Host.editor.getSnapshot();
    const frame = await hooks.__nextHostRenderer.capture().catch(() => null);
    if (frame === null) return [];
    const scale = viewport.zoom * frame.devicePixelRatio;
    const found: number[] = [];
    for (let row = 0; row < height; row += 1) {
      for (let column = 0; column < width; column += 1) {
        const left = Math.floor((x + column - viewport.position.x) * scale);
        const top = Math.floor((y + row - viewport.position.y) * scale);
        const at = (top * frame.width + left) * 4;
        found.push(frame.rgba[at]!, frame.rgba[at + 1]!, frame.rgba[at + 2]!);
      }
    }
    return found;
  }, box);
const difference = (a: readonly number[], b: readonly number[]) =>
  a.length !== b.length ? 255 : Math.max(...a.map((value, at) => Math.abs(value - b[at]!)));
const isColour = (page: Page, x: number, y: number, { r, g, b }: typeof BLUE) =>
  expect
    .poll(
      async () =>
        difference(
          await pixels(page, { x, y, width: 1, height: 1 }),
          [r, g, b].map((value) => value * 255),
        ),
      { timeout: 45_000 },
    )
    .toBeLessThanOrEqual(3);
const looks = async (page: Page, box: Box, picture: readonly number[], same: boolean) => {
  const compared = expect.poll(async () => difference(await pixels(page, box), picture), {
    timeout: 45_000,
  });
  await (same ? compared.toBeLessThanOrEqual(3) : compared.toBeGreaterThan(60));
};

async function component(page: Page, name: string, frame: Box, fill: typeof BLUE) {
  const box = await one(page, { type: 'createRectangle', name: `${name} box`, frame, fill });
  const id = await one(page, { type: 'createSymbol', ids: [box] });
  await ok(page, { type: 'setNodeProps', id, props: { name } });
  return id;
}
async function place(page: Page, symbol: string, parent: string | null, x: number, y: number) {
  const inside = parent === null ? {} : { parent };
  const id = await one(page, { type: 'createInstance', symbol, ...inside });
  const { frame } = (await read(page)).nodes[id]!;
  await ok(page, { type: 'setFrames', frames: [{ id, frame: { ...frame, x, y } }] });
  return id;
}

/** Where the two buttons stand, and in each a corner of the icon, its text and the button alone. */
const PLACES = [
  { x: 0, y: 200 },
  { x: 220, y: 200 },
] as const;
const corner = (at: number) => [PLACES[at]!.x + 13, PLACES[at]!.y + 13] as const;
const words = (at: number): Box => ({
  x: PLACES[at]!.x + 20,
  y: PLACES[at]!.y + 20,
  width: 70,
  height: 30,
});

/** A blue and an orange icon with a text property, in a button with the layer `layer`, used twice. */
async function buttons(page: Page, layer = 'Icon') {
  const icons: string[] = [];
  for (const [name, x, fill] of [
    ['Blue', 0, BLUE],
    ['Orange', 120, ORANGE],
  ] as const) {
    const id = await component(page, name, { x, y: 0, width: 90, height: 50 }, fill);
    await ok(page, {
      type: 'createText',
      parent: id,
      frame: { x: x + 10, y: 10, width: 70, height: 30 },
      sizing: 'fixed',
      runs: [{ text: 'A', family: 'Arial', size: 20, color: WHITE }],
    });
    icons.push(id);
  }
  const set = await one(page, { type: 'combineAsVariants', ids: icons });
  await ok(page, { type: 'setNodeProps', id: set, props: { name: 'Icons' } });
  const property = await one(page, {
    type: 'addComponentProperty',
    id: set,
    name: 'Caption',
    kind: 'text',
  });
  for (const [id, node] of Object.entries((await read(page)).nodes)) {
    if (node.type === 'text') {
      await ok(page, { type: 'setPropertyRef', node: id, field: 'text', property });
    }
  }
  const button = await component(page, 'Button', { x: 240, y: 0, width: 180, height: 70 }, GREY);
  const icon = await place(page, icons[0]!, button, 10, 10);
  await ok(page, { type: 'setNodeProps', id: icon, props: { name: layer } });
  const used = [
    await place(page, button, null, PLACES[0].x, PLACES[0].y),
    await place(page, button, null, PLACES[1].x, PLACES[1].y),
  ] as const;
  return { icons, button, icon, used, property };
}

async function reload(page: Page) {
  // A closing tab's question makes the studio save at once; it is not held back once all is saved.
  const written = () =>
    page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  await expect.poll(written).toBe(true);
  await expect(page.getByTestId('studio-persist')).toHaveAttribute('data-persist', 'saved');
  const { nodes } = await read(page);
  await page.reload();
  await ready(page);
  await expect.poll(async () => (await read(page)).nodes).toEqual(nodes);
  await ok(page, { type: 'setViewport', camera: { position: { x: -40, y: -40 }, zoom: 1 } });
}
async function shoot(page: Page, name: string) {
  if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

test('V171-A11 the icon of one button, changed on the button', async ({ page }) => {
  await open(page);
  const { icons, icon, used, property } = await buttons(page);
  for (const at of [0, 1]) await isColour(page, ...corner(at), BLUE);
  const before = [await pixels(page, words(0)), await pixels(page, words(1))];

  await select(page, used[0]);
  await expect(section(page, 'Properties of Icon')).toHaveCount(0);
  await select(page, icon);
  await expect(expose(page)).not.toBeChecked();
  await expect(expose(page)).toHaveAccessibleName('Expose properties');
  await step(page, () => expose(page).click());
  await expect(expose(page)).toBeChecked();
  expect(await nodeOf(page, icon)).toHaveProperty('exposed', true);
  await expose(page).scrollIntoViewIfNeeded();
  await shoot(page, 'expose-switch');

  await select(page, used[0]);
  await expect(section(page, 'Properties of Icon')).toBeVisible();
  await expect(field(page, 'Property Caption of Icon')).toHaveAttribute('placeholder', 'A');
  await step(page, () => field(page, 'Variant Property 1 of Icon').selectOption('Orange'));
  await isColour(page, ...corner(0), ORANGE);
  const orange = await pixels(page, words(0));
  await step(page, () => type(page, 'Property Caption of Icon', 'WM'));
  await looks(page, words(0), orange, false);
  await expect(field(page, 'Property Caption of Icon')).toHaveValue('WM');
  // The values are the overrides that the Layers list writes, and the other button has none.
  expect((await nodeOf(page, used[0])).overrides).toEqual({
    [icon]: { symbol: icons[1], properties: { [property]: 'WM' } },
  });
  expect(await nodeOf(page, used[1])).not.toHaveProperty('overrides');
  await isColour(page, ...corner(1), BLUE);
  await looks(page, words(1), before[1]!, true);
  const after = await pixels(page, words(0));
  await section(page, 'Properties of Icon').scrollIntoViewIfNeeded();
  await shoot(page, 'exposed-section');

  await ok(page, { type: 'undo' });
  await ok(page, { type: 'undo' });
  await isColour(page, ...corner(0), BLUE);
  await looks(page, words(0), before[0]!, true);
  await expect(field(page, 'Variant Property 1 of Icon')).toHaveValue('Blue');
  await ok(page, { type: 'redo' });
  await ok(page, { type: 'redo' });

  await reload(page);
  await isColour(page, ...corner(0), ORANGE);
  await looks(page, words(0), after, true);
  await select(page, used[0]);
  await expect(field(page, 'Property Caption of Icon')).toHaveValue('WM');
  await expect(field(page, 'Variant Property 1 of Icon')).toHaveValue('Orange');

  // The switch off takes the section away and leaves the picture.
  await select(page, icon);
  await step(page, () => expose(page).click());
  expect(await nodeOf(page, icon)).not.toHaveProperty('exposed');
  await select(page, used[0]);
  await expect(section(page, 'Variant')).toHaveCount(0);
  await expect(section(page, 'Properties of Icon')).toHaveCount(0);
  await isColour(page, ...corner(0), ORANGE);
  await looks(page, words(0), after, true);
});

test('V171-A10 each control does what the focused layer does', async ({ page }) => {
  await open(page);
  const { button, icon, used } = await buttons(page);
  const star = await component(page, 'Star', { x: 480, y: 0, width: 90, height: 50 }, ORANGE);
  await ok(page, { type: 'setInstanceExposed', ids: [icon], exposed: true });
  const card = await component(page, 'Card', { x: 0, y: 320, width: 200, height: 90 }, WHITE);
  const inner = await place(page, button, card, 10, 330);
  await ok(page, { type: 'setNodeProps', id: inner, props: { name: 'Button' } });
  await ok(page, { type: 'setInstanceExposed', ids: [inner], exposed: true });
  const outer = await place(page, card, null, 240, 320);

  for (const [id, rows, name] of [
    [used[0], [icon], 'Icon'],
    [outer, [inner, `${inner}/${icon}`], 'Button / Icon'],
  ] as const) {
    await select(page, id);
    const start = await nodeOf(page, id);
    const acts = async (component: string, variant: string, caption: string) => {
      await step(page, () => field(page, variant).selectOption('Orange'));
      await step(page, () => type(page, caption, 'Z'));
      const typed = await nodeOf(page, id);
      await step(page, () => field(page, component).selectOption(star));
      const swapped = await nodeOf(page, id);
      for (let times = 0; times < 3; times += 1) await ok(page, { type: 'undo' });
      expect(await nodeOf(page, id)).toEqual(start);
      return [typed, swapped];
    };
    const exposed = await acts(
      `Component of ${name}`,
      `Variant Property 1 of ${name}`,
      `Property Caption of ${name}`,
    );
    for (const [at, row] of rows.entries()) {
      const toggle = panel(page).getByTestId(`instance-layer-toggle-${row}`);
      if (at < rows.length - 1) await toggle.click();
    }
    await panel(page)
      .getByTestId(`instance-layer-${rows.at(-1)!}`)
      .click();
    const focused = await acts(
      'Layer component',
      'Layer variant Property 1',
      'Layer property Caption',
    );
    expect(exposed).toEqual(focused);
    expect(exposed[0]).not.toEqual(start);
    expect(exposed[1]).not.toEqual(exposed[0]);
  }
  // "Reset" in a section takes the value away.
  await select(page, used[0]);
  await step(page, () => type(page, 'Property Caption of Icon', 'Z'));
  await step(page, () => panel(page).getByLabel('Reset property Caption of Icon').click());
  await expect(field(page, 'Property Caption of Icon')).toHaveValue('');
  expect(await nodeOf(page, used[0])).not.toHaveProperty('overrides');
});

for (const [language, title, words_] of [
  ['en', (name: string) => `Properties of ${name}`, 'Expose properties'],
  ['ko', (name: string) => `속성: ${name}`, '속성 노출'],
] as const) {
  test(`V171-A15 nothing is cut in a narrow column, ${language}`, async ({ page }) => {
    const long = ['A long name of a layer that takes two lines', 'W'.repeat(60)];
    await open(page, `&lang=${language}`);
    const { icon, used } = await buttons(page);
    await select(page, icon);
    await expect(expose(page)).toHaveAccessibleName(words_);
    await expose(page).click();
    for (const [at, name] of ['Icon', ...long].entries()) {
      await ok(page, { type: 'setNodeProps', id: icon, props: { name } });
      await select(page, icon);
      // 239 px inside, as with a classic scrollbar in a column of 280 px.
      const narrow = () =>
        panel(page).evaluate((element) => {
          element.style.boxSizing = 'border-box';
          element.style.width = '239px';
        });
      await narrow();
      const parts = '[data-testid="property-panel"] fieldset';
      const cut = (scope: string) => cutIn(page, `${parts}${scope}`);
      expect(await cut(':has([data-testid="expose-properties"])')).toEqual([]);
      await select(page, used[0]);
      await type(
        page,
        language === 'en' ? `Property Caption of ${name}` : `속성 Caption: ${name}`,
        'Z',
      );
      await narrow();
      await expect(section(page, title(name))).toBeVisible();
      const control = language === 'en' ? `Component of ${name}` : `컴포넌트: ${name}`;
      expect(await cut(`:has([aria-label="${control}"])`)).toEqual([]);
      const box = (await section(page, title(name)).boundingBox())!;
      expect(box.width).toBeLessThanOrEqual(239);
      await section(page, title(name)).scrollIntoViewIfNeeded();
      await shoot(page, `narrow-${language}-${at}`);
    }
  });
}

const GREEN = { r: 0, g: 0.6, b: 0.2, a: 1 };
const preferredMenu = (page: Page) => panel(page).getByTestId('component-property-preferred');
const preferredList = (page: Page) => panel(page).getByTestId('component-property-preferred-list');
/** The names in the list, the checked ones with a star. */
const boxes = (page: Page) =>
  preferredList(page)
    .locator('label')
    .evaluateAll((rows) =>
      rows.map((row) => `${row.querySelector('input')!.checked ? '*' : ''}${row.textContent}`),
    );
const box = (page: Page, component: string, property = 'Icon') =>
  preferredList(page).getByLabel(`Prefer ${component} for ${property}`, { exact: true });
/** The groups of a menu with their options. */
const groups = (page: Page, label: string) =>
  field(page, label)
    .locator('optgroup')
    .evaluateAll((all) =>
      all.map((group) => [
        (group as HTMLOptGroupElement).label,
        ...[...group.children].map((option) => option.textContent),
      ]),
    );
const chosen = (page: Page, label: string) => field(page, label).locator('option:checked');
const stored = async (page: Page, id: string, at = 0) =>
  ((await nodeOf(page, id)).properties as { preferred?: string[] }[])[at]!.preferred;

/** Three icons, and a button whose icon follows the swap property "Icon", used once. */
async function swaps(page: Page) {
  const icons: Record<string, string> = {};
  for (const [name, x, fill] of [
    ['Blue', 0, BLUE],
    ['Orange', 120, ORANGE],
    ['Green', 240, GREEN],
  ] as const) {
    icons[name] = await component(page, name, { x, y: 0, width: 90, height: 50 }, fill);
  }
  const button = await component(page, 'Button', { x: 360, y: 0, width: 180, height: 70 }, GREY);
  const icon = await place(page, icons.Blue!, button, 10, 10);
  const property = await one(page, {
    type: 'addComponentProperty',
    id: button,
    name: 'Icon',
    kind: 'instanceSwap',
    ref: { node: icon, field: 'symbol' },
  });
  const used = await place(page, button, null, PLACES[0].x, PLACES[0].y);
  return { icons, button, property, used };
}

test('V171-A14 two preferred icons, first in the menu of the property', async ({ page }) => {
  await open(page);
  const { icons, button, property, used } = await swaps(page);
  await isColour(page, ...corner(0), BLUE);
  await select(page, used);
  expect(await groups(page, 'Property Icon')).toEqual([]);

  await select(page, button);
  await expect(chosen(page, 'Preferred values')).toHaveText('None');
  await expect(preferredList(page)).toHaveCount(0);
  await preferredMenu(page).selectOption('Icon');
  expect(await boxes(page)).toEqual(['Button', 'Green', 'Orange', 'Blue']);
  await step(page, () => box(page, 'Orange').click());
  await step(page, () => box(page, 'Blue').click());
  expect(await boxes(page)).toEqual(['*Orange', '*Blue', 'Button', 'Green']);
  expect(await stored(page, button)).toEqual([icons.Orange, icons.Blue]);
  await preferredList(page).scrollIntoViewIfNeeded();
  await shoot(page, 'preferred-list');

  const GROUPS = [
    ['Preferred', 'Orange', 'Blue'],
    ['Other components', 'Button', 'Green'],
  ];
  await select(page, used);
  expect(await groups(page, 'Property Icon')).toEqual(GROUPS);
  await expect(chosen(page, 'Property Icon')).toHaveText('Blue');
  await step(page, () => field(page, 'Property Icon').selectOption('Green'));
  await isColour(page, ...corner(0), GREEN);
  expect((await nodeOf(page, used)).properties).toEqual({ [property]: { symbol: icons.Green } });
  await step(page, () => field(page, 'Property Icon').selectOption('Orange'));
  await isColour(page, ...corner(0), ORANGE);
  await field(page, 'Property Icon').scrollIntoViewIfNeeded();
  await shoot(page, 'preferred-menu');

  await reload(page);
  await isColour(page, ...corner(0), ORANGE);
  await select(page, used);
  expect(await groups(page, 'Property Icon')).toEqual(GROUPS);

  await step(page, () => ok(page, { type: 'deleteNodes', ids: [icons.Blue!] }));
  expect(await stored(page, button)).toEqual([icons.Orange]);
  await select(page, used);
  expect((await groups(page, 'Property Icon'))[0]).toEqual(['Preferred', 'Orange']);
  await select(page, button);
  await preferredMenu(page).selectOption('Icon');
  expect(await boxes(page)).toEqual(['*Orange', 'Button', 'Green']);
});

test('V171-A13 a choice in an exposed section and for a focused layer', async ({ page }) => {
  await open(page);
  const { icons, button, property } = await swaps(page);
  await ok(page, { type: 'setPreferredValues', id: button, property, values: [icons.Orange!] });
  const card = await component(page, 'Card', { x: 0, y: 320, width: 200, height: 90 }, WHITE);
  const inner = await place(page, button, card, 10, 10);
  await ok(page, { type: 'setInstanceExposed', ids: [inner], exposed: true });
  const outer = await place(page, card, null, 240, 320);
  await select(page, outer);
  await panel(page).getByTestId(`instance-layer-${inner}`).click();
  for (const label of ['Property Icon of Button', 'Layer property Icon']) {
    expect((await groups(page, label)).map(([name]) => name)).toEqual([
      'Preferred',
      'Other components',
    ]);
    for (const name of ['Orange', 'Green'] as const) {
      await step(page, () => field(page, label).selectOption(name));
      expect((await nodeOf(page, outer)).overrides).toEqual({
        [inner]: { properties: { [property]: { symbol: icons[name] } } },
      });
    }
    await ok(page, { type: 'undo' });
    await ok(page, { type: 'undo' });
    expect(await nodeOf(page, outer)).not.toHaveProperty('overrides');
  }

  // On another page a component's name has that of its page.
  const second = await one(page, { type: 'addPage', name: 'Second' });
  await ok(page, { type: 'setActivePage', id: second });
  const used = await one(page, { type: 'createInstance', symbol: button });
  await select(page, used);
  expect((await groups(page, 'Property Icon'))[0]).toEqual(['Preferred', 'Orange (Page 1)']);
});

test('V171-A12 the list of components', async ({ page }) => {
  await open(page);
  const { icons, button, property } = await swaps(page);
  await one(page, { type: 'addComponentProperty', id: button, name: 'Note', kind: 'text' });
  const badge = await one(page, {
    type: 'addComponentProperty',
    id: button,
    name: 'Badge',
    kind: 'instanceSwap',
  });
  await select(page, button);
  // The menu stands after the rows and before "Add property", outside the list of rows.
  await expect(preferredMenu(page).locator('option')).toHaveText(['None', 'Icon', 'Badge']);
  expect(
    await panel(page)
      .getByTestId('component-property-list')
      .evaluate((rows) => {
        const menu = document.querySelector('[data-testid="component-property-preferred"]')!;
        const add = document.querySelector('[aria-label="Add property"]')!;
        const after = (a: Element, b: Element) =>
          (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
        return [rows.contains(menu), after(rows, menu), after(menu, add)];
      }),
  ).toEqual([false, true, true]);

  // By keys, with the focus kept on the box that moves.
  await preferredMenu(page).selectOption('Icon');
  await box(page, 'Blue').focus();
  await step(page, () => page.keyboard.press('Space'));
  expect(await boxes(page)).toEqual(['*Blue', 'Button', 'Green', 'Orange']);
  await expect(box(page, 'Blue')).toBeFocused();
  await step(page, () => page.keyboard.press('Space'));
  expect(await boxes(page)).toEqual(['Button', 'Green', 'Orange', 'Blue']);
  await expect(box(page, 'Blue')).toBeFocused();
  expect(await stored(page, button)).toBeUndefined();

  // Each property has a list of its own.
  await step(page, () => box(page, 'Green').click());
  await preferredMenu(page).selectOption('Badge');
  expect(await boxes(page)).toEqual(['Button', 'Green', 'Orange', 'Blue']);
  await step(page, () => box(page, 'Blue', 'Badge').click());
  expect(await stored(page, button)).toEqual([icons.Green]);
  expect(await stored(page, button, 2)).toEqual([icons.Blue]);

  // The menu returns to "None" on another component, and when its property is removed.
  await select(page, icons.Blue!);
  await expect(preferredMenu(page)).toHaveCount(0);
  await select(page, button);
  await expect(chosen(page, 'Preferred values')).toHaveText('None');
  await preferredMenu(page).selectOption('Badge');
  await ok(page, { type: 'removeComponentProperty', id: button, property: badge });
  await expect(preferredMenu(page).locator('option')).toHaveText(['None', 'Icon']);
  await expect(chosen(page, 'Preferred values')).toHaveText('None');
  await ok(page, { type: 'undo' });
  await expect(preferredMenu(page).locator('option')).toHaveText(['None', 'Icon', 'Badge']);
  await expect(chosen(page, 'Preferred values')).toHaveText('None');
  await expect(preferredList(page)).toHaveCount(0);

  // It stays from a set to its variant, which is the same component.
  const copy = await one(page, { type: 'duplicateNodes', ids: [button] });
  const set = await one(page, { type: 'combineAsVariants', ids: [button, copy] });
  await select(page, set);
  await preferredMenu(page).selectOption('Icon');
  const inSet = await boxes(page);
  expect(inSet[0]).toBe('*Green');
  await select(page, button);
  await expect(chosen(page, 'Preferred values')).toHaveText('Icon');
  expect(await boxes(page)).toEqual(inSet);

  // At most eight rows show, and at 64 components the other boxes are disabled.
  const many: string[] = [];
  for (let at = 0; at < 66; at += 1) {
    const frame = { x: 20 * at, y: 600, width: 10, height: 10 };
    many.push(await component(page, `Dot ${at}`, frame, GREY));
  }
  await ok(page, { type: 'setPreferredValues', id: set, property, values: many.slice(0, 63) });
  await select(page, set);
  await preferredMenu(page).selectOption('Icon');
  const size = await preferredList(page).evaluate((list) => ({
    rows: list.clientHeight / list.querySelector('label')!.getBoundingClientRect().height,
    scrolls: list.scrollHeight > list.clientHeight,
  }));
  expect(size.rows).toBeGreaterThan(7);
  expect(size.rows).toBeLessThanOrEqual(8);
  expect(size.scrolls).toBe(true);
  const disabled = () => preferredList(page).locator('input:disabled').count();
  const total = (await boxes(page)).length;
  expect(await disabled()).toBe(0);
  await step(page, () => box(page, 'Dot 65').click());
  expect(await disabled()).toBe(total - 64);
  await expect(box(page, 'Dot 65')).toBeEnabled();
  await expect(box(page, 'Dot 64')).toBeDisabled();
  await step(page, () => box(page, 'Dot 0').click());
  expect(await disabled()).toBe(0);
  expect(await stored(page, set)).toEqual([...many.slice(1, 63), many[65]]);
});

for (const [language, prefer, value] of [
  ['en', (name: string) => `Prefer ${name} for Icon`, 'Property Icon'],
  ['ko', (name: string) => `${name} 선호: Icon`, '속성 Icon'],
] as const) {
  test(`V171-A15 the preferred values in a narrow column, ${language}`, async ({ page }) => {
    await open(page, `&lang=${language}`);
    const { icons, button, used } = await swaps(page);
    const long = ['A long name of a component that takes two lines', 'W'.repeat(60)] as const;
    await ok(page, { type: 'setNodeProps', id: icons.Orange!, props: { name: long[0] } });
    await ok(page, { type: 'setNodeProps', id: icons.Green!, props: { name: long[1] } });
    const narrow = () =>
      panel(page).evaluate((element) => {
        element.style.boxSizing = 'border-box';
        element.style.width = '239px';
      });
    const fits = async (part: string) => {
      const scope = `[data-testid="property-panel"] fieldset:has(${part})`;
      expect(await cutIn(page, scope)).toEqual([]);
      expect((await page.locator(scope).boundingBox())!.width).toBeLessThanOrEqual(239);
    };
    await select(page, button);
    await preferredMenu(page).selectOption('Icon');
    await narrow();
    for (const name of long) {
      await preferredList(page).getByLabel(prefer(name), { exact: true }).click();
    }
    expect(await stored(page, button)).toEqual([icons.Orange, icons.Green]);
    await fits('[data-testid="component-property-preferred"]');
    // A long name takes lines, and no room from its box.
    const widths = await preferredList(page)
      .locator('input')
      .evaluateAll((all) => all.map((input) => input.getBoundingClientRect().width));
    expect(new Set(widths).size).toBe(1);
    await preferredList(page).scrollIntoViewIfNeeded();
    await shoot(page, `preferred-narrow-${language}`);
    await select(page, used);
    await narrow();
    await expect(field(page, value).locator('optgroup')).toHaveCount(2);
    await fits(`[aria-label="${value}"]`);
  });
}
