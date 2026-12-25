import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import { pixels } from '../v30-export/support.js';

// V-122 contract (docs/plans/viz-v122-nested-instances-component-properties-contract.md),
// V122-A28: component properties on the next-host studio page, defined, referred to and set in the
// property panel. Runs in playwright.v122-component-properties.config.ts (headed Chrome and Edge,
// or the headless smoke project). V122_SHOTS names a folder for the screenshots.

type Hook = Readonly<{ editor: Editor }>;
type Point = Readonly<{ x: number; y: number }>;
type Box = Point & Readonly<{ width: number; height: number }>;
const SHOTS = process.env.V122_SHOTS;
const BLUE = { r: 0, g: 0, b: 1, a: 1 };
const ORANGE = { r: 1, g: 0.5, b: 0, a: 1 };
const GREEN = { r: 0, g: 1, b: 0, a: 1 };
const GREY = { r: 0.8, g: 0.8, b: 0.8, a: 1 };
/** Where the page's origin shows in the canvas, in px, at zoom 1. */
const ORIGIN = 40;

async function open(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?test=1&layout=studio&persist=1');
  await ready(page);
  const position = { x: -ORIGIN, y: -ORIGIN };
  await ok(page, { type: 'setViewport', camera: { position, zoom: 1 } });
  return errors;
}
async function ready(page: Page) {
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.getByTestId('studio')).toBeVisible();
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
const select = (page: Page, id: string) => ok(page, { type: 'setSelection', ids: [id] });

const read = (page: Page) =>
  page.evaluate(() => {
    const snapshot = (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot();
    return { nodes: snapshot.document.nodes, undo: snapshot.history.undoDepth };
  });
const nodeOf = async (page: Page, id: string) =>
  (await read(page)).nodes[id] as unknown as Record<string, unknown>;

/** A component `name` made of one rectangle that fills it. */
async function component(page: Page, name: string, frame: Box, fill: typeof BLUE) {
  const [box] = await ok(page, { type: 'createRectangle', name: `${name} box`, frame, fill });
  const [id] = await ok(page, { type: 'createSymbol', ids: [box!] });
  await ok(page, { type: 'setNodeProps', id: id!, props: { name } });
  return id!;
}
async function place(page: Page, symbol: string, parent: string | null, x: number, y: number) {
  const inside = parent === null ? {} : { parent };
  const [id] = await ok(page, { type: 'createInstance', symbol, ...inside });
  const { frame } = (await read(page)).nodes[id!]!;
  await ok(page, { type: 'setFrames', frames: [{ id: id!, frame: { ...frame, x, y } }] });
  return id!;
}

const canvas = (page: Page) => page.locator('[data-testid="studio-canvas"] canvas');
const panel = (page: Page) => page.getByTestId('property-panel');
const field = (page: Page, label: string) => panel(page).getByLabel(label, { exact: true });
const button = (page: Page, name: string) => panel(page).getByRole('button', { name, exact: true });

/** The canvas pixels of a page box, red, green and blue from 0 to 255. */
async function region(page: Page, box: Box): Promise<number[]> {
  const at = (await canvas(page).boundingBox())!;
  const shot = await pixels(page, await page.screenshot({ scale: 'css' }));
  const left = Math.round(at.x) + ORIGIN + box.x;
  const top = Math.round(at.y) + ORIGIN + box.y;
  const found: number[] = [];
  for (let y = top; y < top + box.height; y += 1) {
    for (let x = left; x < left + box.width; x += 1) {
      const from = (y * shot.width + x) * 4;
      for (const channel of [0, 1, 2]) found.push(Math.round(shot.data[from + channel]! * 255));
    }
  }
  return found;
}
const difference = (a: readonly number[], b: readonly number[]) =>
  Math.max(...a.map((value, index) => Math.abs(value - b[index]!)));
async function expectColour(page: Page, { x, y }: Point, colour: typeof BLUE) {
  const wanted = [colour.r, colour.g, colour.b].map((value) => value * 255);
  await expect
    .poll(async () => difference(await region(page, { x, y, width: 1, height: 1 }), wanted), {
      timeout: 45_000,
    })
    .toBeLessThanOrEqual(3);
}
async function expectPicture(page: Page, box: Box, picture: readonly number[], same: boolean) {
  const compared = expect.poll(async () => difference(await region(page, box), picture), {
    timeout: 45_000,
  });
  await (same ? compared.toBeLessThanOrEqual(3) : compared.toBeGreaterThan(60));
}

/** Runs `action`, which must record one undo step. */
async function step(page: Page, action: () => Promise<unknown>) {
  const { undo } = await read(page);
  await action();
  await expect.poll(async () => (await read(page)).undo).toBe(undo + 1);
}
const commit = async (page: Page, label: string, text: string) => {
  await field(page, label).fill(text);
  await field(page, label).press('Enter');
};
async function shoot(page: Page, name: string) {
  if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}
/** The rows of the property list: equally wide names, and each type on the line of its name. */
async function expectEvenRows(page: Page, count: number) {
  const widths: number[] = [];
  for (let index = 0; index < count; index += 1) {
    const name = (await field(page, `Component property ${index + 1} name`).boundingBox())!;
    const type = (await panel(page).getByTestId(`component-property-type-${index}`).boundingBox())!;
    widths.push(name.width);
    const middle = (box: Box) => box.y + box.height / 2;
    expect(Math.abs(middle(name) - middle(type)), `row ${index + 1}`).toBeLessThanOrEqual(1.5);
  }
  expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(0.5);
}
async function reload(page: Page) {
  // "saved" also stands in the half second before the last edit is written, so ask what a closing
  // tab asks: the studio then saves at once, and prevents the event while an edit is unsaved.
  const written = () =>
    page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  await expect.poll(written).toBe(true);
  await expect(page.getByTestId('studio-persist')).toHaveAttribute('data-persist', 'saved');
  const { nodes } = await read(page);
  await page.reload();
  await ready(page);
  await expect.poll(async () => (await read(page)).nodes).toEqual(nodes);
}

test('V122-A28 a button component with three properties', async ({ page }) => {
  const errors = await open(page);
  const icon = await component(page, 'Icon', { x: 0, y: 0, width: 30, height: 30 }, BLUE);
  const star = await component(page, 'Star', { x: 50, y: 0, width: 30, height: 30 }, ORANGE);
  const source = await component(page, 'Button', { x: 100, y: 0, width: 160, height: 50 }, GREY);
  const inside = await place(page, icon, source, 10, 10);
  const [label] = await ok(page, {
    type: 'createText',
    parent: source,
    frame: { x: 150, y: 10, width: 100, height: 30 },
    sizing: 'fixed',
    runs: [{ text: 'Go', family: 'Arial', size: 20, color: { r: 0, g: 0, b: 0, a: 1 } }],
  });
  const one = await place(page, source, null, 0, 100);
  const two = await place(page, source, null, 200, 100);
  const icons = [
    { x: 25, y: 125 },
    { x: 225, y: 125 },
  ];
  const texts = [
    { x: 50, y: 110, width: 100, height: 30 },
    { x: 250, y: 110, width: 100, height: 30 },
  ];

  // The boolean from the component's own list, renamed, then named by the icon.
  await select(page, source);
  await step(page, () => field(page, 'Add property').selectOption({ label: 'Boolean' }));
  await expect(field(page, 'Component property 1 name')).toHaveValue('Property 1');
  await expect(panel(page).getByTestId('component-property-type-0')).toHaveText('Boolean');
  await step(page, () => commit(page, 'Component property 1 name', 'Show icon'));
  await select(page, inside);
  await step(page, () => field(page, 'Visible property').selectOption({ label: 'Show icon' }));
  // The other two from the layers, each with its reference in one undo step.
  await step(page, () => field(page, 'Swap property').selectOption({ label: 'New property' }));
  await expect(field(page, 'Swap property').locator('option:checked')).toHaveText('Property 1');
  await select(page, label!);
  await step(page, () => field(page, 'Text property').selectOption({ label: 'New property' }));
  const bound = await nodeOf(page, label!);
  expect(bound).toHaveProperty('propertyRefs');
  await ok(page, { type: 'undo' });
  expect(await nodeOf(page, label!)).not.toHaveProperty('propertyRefs');
  expect((await nodeOf(page, source)).properties).toHaveLength(2);
  await ok(page, { type: 'redo' });
  expect(await nodeOf(page, label!)).toEqual(bound);
  await select(page, source);
  await step(page, () => commit(page, 'Component property 2 name', 'Kind'));
  await step(page, () => commit(page, 'Component property 3 name', 'Label'));
  // A name that is taken is refused by the field.
  await commit(page, 'Component property 3 name', 'Kind');
  await expect(field(page, 'Component property 3 name')).toHaveAttribute('aria-invalid', 'true');
  await commit(page, 'Component property 3 name', 'Label');
  for (const point of icons) await expectColour(page, point, BLUE);
  await expectEvenRows(page, 3);
  await field(page, 'Add property').scrollIntoViewIfNeeded();
  await shoot(page, 'property-definitions');

  // The instance shows the component's own content until it sets a value.
  await select(page, one);
  await expect(field(page, 'Property Label')).toHaveAttribute('placeholder', 'Go');
  await expect(field(page, 'Property Label')).toHaveValue('');
  await expect(field(page, 'Property Show icon')).toBeChecked();
  await expect(field(page, 'Property Kind')).toHaveValue(icon);
  for (const point of icons) await expectColour(page, point, BLUE);
  const before = [await region(page, texts[0]!), await region(page, texts[1]!)];
  // The label is drawn, the same in both.
  await expectPicture(page, texts[0]!, Array<number>(before[0]!.length).fill(204), false);
  expect(difference(before[0]!, before[1]!)).toBeLessThanOrEqual(3);

  // The Enter of an input method's composition commits nothing (V122-U5).
  await field(page, 'Property Label').fill('Continue');
  const { undo } = await read(page);
  for (const init of [{ isComposing: true }, { keyCode: 229 }]) {
    await field(page, 'Property Label').dispatchEvent('keydown', { key: 'Enter', ...init });
  }
  expect((await read(page)).undo).toBe(undo);
  expect(await nodeOf(page, one)).not.toHaveProperty('properties');
  await step(page, () => field(page, 'Property Label').press('Enter'));
  await expectPicture(page, texts[0]!, before[0]!, false);
  await step(page, () => field(page, 'Property Show icon').click());
  await expectColour(page, icons[0]!, GREY);
  await step(page, () => field(page, 'Property Show icon').click());
  await expectColour(page, icons[0]!, BLUE);
  // Switched on again it is a value of its own, though the component shows the same, so it resets.
  expect(Object.values((await nodeOf(page, one)).properties as object)).toContain(true);
  await expect(button(page, 'Reset property Show icon')).toBeVisible();
  await step(page, () => field(page, 'Property Kind').selectOption({ label: 'Star' }));
  await expectColour(page, icons[0]!, ORANGE);
  // The other instance is as it was.
  await expectColour(page, icons[1]!, BLUE);
  await expectPicture(page, texts[1]!, before[1]!, true);
  expect(await nodeOf(page, two)).not.toHaveProperty('properties');
  // The Layers list opens the star's layers under the icon (its box).
  await panel(page).getByTestId(`instance-layer-toggle-${inside}`).click();
  await expect(panel(page).getByTestId('instance-layers')).toContainText('Star box');
  await shoot(page, 'property-values');

  // A rename in the component renames the control; the value stays.
  await select(page, source);
  await step(page, () => commit(page, 'Component property 3 name', 'Caption'));
  await select(page, one);
  await expect(field(page, 'Property Caption')).toHaveValue('Continue');
  await expect(field(page, 'Property Label')).toHaveCount(0);
  // "Reset" returns one control to the component's content.
  await step(page, () => button(page, 'Reset property Kind').click());
  await expectColour(page, icons[0]!, BLUE);
  await expect(button(page, 'Reset property Kind')).toHaveCount(0);
  await step(page, () => field(page, 'Property Kind').selectOption({ label: 'Star' }));

  // A removed property takes its control, its reference and its value along.
  await select(page, source);
  await step(page, () => button(page, 'Remove component property Caption').click());
  await expect(field(page, 'Component property 3 name')).toHaveCount(0);
  expect(await nodeOf(page, label!)).not.toHaveProperty('propertyRefs');
  await select(page, one);
  await expect(field(page, 'Property Caption')).toHaveCount(0);
  await expectPicture(page, texts[0]!, before[0]!, true);

  await reload(page);
  await expectColour(page, icons[0]!, ORANGE);
  await expectColour(page, icons[1]!, BLUE);
  await select(page, one);
  await expect(field(page, 'Property Kind')).toHaveValue(star);
  await expect(field(page, 'Property Show icon')).toBeChecked();
  expect(errors).toEqual([]);
});

test('V122-A28 the properties of a set, and of a button inside a card', async ({ page }) => {
  const errors = await open(page);
  // Two variants, each with a dot; the set's boolean hides the dot in both.
  const small = await component(page, 'Small', { x: 0, y: 0, width: 60, height: 40 }, GREY);
  const large = await component(page, 'Large', { x: 100, y: 0, width: 60, height: 40 }, GREEN);
  const dots: string[] = [];
  for (const [parent, x] of [
    [small, 20],
    [large, 120],
  ] as const) {
    const frame = { x, y: 10, width: 20, height: 20 };
    const [dot] = await ok(page, {
      type: 'createRectangle',
      name: 'Dot',
      parent,
      frame,
      fill: BLUE,
    });
    dots.push(dot!);
  }
  const [set] = await ok(page, { type: 'combineAsVariants', ids: [small, large] });
  await ok(page, { type: 'setNodeProps', id: set!, props: { name: 'Chip' } });
  await select(page, set!);
  // The set's variant property is "Property 1" already, so the new name skips it.
  await step(page, () => field(page, 'Add property').selectOption({ label: 'Boolean' }));
  await expect(field(page, 'Component property 1 name')).toHaveValue('Property 2');
  await step(page, () => commit(page, 'Component property 1 name', 'Dot'));
  for (const dot of dots) {
    await select(page, dot);
    await step(page, () => field(page, 'Visible property').selectOption({ label: 'Dot' }));
  }
  // A selected variant shows its set's list, and one more property comes and goes.
  await select(page, large);
  await expect(field(page, 'Component property 1 name')).toHaveValue('Dot');
  await step(page, () => field(page, 'Add property').selectOption({ label: 'Text' }));
  await step(page, () => button(page, 'Remove component property Property 2').click());

  const card = await component(page, 'Card', { x: 200, y: 0, width: 100, height: 80 }, ORANGE);
  const chip = await place(page, small, card, 20, 20);
  const cards = [await place(page, card, null, 0, 150), await place(page, card, null, 150, 150)];
  const middles = [
    { x: 50, y: 190 },
    { x: 200, y: 190 },
  ];
  for (const point of middles) await expectColour(page, point, BLUE);

  // The chip of one card, through the Layers list.
  await select(page, cards[0]!);
  await panel(page).getByTestId(`instance-layer-${chip}`).click();
  await expect(field(page, 'Layer property Dot')).toBeChecked();
  await step(page, () => field(page, 'Layer property Dot').click());
  await expectColour(page, middles[0]!, GREY);
  await expectColour(page, middles[1]!, BLUE);
  // Another variant keeps the value.
  await step(page, () => field(page, 'Layer variant Property 1').selectOption('Large'));
  await expectColour(page, middles[0]!, GREEN);
  await expect(field(page, 'Layer property Dot')).not.toBeChecked();
  await shoot(page, 'property-nested');
  // The value and the renamed property come back from storage.
  await select(page, set!);
  await step(page, () => commit(page, 'Component property 1 name', 'Marker'));
  await reload(page);
  await expectColour(page, middles[0]!, GREEN);
  await expectColour(page, middles[1]!, BLUE);
  await select(page, cards[0]!);
  await panel(page).getByTestId(`instance-layer-${chip}`).click();
  await expect(field(page, 'Layer property Marker')).not.toBeChecked();
  await step(page, () => button(page, 'Reset layer property Marker').click());
  await expectColour(page, middles[0]!, BLUE);
  expect(errors).toEqual([]);
});
