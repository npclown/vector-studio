import type { Command, Editor, RectangleNodeV8, TextNodeV8 } from '@vector-studio/editor-core';
import { expect, test, type Locator, type Page } from '@playwright/test';

// V-181 contract (docs/plans/viz-v181-page-selection-rows-contract.md), V181-A1 to A5: selected page
// text does not take the drags of rows, grips and the colour picker, and Ctrl+A outside the canvas
// selects the layers. Runs in playwright.v57-canvas-focus.config.ts.

type Hook = Readonly<{ editor: Editor }>;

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

async function open(page: Page): Promise<void> {
  await page.goto('/?test=1&layout=studio');
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.locator('canvas[data-text-edit-focus]')).toBeVisible();
  // V-144: the canvas takes the focus once the studio is open.
  await expect.poll(() => focused(page)).toBe('canvas');
}

const focused = (page: Page) =>
  page.evaluate(() => document.activeElement?.tagName.toLowerCase() ?? '');
const selectedText = (page: Page) => page.evaluate(() => String(getSelection()));

/** Selects the page's text, as the browser does for `Ctrl+A` outside the studio's rules. */
async function selectPage(page: Page, over: Locator): Promise<void> {
  await page.evaluate(() => getSelection()!.selectAllChildren(document.body));
  expect(await over.evaluate((node) => getSelection()!.containsNode(node, true))).toBe(true);
}

/** A rectangle with a name of its own. */
async function box(page: Page, name: string): Promise<string> {
  const [id] = await run(page, { type: 'createRectangle', frame });
  await run(page, { type: 'setNodeProps', id: id!, props: { name } });
  return id!;
}

/** A real mouse drag from the middle of `from` to just inside the top of `to`. */
async function drag(page: Page, from: Locator, to: Locator): Promise<void> {
  await from.scrollIntoViewIfNeeded();
  const start = (await from.boundingBox())!;
  const end = (await to.boundingBox())!;
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x + end.width / 2, end.y + 2, { steps: 6 });
  await page.mouse.up();
}

type Case = Readonly<{
  /** Makes two or more entries; what is dragged and onto what. */
  make: (page: Page) => Promise<readonly [Locator, Locator]>;
  /** The names in their stored order. */
  order: (page: Page) => Promise<string>;
  before: string;
  after: string;
}>;

/** Names in their stored order. */
const names = (page: Page, of: 'layers' | 'pages' | 'colours' | 'variables' | 'properties') =>
  page.evaluate((wanted) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { document } = editor.getSnapshot();
    const nodes = Object.values(document.nodes);
    const lists = {
      layers: () => document.pages[0]!.children.map((id) => document.nodes[id]!),
      pages: () => document.pages,
      colours: () => document.colorStyles ?? [],
      variables: () => document.variables?.items ?? [],
      properties: () =>
        nodes.flatMap((node) => (node.type === 'symbol' ? (node.properties ?? []) : [])),
    };
    return lists[wanted]()
      .map(({ name }) => name)
      .join(' ');
  }, of);

const RED = { r: 1, g: 0, b: 0, a: 1 };
const frame = { x: 100, y: 100, width: 60, height: 40 };

const cases: Record<string, Case> = {
  'a layer row': {
    make: async (page) => {
      const ids: string[] = [];
      for (const name of ['A', 'B', 'C']) {
        ids.push(await box(page, name));
      }
      // The list shows the front layer first.
      return [page.getByTestId(`layer-name-${ids[0]!}`), page.getByTestId(`layer-name-${ids[2]!}`)];
    },
    order: (page) => names(page, 'layers'),
    before: 'A B C',
    after: 'B C A',
  },
  'a page row': {
    make: async (page) => {
      await run(page, { type: 'addPage', name: 'Second' });
      const rows = page.getByTestId('pages').locator('button');
      await expect(rows).toHaveCount(2);
      return [rows.nth(1), rows.nth(0)];
    },
    order: (page) => names(page, 'pages'),
    before: 'Page 1 Second',
    after: 'Second Page 1',
  },
  'the grip of a colour style': {
    make: async (page) => {
      for (const name of ['A', 'B']) {
        await run(page, { type: 'createColorStyle', name, paint: RED });
      }
      return [
        page.getByRole('button', { name: 'Move style 2', exact: true }),
        page.getByLabel('Style 1 name', { exact: true }),
      ];
    },
    order: (page) => names(page, 'colours'),
    before: 'A B',
    after: 'B A',
  },
  'the grip of a variable': {
    make: async (page) => {
      for (const name of ['A', 'B']) {
        await run(page, { type: 'createVariable', name, kind: 'number', value: 1 });
      }
      return [
        page.getByRole('button', { name: 'Move variable 2', exact: true }),
        page.getByLabel('Variable 1 name', { exact: true }),
      ];
    },
    order: (page) => names(page, 'variables'),
    before: 'A B',
    after: 'B A',
  },
  'the grip of a component property': {
    make: async (page) => {
      const ids = await run(page, { type: 'createRectangle', frame });
      const [id] = await run(page, { type: 'createSymbol', ids });
      for (const name of ['A', 'B']) {
        await run(page, { type: 'addComponentProperty', id: id!, name, kind: 'boolean' });
      }
      await run(page, { type: 'setSelection', ids: [id!] });
      return [
        page.getByRole('button', { name: 'Move component property B', exact: true }),
        page.getByRole('group', { name: 'Component property A', exact: true }),
      ];
    },
    order: (page) => names(page, 'properties'),
    before: 'A B',
    after: 'B A',
  },
};

for (const [name, { make, order, before, after }] of Object.entries(cases)) {
  test(`V181-A1 ${name} is dragged with the page's text selected`, async ({ page }) => {
    await open(page);
    const [from, to] = await make(page);
    await expect(from).toBeVisible();
    expect(await order(page)).toBe(before);
    await selectPage(page, from);
    await drag(page, from, to);
    expect(await order(page)).toBe(after);
    expect(await selectedText(page)).toBe('');
  });
}

test("V181-A1 the colour picker is dragged with the page's text selected", async ({ page }) => {
  await open(page);
  const id = await box(page, 'A');
  await run(page, { type: 'setSelection', ids: [id] });
  await page.getByTestId('fill-colour-picker').click();
  const fill = () =>
    page.evaluate((node) => {
      const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
      return JSON.stringify((editor.getSnapshot().document.nodes[node] as RectangleNodeV8).fills);
    }, id);
  for (const part of ['area', 'hue', 'alpha']) {
    const thumb = page.getByTestId(`fill-colour-picker-dialog-${part}`);
    await expect(thumb).toBeVisible();
    const before = await fill();
    await selectPage(page, thumb);
    const at = (await thumb.boundingBox())!;
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await page.mouse.down();
    await page.mouse.move(at.x + at.width / 4, at.y + at.height / 2, { steps: 6 });
    await page.mouse.up();
    expect(await fill(), part).not.toBe(before);
    expect(await selectedText(page), part).toBe('');
  }
});

test("V181-A2 a right press on a page row leaves the page's text selected", async ({ page }) => {
  await open(page);
  const row = page.getByTestId('pages').locator('button').first();
  await selectPage(page, row);
  // By script, since browsers differ in what their own right press does to a selection.
  await row.dispatchEvent('pointerdown', { pointerType: 'mouse', button: 2, pointerId: 1 });
  expect(await selectedText(page)).not.toBe('');
  await row.dispatchEvent('pointerdown', { pointerType: 'mouse', button: 0, pointerId: 1 });
  expect(await selectedText(page)).toBe('');
});

const selection = (page: Page) =>
  page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { selection: ids, document } = editor.getSnapshot();
    return ids
      .map((id) => document.nodes[id]!.name)
      .sort()
      .join(' ');
  });

/** Layers A, B, hidden C and locked D, with A selected. */
async function layers(page: Page): Promise<Readonly<Record<'a' | 'b' | 'c' | 'd', string>>> {
  await open(page);
  const a = await box(page, 'A');
  const b = await box(page, 'B');
  const c = await box(page, 'C');
  const d = await box(page, 'D');
  await run(page, { type: 'setNodeProps', id: c, props: { visible: false } });
  await run(page, { type: 'setNodeProps', id: d, props: { locked: true } });
  await run(page, { type: 'setSelection', ids: [a] });
  await expect(page.getByTestId(`layer-name-${a}`)).toBeVisible();
  return { a, b, c, d };
}

const controls: Record<string, (page: Page) => Locator> = {
  'a checkbox of the panel': (page) =>
    page.locator('.vs-right input[type="checkbox"]:enabled').first(),
  'the opacity slider': (page) => page.locator('.vs-right input[type="range"]:enabled').first(),
  'a menu of the panel': (page) => page.locator('.vs-right select:enabled').first(),
  'a button of the panel': (page) => page.getByTestId('flip-horizontal'),
  'a layer row': (page) => page.locator('[data-testid^="layer-name-"]').first(),
  'a page row': (page) => page.getByTestId('pages').locator('button').first(),
  'a toolbar button': (page) => page.locator('.vs-topbar [aria-pressed]:enabled').first(),
  'a status bar button': (page) => page.getByTestId('shortcuts'),
};

/** Ctrl+A selected A and B alone, and Delete acts on them. */
async function selectsLayers(page: Page): Promise<void> {
  await page.keyboard.press('Control+a');
  expect(await selection(page)).toBe('A B');
  expect(await selectedText(page)).toBe('');
  expect(await focused(page)).toBe('canvas');
  await page.keyboard.press('Delete');
  expect(await names(page, 'layers')).toBe('C D');
}

for (const [name, control] of Object.entries(controls)) {
  test(`V181-A3 Ctrl+A on ${name} selects the layers`, async ({ page }) => {
    await layers(page);
    await control(page).focus();
    await expect(control(page)).toBeFocused();
    await selectsLayers(page);
  });
}

test('V181-A3 Ctrl+A after Tab from a field selects the layers', async ({ page }) => {
  await layers(page);
  await page.getByTestId('layer-search').focus();
  await page.keyboard.press('Tab');
  expect(await focused(page)).toBe('button');
  await selectsLayers(page);
});

test('V181-A3 Ctrl+A with the focus nowhere selects the layers', async ({ page }) => {
  await layers(page);
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  // A heading's text, which the user had selected.
  await page.evaluate(() =>
    getSelection()!.selectAllChildren(document.querySelector('.vs-pages h2')!),
  );
  expect(await selectedText(page)).not.toBe('');
  await selectsLayers(page);
});

test('V181-A4 Ctrl+A acts on an entered group and on a path being edited', async ({ page }) => {
  const { a, b } = await layers(page);
  await box(page, 'E');
  const [group] = await run(page, { type: 'groupNodes', kind: 'group', ids: [a, b] });
  await run(page, { type: 'setScope', id: group! });
  await run(page, { type: 'setSelection', ids: [a] });
  await page.getByTestId('flip-horizontal').focus();
  await page.keyboard.press('Control+a');
  expect(await selection(page)).toBe('A B');

  await run(page, { type: 'setScope', id: null });
  const [path] = await run(page, {
    type: 'createPath',
    verbs: ['move', 'line', 'line'],
    points: [100, 100, 160, 100, 160, 140],
  });
  await run(page, { type: 'setSelection', ids: [path!] });
  await run(page, { type: 'enterPathEdit', id: path! });
  await page.getByTestId('pages').locator('button').first().focus();
  await page.keyboard.press('Control+a');
  const anchors = await page.evaluate(
    () =>
      (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot().pathEdit?.anchors
        .length,
  );
  expect(anchors).toBe(3);
});

test('V181-A4 Ctrl+A on Bold selects the text being edited', async ({ page }) => {
  await layers(page);
  const [id] = await run(page, {
    type: 'createText',
    frame: { x: 300, y: 300, width: 0, height: 0 },
    runs: [{ text: 'HHHH', family: 'Arial', size: 40, color: { r: 0, g: 0, b: 0, a: 1 } }],
    sizing: 'autoWidth',
  });
  await run(page, { type: 'setTool', tool: 'select' });
  await run(page, { type: 'enterTextEdit', id: id! });
  await page.getByTestId('text-bold').focus();
  await page.keyboard.press('Control+a');
  expect(await selectedText(page)).toBe('');
  expect(await focused(page)).toBe('textarea');
  await page.keyboard.type('ab');
  const text = await page.evaluate((node) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    return (editor.getSnapshot().document.nodes[node] as TextNodeV8).runs
      .map((entry) => entry.text)
      .join('');
  }, id!);
  expect(text).toBe('ab');
});

test('V181-A4 the key of a Korean layout, and the find panel', async ({ page }) => {
  const { a } = await layers(page);
  const button = page.getByTestId('flip-horizontal');
  await button.focus();
  const hangul = (ctrlKey: boolean, more: object = {}) =>
    button.evaluate(
      (target, init) =>
        target.dispatchEvent(
          new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }),
        ),
      { key: 'ㅁ', code: 'KeyA', ctrlKey, ...more },
    );
  // A composing key, and the letter alone, are not taken.
  expect(await hangul(true, { isComposing: true })).toBe(true);
  expect(await hangul(true, { keyCode: 229 })).toBe(true);
  expect(await hangul(false)).toBe(true);
  expect(await selection(page)).toBe('A');
  expect(await hangul(true)).toBe(false);
  expect(await selection(page)).toBe('A B');

  await run(page, { type: 'setSelection', ids: [a] });
  await page.locator('canvas[data-text-edit-focus]').focus();
  await page.keyboard.press('Control+f');
  await page.getByTestId('find-close').focus();
  await page.keyboard.press('Control+a');
  expect(await selection(page)).toBe('A B');
});

test('V181-A4 a value not written yet goes to the layers selected before', async ({ page }) => {
  const { a, b } = await layers(page);
  const read = () =>
    page.evaluate(
      (ids) => {
        const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
        const { document, history } = editor.getSnapshot();
        return { opacity: ids.map((id) => document.nodes[id]!.opacity), undo: history.undoDepth };
      },
      [a, b],
    );
  const { undo } = await read();
  await controls['the opacity slider']!(page).focus();
  await page.keyboard.down('ArrowLeft');
  await page.keyboard.press('Control+a');
  await page.keyboard.up('ArrowLeft');
  const after = await read();
  expect(after.opacity[0]).toBeLessThan(1);
  expect(after.opacity[1]).toBe(1);
  expect(after.undo).toBe(undo + 1);
  expect(await selection(page)).toBe('A B');
});

test('V181-A5 a text field, a dialog, and an open menu keep the key', async ({ page }) => {
  await layers(page);
  const press = async (chord = 'Control+a') => {
    await page.keyboard.press(chord);
    expect(await selection(page)).toBe('A');
  };
  const search = page.getByTestId('layer-search');
  await search.fill('A');
  await press();
  await page.keyboard.type('B');
  await expect(search).toHaveValue('B');
  await search.fill('');
  const width = page.getByLabel('W', { exact: true }).first();
  await width.focus();
  await press();
  await page.keyboard.type('77');
  await expect(width).toHaveValue('77');
  await page.keyboard.press('Escape');

  await page.getByTestId('flip-horizontal').focus();
  await press('Control+Shift+a');

  await page.getByTestId('shortcuts').click();
  await expect(page.locator('dialog:modal')).toBeVisible();
  await page.locator('dialog:modal button').first().focus();
  await press();
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await press();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog:modal')).toHaveCount(0);

  await page.getByTestId('fill-colour-picker').click();
  await page.getByTestId('fill-colour-picker-dialog-hue').focus();
  await press();
  await page.keyboard.press('Escape');

  await page.getByTestId('zoom').click();
  await expect(page.getByRole('menu')).toBeVisible();
  await press();
  await page.getByTestId('zoom').focus();
  await press();
  await page.keyboard.press('Escape');
});

test('V181-A5 Ctrl+A does nothing while the mouse holds a slider', async ({ page }) => {
  await layers(page);
  const slider = controls['the opacity slider']!(page);
  await slider.scrollIntoViewIfNeeded();
  const at = (await slider.boundingBox())!;
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.mouse.down();
  await page.evaluate(() => getSelection()!.removeAllRanges());
  await page.keyboard.press('Control+a');
  expect(await selection(page)).toBe('A');
  expect(await selectedText(page)).toBe('');
  await page.mouse.up();
});
