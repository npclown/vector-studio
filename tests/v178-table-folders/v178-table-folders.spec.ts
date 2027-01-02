import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Command } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import {
  BLUE,
  blockOf,
  button,
  controls,
  dragged,
  dragTo,
  filledRows,
  field,
  focused,
  GREY,
  make,
  mark,
  ok,
  open,
  panelOf,
  plainTables,
  ready,
  RED,
  rows,
  scrollbar,
  shown,
  stored,
  TYPE,
  type Hook,
} from './studio.js';

// V-178 contract (docs/plans/viz-v178-style-variable-folders-contract.md), V178-A6 to A9: folders and
// order in the studio's Styles panel, by the real mouse and keys. Runs in
// playwright.v178-table-folders.config.ts. V178_SHOTS names a folder for the screenshots.

const SHOTS = process.env.V178_SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS !== undefined) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};

/** The colour styles of V178-A6: Brand/Blue, Grey and Brand/Red, by their IDs. */
async function colours(page: Page) {
  const style = (name: string, paint: typeof RED) =>
    make(page, { type: 'createColorStyle', name, paint });
  const blue = await style('Brand/Blue', BLUE);
  const grey = await style('Grey', GREY);
  const red = await style('Brand/Red', RED);
  await expect(field(page, 'Style 3 name')).toBeVisible();
  return { blue, grey, red };
}
const colourNames = async (page: Page) =>
  [await shown(page, 'Colour style folder'), await shown(page, 'Style ')].join(' | ');
const FOLDER = 'Colour style folder Brand';
const MADE = 'Brand/Blue, Grey, Brand/Red';

test('V178-A6 a folder, and drags of rows and of the folder', async ({ page }) => {
  const errors = await open(page, '?test=1&layout=studio&persist=1');
  const { red } = await colours(page);
  const [box] = await ok(page, {
    type: 'createRectangle',
    frame: { x: 0, y: 0, width: 40, height: 40 },
  });
  await ok(page, { type: 'bindProperty', ids: [box!], key: 'fill', ref: { style: red } });
  const bound = async () => {
    await ok(page, { type: 'setSelection', ids: [box!] });
    await expect(page.getByTestId('fill-binding')).toHaveText('Brand/Red');
    const fills = await page.evaluate((id) => {
      const { document } = (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot();
      const node = document.nodes[id]!;
      return 'fills' in node ? node.fills.map(({ paint }) => paint) : [];
    }, box!);
    expect(fills).toEqual([RED]);
    await ok(page, { type: 'setSelection', ids: [] });
    await expect(panelOf(page)).toBeVisible();
  };
  await bound();

  const open_ = button(page, FOLDER);
  await expect(open_).toHaveAttribute('aria-expanded', 'true');
  await expect(open_).toHaveAttribute('data-testid', 'style-folder-1-toggle');
  expect(await colourNames(page)).toBe('[Brand] | Brand/Blue, Brand/Red, Grey');
  const from = (await field(page, 'Style 1 name').boundingBox())!;
  const outer = (await field(page, `Style 3 name`).boundingBox())!;
  expect(from.y).toBeLessThan(outer.y);
  const { undo } = await stored(page);

  // Closed: two rows are hidden, and the number of the row after them stays.
  await open_.click();
  await expect(open_).toHaveAttribute('aria-expanded', 'false');
  expect(await colourNames(page)).toBe('[Brand] | Grey');
  await expect(field(page, 'Style 3 name')).toHaveValue('Grey');
  await open_.click();
  expect(await stored(page)).toEqual({ names: MADE, undo });

  // Grey above the folder.
  await dragTo(page, 'Move style 3', `${FOLDER} name`, 'top');
  await expect(dragged(page)).toHaveCount(1);
  await expect(blockOf(page, 'Style 3 name')).toHaveCSS('opacity', '0.5');
  await expect(mark(page)).toHaveCount(1);
  await expect(blockOf(page, `${FOLDER} name`)).toHaveAttribute('data-table-drop', 'before');
  await expect(blockOf(page, `${FOLDER} name`)).toHaveCSS('box-shadow', / 0px -2px 0px 0px$/u);
  await shot(page, 'drag');
  await page.mouse.up();
  await expect(dragged(page)).toHaveCount(0);
  await expect(mark(page)).toHaveCount(0);
  expect(await stored(page)).toEqual({ names: 'Grey, Brand/Blue, Brand/Red', undo: undo + 1 });
  expect(await colourNames(page)).toBe('[Brand] | Grey, Brand/Blue, Brand/Red');
  await bound();
  await ok(page, { type: 'undo' });
  expect(await stored(page)).toEqual({ names: MADE, undo });

  // Red above Blue, inside the folder; the folder is no gap of that level.
  await dragTo(page, 'Move style 2', 'Style 1 name', 'top');
  await expect(mark(page)).toHaveCount(1);
  await page.mouse.up();
  expect(await stored(page)).toEqual({ names: 'Brand/Red, Brand/Blue, Grey', undo: undo + 1 });
  await bound();
  await ok(page, { type: 'undo' });
  expect(await stored(page)).toEqual({ names: MADE, undo });

  // A closed folder is one block, and stays closed through this and a selection.
  await open_.click();
  await dragTo(page, `Move colour style folder Brand`, 'Style 3 name', 'bottom');
  await expect(blockOf(page, `${FOLDER} name`)).toHaveCSS('opacity', '0.5');
  await shot(page, 'closed');
  await page.mouse.up();
  expect(await stored(page)).toEqual({ names: 'Grey, Brand/Blue, Brand/Red', undo: undo + 1 });
  await expect(open_).toHaveAttribute('aria-expanded', 'false');
  await dragTo(page, 'Move style 1', `${FOLDER} name`, 'bottom');
  await page.mouse.up();
  expect((await stored(page)).names).toBe('Brand/Blue, Brand/Red, Grey');
  await expect(field(page, 'Style 3 name')).toHaveValue('Grey');
  await expect(open_).toHaveAttribute('aria-expanded', 'false');
  await bound();
  await expect(open_).toHaveAttribute('aria-expanded', 'false');

  // "saved" also stands before the last edit is written, so ask what a closing tab asks.
  const written = () =>
    page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  await expect.poll(written).toBe(true);
  await page.reload();
  await ready(page);
  await expect.poll(async () => (await stored(page)).names).toBe('Brand/Blue, Brand/Red, Grey');
  await expect(open_).toHaveAttribute('aria-expanded', 'true');
  expect(await colourNames(page)).toBe('[Brand] | Brand/Blue, Brand/Red, Grey');
  expect(errors).toEqual([]);
});

/** A list of V178-A7: three entries, two of them in the folder "Kit". */
const LISTS = [
  {
    table: 'variables',
    kind: 'variable',
    make: (name: string): Command => ({ type: 'createVariable', name, kind: 'number', value: 1 }),
  },
  {
    table: 'textStyles',
    kind: 'text style',
    make: (name: string): Command => ({ type: 'createTextStyle', name, style: TYPE }),
  },
] as const;

for (const { table, kind, make: command } of LISTS) {
  const Kind = `${kind[0]!.toUpperCase()}${kind.slice(1)}`;
  const folder = `${Kind} folder Kit`;
  const build = async (page: Page) => {
    await open(page);
    const ids: string[] = [];
    for (const name of ['Kit/A', 'Top', 'Kit/B']) ids.push(await make(page, command(name)));
    await expect(field(page, `${folder} name`)).toBeVisible();
    return ids;
  };

  test(`V178-A7 drags of a ${kind}`, async ({ page }) => {
    const ids = await build(page);
    if (table === 'textStyles') {
      await button(page, 'Edit text style 1').click();
      await expect(panelOf(page).getByTestId('text-style-1-fields')).toBeVisible();
    }
    const before = await stored(page, table);
    const grip = button(page, `Move ${kind} 2`);
    await expect(grip).toHaveAttribute('title', 'Drag to reorder, or press Alt+Up or Alt+Down');
    await expect(button(page, `Move ${kind} folder Kit`)).toHaveAttribute(
      'title',
      'Drag to reorder, or press Alt+Up or Alt+Down',
    );

    await dragTo(page, `Move ${kind} 2`, `${Kind} 1 name`, 'top');
    await expect(mark(page)).toHaveCount(1);
    await page.mouse.up();
    const swapped = { names: 'Kit/B, Kit/A, Top', undo: before.undo + 1 };
    expect(await stored(page, table)).toEqual(swapped);
    if (table === 'textStyles') {
      await expect(panelOf(page).getByTestId('text-style-2-fields')).toBeVisible();
    }
    await dragTo(page, `Move ${kind} folder Kit`, `${Kind} 3 name`, 'bottom');
    await page.mouse.up();
    expect((await stored(page, table)).names).toBe('Top, Kit/B, Kit/A');
    await ok(page, { type: 'undo' });
    await ok(page, { type: 'undo' });
    expect(await stored(page, table)).toEqual(before);

    const unchanged = async () => {
      await page.mouse.up();
      await expect(dragged(page)).toHaveCount(0);
      await expect(mark(page)).toHaveCount(0);
      expect(await stored(page, table)).toEqual(before);
    };
    // Escape, then a release beside the dragged row, and one outside the level.
    await dragTo(page, `Move ${kind} 2`, `${Kind} 1 name`, 'top');
    await expect(mark(page)).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(dragged(page)).toHaveCount(0);
    await unchanged();
    await dragTo(page, `Move ${kind} 2`, `${Kind} 1 name`, 'bottom');
    await expect(dragged(page)).toHaveCount(1);
    await expect(mark(page)).toHaveCount(0);
    await unchanged();
    await dragTo(page, `Move ${kind} 2`, `${Kind} 1 name`, 'top');
    await page.mouse.move(500, 300, { steps: 3 });
    await expect(dragged(page)).toHaveCount(1);
    await expect(mark(page)).toHaveCount(0);
    await unchanged();
    // A lost pointer.
    await dragTo(page, `Move ${kind} 2`, `${Kind} 1 name`, 'top');
    await expect(mark(page)).toHaveCount(1);
    await page.evaluate(() =>
      window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1 })),
    );
    await expect(dragged(page)).toHaveCount(0);
    await unchanged();
    // The dragged entry goes away, and with it the other's only sibling.
    await dragTo(page, `Move ${kind} 2`, `${Kind} 1 name`, 'top');
    await expect(mark(page)).toHaveCount(1);
    await ok(
      page,
      table === 'variables'
        ? { type: 'removeVariable', id: ids[2]! }
        : { type: 'removeTextStyle', id: ids[2]! },
    );
    await expect(dragged(page)).toHaveCount(0);
    await page.mouse.up();
    expect(await stored(page, table)).toEqual({ names: 'Kit/A, Top', undo: before.undo + 1 });
    await expect(button(page, `Move ${kind} 1`)).toHaveCount(0);
    await expect(button(page, `Move ${kind} 2`)).toBeVisible();
  });

  test(`V178-A7 keys on a ${kind}`, async ({ page }) => {
    await build(page);
    const { undo } = await stored(page, table);
    const expectOrder = async (names: string, steps: number, focus: string) => {
      expect(await stored(page, table)).toEqual({ names, undo: undo + steps });
      expect(await focused(page)).toBe(focus);
    };
    const folderGrip = `Move ${kind} folder Kit`;
    // By keyboard alone: the grip is the second stop before the folder's name.
    await field(page, `${folder} name`).focus();
    await page.keyboard.press('Shift+Tab');
    expect(await focused(page)).toBe(folder);
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Alt+ArrowUp');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Alt+Shift+ArrowDown');
    await expectOrder('Kit/A, Top, Kit/B', 0, folderGrip);
    await page.keyboard.press('Alt+ArrowDown');
    await expectOrder('Top, Kit/A, Kit/B', 1, folderGrip);
    await page.keyboard.press('Alt+ArrowDown');
    await expectOrder('Top, Kit/A, Kit/B', 1, folderGrip);
    await page.keyboard.press('Alt+ArrowLeft');
    await expectOrder('Kit/A, Kit/B, Top', 2, folderGrip);
    await button(page, `Move ${kind} 1`).focus();
    await page.keyboard.press('Alt+ArrowRight');
    await expectOrder('Kit/B, Kit/A, Top', 3, `Move ${kind} 2`);
    await page.keyboard.press('Alt+ArrowDown');
    await expectOrder('Kit/B, Kit/A, Top', 3, `Move ${kind} 2`);
  });
}

test('V178-A8 a new name for a folder', async ({ page }) => {
  const errors = await open(page);
  await colours(page);
  const { undo } = await stored(page);
  const name = (folder: string) => field(page, `Colour style folder ${folder} name`);
  const rename = async (folder: string, text: string) => {
    await name(folder).fill(text);
    await name(folder).press('Enter');
  };

  await rename('Brand', 'Core');
  expect(await stored(page)).toEqual({ names: 'Core/Blue, Grey, Core/Red', undo: undo + 1 });
  await expect(name('Core')).toBeFocused();
  await page.keyboard.press('Control+z');
  expect(await stored(page)).toEqual({ names: MADE, undo });
  await expect(name('Brand')).toHaveValue('Brand');
  expect(await focused(page)).toBe('canvas');

  // By Tab: the focus is on the first row's grip, which is drawn anew.
  await name('Brand').fill('Core');
  await name('Brand').press('Tab');
  expect((await stored(page)).names).toBe('Core/Blue, Grey, Core/Red');
  expect(await focused(page)).toBe('Move style 1');
  await name('Core').fill('Brand');
  await name('Core').press('Shift+Tab');
  expect((await stored(page)).names).toBe(MADE);
  expect(await focused(page)).toBe(FOLDER);

  // The same parts send nothing.
  const same = await stored(page);
  await rename('Brand', ' Brand / ');
  await expect(name('Brand')).toHaveValue('Brand');
  expect(await stored(page)).toEqual(same);

  // Nested, closed on the way, and dissolved.
  await button(page, FOLDER).click();
  await rename('Brand', 'Core/Main');
  expect((await stored(page)).names).toBe('Core/Main/Blue, Grey, Core/Main/Red');
  await expect(name('Core / Main')).toBeFocused();
  await expect(button(page, 'Colour style folder Core')).toHaveAttribute('aria-expanded', 'true');
  const inner = button(page, 'Colour style folder Core / Main');
  await expect(inner).toHaveAttribute('aria-expanded', 'false');
  await expect(inner).toHaveAttribute('data-testid', 'style-folder-2-toggle');
  await rename('Core / Main', '');
  expect((await stored(page)).names).toBe('Core/Blue, Grey, Core/Red');
  await expect(inner).toHaveCount(0);
  expect(await focused(page)).toBe('canvas');
  await rename('Core', '/');
  expect((await stored(page)).names).toBe('Blue, Grey, Red');
  expect(await shown(page, 'Colour style folder')).toBe('');
  await ok(page, { type: 'undo' });
  await expect(button(page, 'Colour style folder Core')).toHaveAttribute('aria-expanded', 'true');

  // To the name of a folder that is there: one folder, at its earliest entry.
  await make(page, { type: 'createColorStyle', name: 'Late/Ink', paint: GREY });
  await rename('Late', 'Core');
  expect(await colourNames(page)).toBe('[Core] | Core/Blue, Core/Red, Core/Ink, Grey');
  await expect(name('Core')).toBeFocused();

  // A refusal keeps the text, marks the field and says why.
  const before = await stored(page);
  await rename('Core', 'x'.repeat(200));
  await expect(name('Core')).toHaveValue('x'.repeat(200));
  await expect(name('Core')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByTestId('styles-error')).not.toBeEmpty();
  await expect(name('Core')).toBeFocused();
  expect(await stored(page)).toEqual(before);
  expect(errors).toEqual([]);
});

test('V178-A8 a name that moves its row to a folder', async ({ page }) => {
  await open(page);
  await colours(page);
  const { undo } = await stored(page);
  await field(page, 'Style 3 name').fill('Brand/Grey');
  await field(page, 'Style 3 name').press('Enter');
  const moved = { names: 'Brand/Blue, Brand/Grey, Brand/Red', undo: undo + 1 };
  expect(await stored(page)).toEqual(moved);
  await expect(field(page, 'Style 2 name')).toHaveValue('Brand/Grey');
  await expect(field(page, 'Style 2 name')).toBeFocused();
  await page.keyboard.press('Control+z');
  expect(await stored(page)).toEqual({ names: MADE, undo });
  expect(await focused(page)).toBe('canvas');

  await field(page, 'Style 3 name').fill('Brand/Grey');
  await field(page, 'Style 3 name').press('Tab');
  expect(await stored(page)).toEqual(moved);
  expect(await focused(page)).toBe('Style 2 colour');
  // A row that stays in its level keeps the focus too.
  await field(page, 'Style 2 name').fill('Brand/Ash');
  await field(page, 'Style 2 name').press('Tab');
  expect(await focused(page)).toBe('Style 2 colour');
  // Out of the folder, backwards: the grip.
  await field(page, 'Style 2 name').fill('Ash');
  await field(page, 'Style 2 name').press('Shift+Tab');
  expect((await stored(page)).names).toBe('Brand/Blue, Ash, Brand/Red');
  expect(await focused(page)).toBe('Move style 3');

  // Into a closed folder.
  await button(page, FOLDER).click();
  await field(page, 'Style 3 name').fill('Brand/Ash');
  await field(page, 'Style 3 name').press('Enter');
  expect(await colourNames(page)).toBe('[Brand] | ');
  expect(await focused(page)).toBe('canvas');
});

test('V178-A8 the fields under Edit stay open', async ({ page }) => {
  await open(page);
  for (const name of ['Kit/A', 'Top']) {
    await make(page, { type: 'createTextStyle', name, style: TYPE });
  }
  const fields = (n: number) => panelOf(page).getByTestId(`text-style-${n}-fields`);
  const folder = (name: string) => field(page, `Text style folder ${name} name`);
  await button(page, 'Edit text style 1').click();
  await expect(fields(1)).toBeVisible();
  await folder('Kit').fill('Core');
  await folder('Kit').press('Enter');
  await expect(folder('Core')).toBeFocused();
  await expect(fields(1)).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(folder('Kit')).toBeVisible();
  await expect(fields(1)).toBeVisible();

  // Closed and opened again, and moved out of the folder by its own name.
  const toggle = button(page, 'Text style folder Kit');
  await toggle.click();
  await expect(panelOf(page).locator('[data-testid$="-fields"]')).toHaveCount(0);
  await toggle.click();
  await expect(fields(1)).toBeVisible();
  await field(page, 'Text style 1 name').fill('A');
  await field(page, 'Text style 1 name').press('Enter');
  await expect(folder('Kit')).toHaveCount(0);
  await expect(fields(1)).toBeVisible();
  await expect(button(page, 'Edit text style 2')).toHaveAttribute('aria-expanded', 'false');
  // A style that is gone for a while comes back with its fields closed.
  await button(page, 'Delete text style 1').click();
  await ok(page, { type: 'undo' });
  await expect(button(page, 'Edit text style 1')).toHaveAttribute('aria-expanded', 'false');
});

test('V178-P1 a folder that was gone is open', async ({ page }) => {
  await open(page);
  const { blue, red } = await colours(page);
  const [box] = await ok(page, {
    type: 'createRectangle',
    frame: { x: 0, y: 0, width: 40, height: 40 },
  });
  await ok(page, { type: 'setSelection', ids: [] });
  await button(page, FOLDER).click();
  // While the panel is not shown.
  await ok(page, { type: 'setSelection', ids: [box!] });
  await expect(panelOf(page)).toBeHidden();
  for (const id of [blue, red]) await ok(page, { type: 'removeColorStyle', id });
  await ok(page, { type: 'undo' });
  await ok(page, { type: 'undo' });
  await ok(page, { type: 'setSelection', ids: [] });
  await expect(button(page, FOLDER)).toHaveAttribute('aria-expanded', 'true');
});

test('V178-A8 Korean words', async ({ page }) => {
  await open(page, '?test=1&layout=studio&lang=ko');
  const entries: readonly (readonly [string, string, (name: string) => Command])[] = [
    ['색상 스타일', '스타일', (name) => ({ type: 'createColorStyle', name, paint: RED })],
    ['텍스트 스타일', '텍스트 스타일', (name) => ({ type: 'createTextStyle', name, style: TYPE })],
    [
      '효과 스타일',
      '효과 스타일',
      (name) => ({
        type: 'createEffectStyle',
        name,
        effects: [{ kind: 'layerBlur', radius: 4, visible: true }],
      }),
    ],
    [
      '그리드 스타일',
      '그리드 스타일',
      (name) => ({
        type: 'createGridStyle',
        name,
        grids: [{ type: 'grid', size: 10, color: RED, visible: true }],
      }),
    ],
    ['변수', '변수', (name) => ({ type: 'createVariable', name, kind: 'number', value: 1 })],
  ];
  for (const [kind, one, command] of entries) {
    for (const name of ['브랜드/하나', '둘']) await make(page, command(name));
    await expect(button(page, `${kind} 폴더 브랜드`)).toHaveAttribute('aria-expanded', 'true');
    await expect(field(page, `${kind} 폴더 브랜드 이름`)).toHaveValue('브랜드');
    await expect(button(page, `${kind} 폴더 이동: 브랜드`)).toBeVisible();
    await expect(button(page, `${one} 2 이동`)).toHaveAttribute('title', /끌어서 순서를 바꾸거나/u);
  }
  await shot(page, 'korean');
});

test('V178-A9 the menus list the shown order', async ({ page }) => {
  await open(page);
  await colours(page);
  const ink = (name: string) =>
    make(page, { type: 'createVariable', name, kind: 'color', value: RED });
  for (const name of ['Ink/A', 'Plain', 'Ink/B']) await ink(name);
  // The link menu of a variable.
  await panelOf(page)
    .getByTestId(/^variable-3-link-(?!.*-(?:binding|menu|option))/u)
    .click();
  const items = (prefix: string) =>
    page.getByTestId(new RegExp(`^${prefix}-option-\\d+$`, 'u')).allInnerTexts();
  const named = async (prefix: string) =>
    (await items(prefix)).map((text) => text.trim().split(/\s/u)[0]);
  expect(await named('variable-3-link-.*')).toEqual(['Ink/A', 'Ink/B']);
  await page.keyboard.press('Escape');

  const [box] = await ok(page, {
    type: 'createRectangle',
    frame: { x: 0, y: 0, width: 40, height: 40 },
  });
  await ok(page, { type: 'setSelection', ids: [box!] });
  await page.getByTestId('fill-bind').click();
  const order = ['Brand/Blue', 'Brand/Red', 'Grey', 'Ink/A', 'Ink/B', 'Plain'];
  expect(await named('fill')).toEqual(order);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Fill colour picker', exact: true }).click();
  const entries = page.getByRole('dialog').locator('button.vs-colour-entry');
  await expect(entries).toHaveCount(order.length);
  const offered = (await entries.allInnerTexts()).map((text) => text.trim());
  expect(offered).toEqual(order);
});

test('V178-P1 a folder without siblings stands where one with a grip does', async ({ page }) => {
  await open(page);
  const style = (name: string) => make(page, { type: 'createColorStyle', name, paint: RED });
  await style('A/B/x');
  await style('A/B/y');
  const left = async (folder: string) =>
    (await button(page, `Colour style folder ${folder}`).boundingBox())!.x;
  const before = [await left('A'), await left('A / B')];
  expect(before[1]! - before[0]!).toBeCloseTo(12, 1);
  await style('Z');
  await expect(button(page, 'Move colour style folder A')).toBeVisible();
  expect([await left('A'), await left('A / B')]).toEqual(before);
});

for (const lang of ['en', 'ko']) {
  for (const family of [null, 'Liberation Sans, Arial']) {
    test(`V178-A9 a full line stays one line with a grip (${lang}, ${family ?? 'own font'})`, async ({
      page,
    }) => {
      await open(page, `?test=1&layout=studio&lang=${lang}`);
      await plainTables(page);
      await scrollbar(page, 17);
      if (family !== null)
        await page.addStyleTag({ content: `.vs-right { font-family: ${family} !important; }` });
      const filled = await filledRows(page);
      expect(filled).toHaveLength(6);
      for (const row of filled) {
        const text = JSON.stringify(row);
        expect.soft([row.before, row.now], text).toEqual([true, true]);
        // Handle, gap and the least field: a font with a narrower field breaks the rule itself.
        expect.soft(row.field, text).toBeGreaterThanOrEqual(74);
        expect.soft(row.width, text).toBeGreaterThanOrEqual(64);
      }
    });
  }
}

const BASE = JSON.parse(readFileSync(path.join(import.meta.dirname, 'base.json'), 'utf8')) as {
  controls: readonly string[];
  rows: readonly string[];
};

test('V178-A9 without "/" the panel has its controls and lines of before', async ({ page }) => {
  await open(page);
  await plainTables(page);
  await scrollbar(page, 17);
  const names = await controls(page);
  // The grips, each just before the name of its row, are all that came.
  const grips = names.filter((name) => name.startsWith('Move '));
  expect(grips).toHaveLength(BASE.rows.length);
  for (const grip of grips) {
    const next = names[names.indexOf(grip) + 1]!;
    expect(next.toLowerCase()).toBe(`${grip.slice('Move '.length)} name`);
  }
  expect(names.filter((name) => !grips.includes(name))).toEqual(BASE.controls);
  const found = await rows(page);
  expect(found.map(({ name }) => name)).toEqual(BASE.rows);
  for (const { name, lines, linesBefore, width } of found) {
    expect.soft(lines, name).toBeLessThanOrEqual(linesBefore);
    expect.soft(width, name).toBeGreaterThanOrEqual(64);
  }
  const spill = () =>
    page.locator('.vs-right').evaluate((column) => column.scrollWidth - column.clientWidth);
  expect(await spill()).toBeLessThanOrEqual(0);
  await shot(page, 'plain');

  // The indent ends at four levels.
  await make(page, { type: 'createColorStyle', name: 'A/B/C/D/E/F/x', paint: RED });
  await expect(panelOf(page).getByTestId('style-folder-6-toggle')).toBeVisible();
  const lefts = await panelOf(page).evaluate((root) =>
    [1, 2, 3, 4, 5, 6].map((n) => {
      const toggle = root.querySelector(`[data-testid="style-folder-${n}-toggle"]`)!;
      return toggle.closest('[data-table-row]')!.getBoundingClientRect().left;
    }),
  );
  expect(lefts.map((left) => Math.round(left - lefts[0]!))).toEqual([0, 12, 24, 36, 48, 48]);
  for (const { name, width } of await rows(page)) {
    expect.soft(width, name).toBeGreaterThanOrEqual(64);
  }
  expect(await spill()).toBeLessThanOrEqual(0);
  await shot(page, 'deep');
});
