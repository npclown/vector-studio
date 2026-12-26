import { expect, test, type Page } from '@playwright/test';
import {
  BLUE,
  box,
  canvas,
  documentOf,
  home,
  ok,
  open,
  ORANGE,
  paint,
  pointAt,
  read,
  ready,
  shoot,
  shows,
  states,
  WHITE,
  type Hook,
} from './support.js';

// V-129 contract (docs/plans/viz-v129-editable-booleans-contract.md), unit U4, V129-A12 and A14: a
// boolean made, edited, flattened and released with the studio's own controls. Runs in
// playwright.v129-editable-booleans.config.ts.

const square = (colour = ORANGE) => ({ cornerRadii: [0, 0, 0, 0], ...paint(colour) });

/** A white artboard with a blue square, and an orange one that covers a corner of it. */
function pair() {
  const { add, document } = documentOf(['board']);
  add('board', 'page', 'frame', box(0, 0, 440, 340), {
    children: ['One', 'Two'],
    ...paint(WHITE),
  });
  add('One', 'board', 'rectangle', box(20, 20, 100, 100), square(BLUE));
  add('Two', 'board', 'rectangle', box(70, 70, 100, 100), square());
  return document;
}

const press = async (page: Page, x: number, y: number) =>
  page.mouse.click(...(await pointAt(page, x, y)));
const enter = async (page: Page, x: number, y: number) =>
  page.mouse.dblclick(...(await pointAt(page, x, y)));
const selected = (page: Page) => expect.poll(async () => (await read(page)).selection);
const undo = async (page: Page) => {
  await canvas(page).focus();
  await page.keyboard.press('ControlOrMeta+Z');
};
/** Presses at the first point and moves to the second, without a release. */
async function drag(page: Page, from: readonly [number, number], to: readonly [number, number]) {
  await page.mouse.move(...(await pointAt(page, ...from)));
  await page.mouse.down();
  await page.mouse.move(...(await pointAt(page, from[0] + 6, from[1] + 6)), { steps: 3 });
  await page.mouse.move(...(await pointAt(page, ...to)), { steps: 8 });
}
/** The number of paths in the SVG of one layer. */
const paths = (page: Page, id: string) =>
  page.evaluate((only) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    return editor.query({ type: 'exportSvg', ids: [only] })?.match(/<path/gu)?.length;
  }, id);

test('V129-A12 a boolean is made, edited, changed, flattened and released in the studio', async ({
  page,
}) => {
  await open(page, pair());
  await press(page, 30, 30);
  await selected(page).toEqual(['One']);
  await page.keyboard.down('Shift');
  await press(page, 150, 150);
  await page.keyboard.up('Shift');
  await selected(page).toEqual(['One', 'Two']);

  // Create, in the style of the bottom one.
  await page.getByTestId('property-boolean-union').click();
  const id = (await read(page)).selection[0]!;
  expect((await read(page)).nodes[id]).toMatchObject({
    type: 'boolean',
    op: 'union',
    name: 'Union',
    children: ['One', 'Two'],
  });
  await shows(page, [
    [30, 30, BLUE],
    [150, 150, BLUE],
    [150, 40, WHITE],
  ]);
  await page.getByTestId('layer-toggle-board').click();
  const icon = page.getByTestId(`layer-icon-${id}`);
  await expect(icon).toHaveAttribute('data-icon', 'boolean-union');

  // Drag a source: the picture follows it before the release.
  await enter(page, 150, 150);
  await selected(page).toEqual(['Two']);
  // Away from the handles of its corners' radii.
  await drag(page, [140, 130], [200, 130]);
  await shows(page, [
    [210, 110, BLUE],
    [110, 135, WHITE],
    [30, 30, BLUE],
  ]);
  await page.mouse.up();
  await undo(page);
  await shows(page, [
    [210, 110, WHITE],
    [110, 135, BLUE],
  ]);

  // Change the operation, from the panel and from the toolbar.
  await page.keyboard.press('Escape');
  await selected(page).toEqual([id]);
  const operation = page.getByTestId('property-boolean-operation');
  await expect(operation).toHaveValue('union');
  await page.getByTestId('boolean-exclude').click();
  await expect(operation).toHaveValue('exclude');
  await expect(page.getByTestId('boolean-exclude')).toHaveAttribute('aria-pressed', 'true');
  // V129-A19: the default name in the layer list follows, from either control.
  const row = page.getByTestId(`layer-name-${id}`);
  await expect(row).toHaveText('Exclude');
  await operation.selectOption('subtract');
  await expect(icon).toHaveAttribute('data-icon', 'boolean-subtract');
  await expect(row).toHaveText('Subtract');
  const cut = [
    [30, 30, BLUE],
    [100, 100, WHITE],
    [150, 150, WHITE],
  ] as const;
  await shows(page, cut);

  // Pick the subtracted source where nothing shows, and step with the keys.
  await enter(page, 30, 30);
  await selected(page).toEqual(['One']);
  await press(page, 150, 150);
  await selected(page).toEqual(['Two']);
  await page.keyboard.press('Tab');
  await selected(page).toEqual(['One']);
  await page.keyboard.press('Shift+Tab');
  await selected(page).toEqual(['Two']);
  await page.keyboard.press('Shift+Enter');
  await selected(page).toEqual([id]);
  await shoot(page, 'v129-u4-subtract');

  // Hide the sources in the layer list, one after the other.
  await page.getByTestId(`layer-toggle-${id}`).click();
  await page.getByTestId('layer-visible-Two').click();
  await shows(page, [
    [30, 30, BLUE],
    [105, 105, BLUE],
  ]);
  await expect(page.getByTestId(`layer-sign-${id}`)).toHaveCount(0);
  await page.getByTestId('layer-visible-One').click();
  await shows(page, [
    [30, 30, WHITE],
    [105, 105, WHITE],
  ]);
  await ok(page, { type: 'setSelection', ids: [id] });
  const sentence = 'The shapes leave nothing to draw';
  await expect(page.getByTestId(`layer-sign-${id}`)).toHaveAttribute('title', sentence);
  await expect(page.getByTestId('property-boolean-sign')).toHaveText(sentence);
  await shoot(page, 'v129-u4-empty');
  await undo(page);
  await undo(page);
  await ok(page, { type: 'setSelection', ids: [id] });

  // Flatten from the menu, undo, and release.
  await page.mouse.click(...(await pointAt(page, 30, 30)), { button: 'right' });
  await page.getByTestId('context-sub-path').click();
  await expect(page.getByTestId('context-flatten')).toBeVisible();
  await shoot(page, 'v129-u4-menu');
  await page.getByTestId('context-flatten').click();
  expect((await read(page)).nodes[id]).toMatchObject({ type: 'path', name: 'Subtract' });
  await selected(page).toEqual([id]);
  await shows(page, cut);
  await undo(page);
  expect((await read(page)).nodes[id]).toMatchObject({ type: 'boolean' });
  await canvas(page).focus();
  await page.keyboard.press('ControlOrMeta+Shift+G');
  await selected(page).toEqual(['One', 'Two']);
  await shows(page, [
    [30, 30, BLUE],
    [100, 100, ORANGE],
    [150, 150, ORANGE],
  ]);
  await undo(page);
  await shows(page, cut);

  // Read back after a reload.
  const before = await read(page);
  const written = () =>
    page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  await expect.poll(written).toBe(true);
  await page.reload();
  await ready(page);
  const after = await read(page);
  expect([after.id, after.nodes]).toEqual([before.id, before.nodes]);
  await home(page);
  await shows(page, cut);
});

test('V129-A12 Ctrl+E as the page receives it flattens the selected boolean', async ({ page }) => {
  await open(page, pair());
  await ok(page, { type: 'booleanNodes', ids: ['One', 'Two'], op: 'exclude' });
  const id = (await read(page)).selection[0]!;
  await canvas(page).focus();
  await page.keyboard.press('ControlOrMeta+E');
  await expect.poll(async () => (await read(page)).nodes[id]!.type).toBe('path');
  await shows(page, [
    [30, 30, BLUE],
    [100, 100, WHITE],
    [150, 150, BLUE],
  ]);
});

test('V129-A14 a boolean in a component, with a source that an instance hides', async ({
  page,
}) => {
  const { add, document } = documentOf(['board']);
  const ref = { propertyRefs: { visible: 'hole' } };
  add('board', 'page', 'frame', box(0, 0, 440, 340), {
    children: ['Badge', 'Copy'],
    ...paint(WHITE),
  });
  add('Badge', 'board', 'symbol', box(20, 20, 160, 160), {
    children: ['Cut'],
    properties: [{ id: 'hole', name: 'Show hole', type: 'boolean' }],
    ...paint(WHITE),
  });
  add('Cut', 'Badge', 'boolean', box(10, 10, 100, 100), {
    op: 'subtract',
    children: ['Base', 'Hole'],
    ...paint(BLUE),
  });
  add('Base', 'Cut', 'rectangle', box(0, 0, 100, 100), square());
  add('Hole', 'Cut', 'rectangle', box(30, 30, 40, 40), { ...square(), ...ref });
  add('Copy', 'board', 'instance', box(220, 20, 160, 160), {
    symbol: 'Badge',
    textOverrides: {},
  });
  await open(page, document);
  await shows(page, [
    [40, 40, BLUE],
    [80, 80, WHITE],
    [240, 40, BLUE],
    [280, 80, WHITE],
  ]);
  await ok(page, { type: 'setInstanceProperty', id: 'Copy', property: 'hole', value: false });
  await shows(page, [
    [80, 80, WHITE],
    [280, 80, BLUE],
  ]);
  expect(await paths(page, 'Cut')).toBe(1);

  // A source of the component is dragged, and both show it.
  await ok(page, { type: 'setInstanceProperty', id: 'Copy', property: 'hole', value: null });
  await ok(page, { type: 'setScope', id: 'Cut' });
  await drag(page, [80, 80], [80, 110]);
  await page.mouse.up();
  await selected(page).toEqual(['Hole']);
  await ok(page, { type: 'setSelection', ids: [] });
  await shows(page, [
    [80, 70, BLUE],
    [80, 110, WHITE],
    [280, 70, BLUE],
    [280, 110, WHITE],
  ]);
});

test('V129-A14 a source path is edited, and a boolean of 50 shapes follows a drag', async ({
  page,
}) => {
  const { add, document } = documentOf(['board']);
  const many = Array.from({ length: 50 }, (_, i) => `r${i}`);
  add('board', 'page', 'frame', box(0, 0, 700, 600), {
    children: ['Many', 'Cut'],
    ...paint(WHITE),
  });
  // The timing input T4 of the contract.
  add('Many', 'board', 'boolean', box(0, 0, 0, 0), {
    op: 'union',
    children: many,
    ...paint(BLUE),
  });
  many.forEach((id, i) => {
    const at = [20 + 45 * (i % 10), 20 + 45 * Math.floor(i / 10)] as const;
    add(id, 'Many', 'rectangle', box(...at, 60, 60), {
      ...square(),
      cornerRadii: [8, 8, 8, 8],
      rotation: 0.05 * i,
    });
  });
  add('Cut', 'board', 'boolean', box(20, 350, 200, 200), {
    op: 'subtract',
    children: ['Base', 'Tip'],
    ...paint(BLUE),
  });
  add('Base', 'Cut', 'rectangle', box(0, 0, 200, 200), square());
  add('Tip', 'Cut', 'path', box(50, 50, 100, 100), {
    path: {
      verbs: ['move', 'line', 'line', 'close'],
      points: [0, 0, 1, 0, 0, 1],
      fillRule: 'nonzero',
    },
    ...paint(ORANGE),
  });
  // The frame that fits the turned shapes is the editor's to compute.
  await open(page, { ...document, nodes: fitted(document.nodes, 'Many') });
  await shows(page, [
    [90, 420, WHITE],
    [150, 480, BLUE],
    [45, 45, BLUE],
    [455, 230, BLUE],
    [600, 300, WHITE],
  ]);

  // The anchor at the triangle's right end moves down, and the hole with it.
  await ok(page, { type: 'enterPathEdit', id: 'Tip' });
  await drag(page, [170, 400], [170, 500]);
  await page.mouse.up();
  await ok(page, { type: 'exitPathEdit' });
  await ok(page, { type: 'setSelection', ids: [] });
  await shows(page, [
    [130, 480, WHITE],
    [130, 410, BLUE],
  ]);

  await ok(page, { type: 'setScope', id: 'Many' });
  await drag(page, [455, 230], [600, 300]);
  await page.mouse.up();
  await selected(page).toEqual(['r49']);
  await ok(page, { type: 'setSelection', ids: [] });
  await shows(page, [
    [600, 300, BLUE],
    [468, 243, WHITE],
    [45, 45, BLUE],
  ]);
  expect(await states(page)).toEqual({ Many: 'ok', Cut: 'ok' });
  await shoot(page, 'v129-u4-many');
});

type Box = ReturnType<typeof box>;
/** `nodes` with the frame of `id` fitted to its turned children, which move into its space. */
function fitted(nodes: Readonly<Record<string, Readonly<Record<string, unknown>>>>, id: string) {
  const inside = Object.values(nodes).filter((node) => node.parent === id);
  const bounds = inside.map((node) => {
    const { x, y, width, height } = node.frame as Box;
    const [cos, sin] = [Math.cos(node.rotation as number), Math.sin(node.rotation as number)];
    const half = [
      (Math.abs(width * cos) + Math.abs(height * sin)) / 2,
      (Math.abs(width * sin) + Math.abs(height * cos)) / 2,
    ] as const;
    const [cx, cy] = [x + width / 2, y + height / 2];
    return [cx - half[0], cy - half[1], cx + half[0], cy + half[1]] as const;
  });
  const [left, top] = [0, 1].map((k) => Math.min(...bounds.map((edge) => edge[k]!))) as [
    number,
    number,
  ];
  const [right, bottom] = [2, 3].map((k) => Math.max(...bounds.map((edge) => edge[k]!))) as [
    number,
    number,
  ];
  const moved = inside.map((node) => {
    const { x, y, width, height } = node.frame as Box;
    return [node.id as string, { ...node, frame: box(x - left, y - top, width, height) }] as const;
  });
  return {
    ...nodes,
    ...Object.fromEntries(moved),
    [id]: { ...nodes[id], frame: box(left, top, right - left, bottom - top) },
  };
}
