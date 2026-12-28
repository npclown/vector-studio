import type { DocumentV8, NodeV8 } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import {
  canvasPixels,
  exportPixels,
  open,
  run,
  type Hook,
  type Pixels,
} from '../support/text-style-page.js';

// V-147 contract (docs/plans/viz-v147-variables-sizes-text-contract.md), V147-A10 and the open menus
// of A09: in the studio, spacing, a font size, words and visibility follow variables with two modes,
// in two frames of different modes and in an instance, all bound with real clicks. Boxes are read
// from the document, colours from PNG exports and, in the headed projects, from the WebGPU canvas.
// Runs in playwright.v39-styles.config.ts.

const A = { x: 40, y: 40 };
const B = { x: 40, y: 200 };
const SIZE = 30;
const RED = [255, 0, 0];
const BLUE = [0, 0, 255];
const paint = ([r, g, b]: readonly number[]) => ({ r: r! / 255, g: g! / 255, b: b! / 255, a: 1 });
const SHOTS = process.env.V147_SHOTS;

const docOf = (page: Page): Promise<DocumentV8> =>
  page.evaluate(() =>
    (window as unknown as { __p5Host: Hook }).__p5Host.editor.query({ type: 'document' }),
  );
const undoDepth = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __p5Host: Hook }).__p5Host.editor.query({ type: 'history' })
        .undoDepth,
  );
const select = (page: Page, ids: readonly string[]) =>
  run(page, { type: 'setSelection', ids: [...ids] });
const home = (page: Page) =>
  run(page, { type: 'setViewport', camera: { position: { x: 0, y: 0 }, zoom: 1 } });
const pixel = ({ rgba, width, scale }: Pixels, x: number, y: number) => {
  const at = (Math.round(y * scale) * width + Math.round(x * scale)) * 4;
  return [rgba[at]!, rgba[at + 1]!, rgba[at + 2]!];
};

test('V147-A10 spacing, sizes, words and visibility follow variables', async ({ page }) => {
  // Persistence on: the last part reloads the page.
  const errors = await open(page, '&persist=1');
  await home(page);
  const panel = page.getByTestId('styles-panel');
  /** One action is one undo step. */
  const step = async (edit: () => Promise<unknown>) => {
    const before = await undoDepth(page);
    await edit();
    await expect.poll(() => undoDepth(page)).toBe(before + 1);
  };
  const undo = () => run(page, { type: 'undo' });
  const redo = () => run(page, { type: 'redo' });
  const value = (index: number, mode: number) =>
    panel.getByLabel(`Variable ${index} mode ${mode} value`, { exact: true });
  const type = async (index: number, mode: number, text: string) => {
    await value(index, mode).fill(text);
    await step(() => value(index, mode).press('Enter'));
  };
  const bind = async (testId: string, option: string) => {
    await page.getByTestId(testId).click();
    const menu = page.getByTestId(`${testId}-menu`);
    await step(() => menu.getByRole('menuitem', { name: option }).click());
    await expect(menu).toHaveCount(0);
  };
  const chip = (testId: string) => page.getByTestId(`${testId}-binding`);

  // The variables: spacing 8 and 32, a font size, words, and a shown layer.
  await step(() => panel.getByRole('button', { name: 'Add number variable' }).click());
  await step(() => panel.getByRole('button', { name: 'Add mode' }).click());
  await type(1, 1, '8');
  await type(1, 2, '32');
  await step(() => panel.getByRole('button', { name: 'Add number variable' }).click());
  await type(2, 1, '10');
  await type(2, 2, '20');
  await step(() => panel.getByRole('button', { name: 'Add text variable' }).click());
  await expect(value(3, 1)).toHaveValue('Text');
  await type(3, 1, 'Buy');
  await type(3, 2, 'Purchase');
  await step(() => panel.getByRole('button', { name: 'Add boolean variable' }).click());
  await expect(value(4, 2)).toBeChecked();
  await step(() => value(4, 2).click());
  await expect(value(4, 2)).not.toBeChecked();
  const { modes, items } = (await docOf(page)).variables!;
  expect(items.map(({ name, type }) => [name, type])).toEqual([
    ['Number 1', 'number'],
    ['Number 2', 'number'],
    ['Text 1', 'string'],
    ['Boolean 1', 'boolean'],
  ]);
  const second = modes[1]!.id;
  // A text variable can use another one, and Detach gives the value back.
  await step(() => panel.getByRole('button', { name: 'Add text variable' }).click());
  const link = page.getByTestId(`variable-5-link-${second}`);
  await link.click();
  await expect(page.getByTestId(`variable-5-link-${second}-menu`)).toHaveText(
    'Use a variableText 1 = "Purchase"',
  );
  await step(() => page.getByTestId(`variable-5-link-${second}-option-1`).click());
  await expect(page.getByTestId(`variable-5-link-${second}-binding`)).toHaveText(
    'Text 1 = "Purchase"',
  );
  await step(() => panel.getByRole('button', { name: 'Delete variable 5' }).click());
  if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/v147-variables.png` });

  // The component: a text with the font size and the words, in a padding.
  const rectangle = async (colour: readonly number[], parent?: string) =>
    (
      await run(page, {
        type: 'createRectangle',
        // Right of the others, which auto layout reads as the last place.
        frame: { x: 900, y: 0, width: SIZE, height: SIZE },
        fill: paint(colour),
        ...(parent === undefined ? {} : { parent }),
      })
    )[0]!;
  const [holder] = await run(page, {
    type: 'createFrame',
    frame: { x: 500, y: 40, width: 100, height: 60 },
  });
  const [words] = await run(page, {
    type: 'createText',
    frame: { x: 0, y: 0, width: 0, height: 0 },
    runs: [{ text: 'x', family: 'Arial', size: 16, color: paint([0, 0, 0]) }],
    sizing: 'autoWidth',
    parent: holder!,
  });
  await select(page, [words!]);
  await expect(chip('bind-characters')).toHaveCount(0);
  await bind('bind-characters', 'Text 1');
  await expect(chip('bind-characters')).toHaveText('Text 1 = "Buy"');
  await page.getByTestId('bind-font-size').click();
  await expect(page.getByTestId('bind-font-size-menu').getByRole('menuitem')).toHaveText([
    'Number 1 = 8',
    'Number 2 = 10',
  ]);
  await page.keyboard.press('Escape');
  await bind('bind-font-size', 'Number 2');
  await expect(page.getByLabel('Font size', { exact: true })).toHaveValue('10');
  await expect(chip('bind-font-size')).toHaveText('Number 2 = 10');
  await run(page, { type: 'addAutoLayout', ids: [holder!] });
  await select(page, [holder!]);
  for (const side of ['top', 'right', 'bottom', 'left']) {
    await bind(`bind-padding-${side}`, 'Number 1');
    await expect(page.getByLabel(`Padding ${side}`, { exact: true })).toHaveValue('8');
  }
  const [component] = await run(page, { type: 'createSymbol', ids: [holder!] });

  // Two frames, each a red rectangle, an instance and a blue rectangle.
  const frames: string[] = [];
  const children: string[][] = [];
  for (const at of [A, B]) {
    const [frame] = await run(page, {
      type: 'createFrame',
      frame: { ...at, width: 400, height: 60 },
    });
    await run(page, { type: 'addAutoLayout', ids: [frame!] });
    await run(page, { type: 'setLayout', ids: [frame!], autoLayout: { direction: 'horizontal' } });
    const red = await rectangle(RED, frame);
    const [instance] = await run(page, {
      type: 'createInstance',
      symbol: component!,
      parent: frame!,
    });
    const blue = await rectangle(BLUE, frame);
    frames.push(frame!);
    children.push([red, instance!, blue]);
  }
  const [a, b] = frames as [string, string];
  // Both at once, from the keyboard for the gap.
  await select(page, frames);
  await page.getByTestId('bind-gap').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('bind-gap-option-1')).toBeFocused();
  await step(() => page.keyboard.press('Enter'));
  await expect(page.getByTestId('bind-gap')).toBeFocused();
  for (const side of ['top', 'right', 'bottom', 'left']) {
    await bind(`bind-padding-${side}`, 'Number 1');
  }
  await expect(chip('bind-gap')).toHaveText('Number 1 = 8');

  const boxes = async (frame: number): Promise<readonly NodeV8[]> => {
    const { nodes } = await docOf(page);
    return children[frame]!.map((id) => nodes[id]!);
  };
  /** The children stand in a row at `space` from the edges and from each other. */
  const spaced = async (frame: number, space: number, font: number) => {
    const { nodes } = await docOf(page);
    const { padding, gap } = (nodes[frames[frame]!] as Extract<NodeV8, { type: 'frame' }>)
      .autoLayout!;
    expect([gap, ...padding]).toEqual(Array(5).fill(space));
    let x = space;
    for (const child of await boxes(frame)) {
      if (!child.visible) continue;
      expect(child.frame.x, child.type).toBeCloseTo(x, 3);
      expect(child.frame.y, child.type).toBeCloseTo(space, 3);
      if (child.type === 'instance') {
        expect(child.frame.height).toBeCloseTo(2 * space + font * 1.2, 3);
      }
      x += child.frame.width + space;
    }
    expect(nodes[frames[frame]!]!.frame.width).toBeCloseTo(x, 3);
  };
  /** The middles of the visible rectangles have their colours, in exports and on the canvas. */
  const drawn = async () => {
    const spots: [string, number, number, readonly number[]][] = [];
    for (const [at, frame] of [A, B].entries()) {
      const [red, , blue] = await boxes(at);
      await select(page, [frames[at]!]);
      const pixels = await exportPixels(page, 420, 160);
      for (const [name, node, colour] of [
        ['red', red!, RED],
        ['blue', blue!, BLUE],
      ] as const) {
        if (!node.visible) continue;
        const x = node.frame.x + SIZE / 2;
        const y = node.frame.y + SIZE / 2;
        expect(pixel(pixels, x, y), `export, ${name} ${at}`).toEqual(colour);
        spots.push([`canvas, ${name} ${at}`, frame.x + x, frame.y + y, colour]);
      }
    }
    await select(page, []);
    const canvas = await canvasPixels(page);
    if (canvas === null) return;
    for (const [name, x, y, colour] of spots) expect(pixel(canvas, x, y), name).toEqual(colour);
  };
  await spaced(0, 8, 10);
  await spaced(1, 8, 10);

  // The second mode for the lower frame: laid out at once, its instance and neighbour included.
  await select(page, [b]);
  await step(() => page.getByTestId('variable-mode').selectOption({ label: 'Mode 2' }));
  await expect(chip('bind-gap')).toHaveText('Number 1 = 32');
  await expect(page.getByLabel('Gap', { exact: true })).toHaveValue('32');
  await spaced(0, 8, 10);
  await spaced(1, 32, 20);
  await drawn();
  if (SHOTS !== undefined) {
    await select(page, [b]);
    await page.screenshot({ path: `${SHOTS}/v147-frame.png` });
  }
  await undo();
  await spaced(1, 8, 10);
  await redo();
  await spaced(1, 32, 20);
  // What the instance shows: detached, its text has the second mode's words and size.
  await run(page, { type: 'detachInstances', ids: [children[1]![1]!] });
  const { nodes } = await docOf(page);
  expect(
    Object.values(nodes).flatMap((node) =>
      node.type === 'text' ? node.runs.map(({ text, size }) => `${text} ${size}`) : [],
    ),
  ).toEqual(expect.arrayContaining(['Buy 10', 'Purchase 20']));
  await undo();

  // A change of the values moves the children of both frames.
  await select(page, []);
  await type(1, 1, '16');
  await spaced(0, 16, 10);
  await spaced(1, 32, 20);
  await type(1, 2, '24');
  await spaced(1, 24, 20);
  await drawn();
  await undo();
  await undo();
  await spaced(0, 8, 10);
  await spaced(1, 32, 20);

  // A boolean variable hides the red rectangle of the lower frame alone.
  await select(page, [children[0]![0]!, children[1]![0]!]);
  await bind('bind-visible', 'Boolean 1');
  expect((await boxes(0))[0]!.visible).toBe(true);
  expect((await boxes(1))[0]!.visible).toBe(false);
  await expect(chip('bind-visible')).toHaveText('Boolean 1 = True');
  await spaced(1, 32, 20);
  await drawn();
  await undo();
  expect((await boxes(1))[0]!.visible).toBe(true);
  await spaced(1, 32, 20);
  await redo();

  // A width: bound, then ended by an edit in the field.
  await select(page, [children[1]![2]!]);
  await bind('bind-width', 'Number 1');
  await expect(page.getByLabel('W', { exact: true })).toHaveValue('32');
  await expect(chip('bind-width')).toHaveText('Number 1 = 32');
  await spaced(1, 32, 20);
  const field = page.getByLabel('W', { exact: true });
  await field.fill('30');
  await step(() => field.press('Enter'));
  await expect(chip('bind-width')).toHaveCount(0);
  // Detach keeps the value.
  await select(page, [a]);
  await page.getByTestId('bind-gap').click();
  await step(() => page.getByTestId('bind-gap-detach').click());
  await expect(chip('bind-gap')).toHaveCount(0);
  await expect(page.getByLabel('Gap', { exact: true })).toHaveValue('8');
  await undo();

  // Stored and read back.
  const before = await docOf(page);
  const written = () =>
    page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  await expect.poll(written).toBe(true);
  await page.reload();
  await expect(value(3, 2)).toHaveValue('Purchase');
  const after = await docOf(page);
  expect(after.variables).toEqual(before.variables);
  expect(after.nodes).toEqual(before.nodes);
  await home(page);
  await drawn();
  expect(errors).toEqual([]);
});

test('V147-A09 without a fitting variable the menus say so', async ({ page }) => {
  const errors = await open(page);
  await home(page);
  await run(page, { type: 'createVariable', name: 'Below', kind: 'number', value: -5 });
  const [text] = await run(page, {
    type: 'createText',
    frame: { x: 40, y: 40, width: 0, height: 0 },
    runs: [{ text: 'abc', family: 'Arial', size: 16, color: paint(RED) }],
    sizing: 'autoWidth',
  });
  await select(page, [text!]);
  for (const id of ['bind-font-size', 'bind-characters', 'bind-visible']) {
    await page.getByTestId(id).click();
    await expect(page.getByTestId(`${id}-menu`)).toHaveText('No variables');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId(id)).toBeFocused();
  }
  expect(errors).toEqual([]);
});

test('V147-A09 each field keeps its line, and no chip leaves the panel', async ({ page }) => {
  await open(page);
  const [frame] = await run(page, {
    type: 'createFrame',
    frame: { x: 40, y: 40, width: 200, height: 80 },
  });
  await run(page, { type: 'addAutoLayout', ids: [frame!] });
  await select(page, [frame!]);
  const property = page.getByTestId('property-panel');
  const box = async (locator: ReturnType<typeof page.getByTestId>) =>
    (await locator.boundingBox())!;
  const FIELDS = [
    ['W', 'bind-width', 'width'],
    ['H', 'bind-height', 'height'],
    ['Gap', 'bind-gap', 'gap'],
    ['Padding top', 'bind-padding-top', 'paddingTop'],
    ['Padding right', 'bind-padding-right', 'paddingRight'],
    ['Padding bottom', 'bind-padding-bottom', 'paddingBottom'],
    ['Padding left', 'bind-padding-left', 'paddingLeft'],
    ['Visible', 'bind-visible', 'visible'],
  ] as const;
  const beside = async () => {
    for (const [label, id] of FIELDS) {
      const field = await box(property.getByLabel(label, { exact: true }));
      const button = await box(page.getByTestId(id));
      expect(Math.abs(field.y + field.height / 2 - button.y - button.height / 2), id).toBeLessThan(
        6,
      );
      expect(button.x, id).toBeGreaterThanOrEqual(field.x + field.width);
      if (label !== 'Visible') expect(field.width, id).toBeGreaterThanOrEqual(72);
    }
  };
  await beside();
  for (const name of ['Number 1', 'Spacing between the cards of a list']) {
    const [number] = await run(page, { type: 'createVariable', name, kind: 'number', value: 24 });
    const [shown] = await run(page, { type: 'createVariable', name, kind: 'boolean', value: true });
    await select(page, [frame!]);
    for (const [, , key] of FIELDS) {
      const ref = { variable: key === 'visible' ? shown! : number! };
      await run(page, { type: 'bindProperty', ids: [frame!], key, ref });
    }
    await expect(page.getByTestId('bind-visible-binding')).toHaveText(`${name} = True`);
    await beside();
    const outer = await box(property);
    for (const [label, id] of FIELDS) {
      const chip = await box(page.getByTestId(`${id}-binding`));
      const field = await box(property.getByLabel(label, { exact: true }));
      expect(chip.y, id).toBeGreaterThanOrEqual(field.y + field.height - 1);
      expect(chip.x + chip.width, id).toBeLessThanOrEqual(outer.x + outer.width);
    }
    if (SHOTS !== undefined) {
      await property.screenshot({ path: `${SHOTS}/v147-chips-${name.length}.png` });
    }
  }

  // The two chips of the Text section, with a long name.
  const name = 'Words on the button of the first page';
  const [text] = await run(page, {
    type: 'createText',
    frame: { x: 40, y: 200, width: 0, height: 0 },
    runs: [{ text: 'x', family: 'Arial', size: 16, color: paint(RED) }],
    sizing: 'autoWidth',
  });
  const [words] = await run(page, { type: 'createVariable', name, kind: 'string', value: 'Buy' });
  const [size] = await run(page, { type: 'createVariable', name, kind: 'number', value: 24 });
  await run(page, {
    type: 'bindProperty',
    ids: [text!],
    key: 'characters',
    ref: { variable: words! },
  });
  await run(page, {
    type: 'bindProperty',
    ids: [text!],
    key: 'fontSize',
    ref: { variable: size! },
  });
  await select(page, [text!]);
  const outer = await box(property);
  for (const id of ['bind-characters', 'bind-font-size']) {
    const chip = await box(page.getByTestId(`${id}-binding`));
    expect(chip.x, id).toBeGreaterThanOrEqual(outer.x);
    expect(chip.x + chip.width, id).toBeLessThanOrEqual(outer.x + outer.width);
  }
  const caption = await box(property.getByText('Text variable', { exact: true }));
  expect(caption.height, 'the caption stays on one line').toBeLessThan(20);
});
