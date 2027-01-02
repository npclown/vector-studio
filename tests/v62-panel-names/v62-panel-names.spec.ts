import { createHash } from 'node:crypto';
import path from 'node:path';
import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-62 contract (docs/plans/viz-v62-panel-names-contract.md), V62-A4 to A7: the property panel in
// the studio (`?test=1&layout=studio`) and the M8 layout (`?test=1`). Runs in
// playwright.v62-panel-names.config.ts.

type Hook = Readonly<{ editor: Editor }>;

const STUDIO = '/?test=1&layout=studio';
const RED = { r: 1, g: 0, b: 0, a: 1 };
const BOX = { x: 40, y: 40, width: 120, height: 80 };
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const IMAGE = {
  key: createHash('sha256').update(Buffer.from(PNG, 'base64')).digest('hex'),
  mimeType: 'image/png',
  width: 1,
  height: 1,
  data: PNG,
} as const;
const SHOTS = process.env.V62_SHOTS;

async function open(page: Page, url: string) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(url);
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.getByTestId('property-panel')).toBeVisible();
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

const node = async (page: Page, id: string): Promise<unknown> => {
  const json = await page.evaluate((key) => {
    const hook = (window as unknown as { __p5Host: Hook }).__p5Host;
    return JSON.stringify(hook.editor.getSnapshot().document.nodes[key]);
  }, id);
  return JSON.parse(json);
};

const select = (page: Page, ids: readonly string[]) => ok(page, { type: 'setSelection', ids });

const gradient = (kind: 'linear' | 'radial' | 'angular' | 'diamond') => ({
  kind,
  stops: [
    { offset: 0, color: RED },
    { offset: 1, color: { ...RED, a: 0.5 } },
  ],
  transform: [1, 0, 0, 1, 0, 0] as const,
  spread: 'pad' as const,
});

const GRID = { visible: true, color: RED } as const;
const BAND = { ...GRID, count: 3, gutter: 4, offset: 0, size: 10, align: 'stretch' } as const;

/** A rectangle whose fill, opacity, corner radius and stroke width are bound, the names starting so. */
async function bound(page: Page, start: string): Promise<readonly string[]> {
  const ids = await ok(page, { type: 'createRectangle', frame: BOX });
  await ok(page, { type: 'addStroke', ids });
  const [style] = await ok(page, { type: 'createColorStyle', name: `${start} fill`, paint: RED });
  await ok(page, { type: 'bindProperty', ids, key: 'fill', ref: { style: style! } });
  for (const [key, value] of [
    ['opacity', 0.5],
    ['cornerRadius', 6],
    ['strokeWidth', 3],
  ] as const) {
    const name = `${start} ${key}`;
    const [variable] = await ok(page, { type: 'createVariable', name, kind: 'number', value });
    await ok(page, { type: 'bindProperty', ids, key, ref: { variable: variable! } });
  }
  return ids;
}

/** Makes one selection per kind of section, by name. */
const SELECTIONS: Readonly<Record<string, (page: Page) => Promise<readonly string[]>>> = {
  nothing: () => Promise.resolve([]),
  rectangle: async (page) => {
    const ids = await ok(page, { type: 'createRectangle', frame: BOX });
    const stroke = { width: 2, dash: { pattern: [4, 2], phase: 1 } };
    await ok(page, { type: 'setStyle', ids, style: { stroke } });
    await ok(page, { type: 'addFill', ids });
    for (const kind of ['dropShadow', 'innerShadow', 'layerBlur', 'backgroundBlur'] as const) {
      await ok(page, { type: 'addEffect', ids, kind });
    }
    return ids;
  },
  gradients: async (page) => {
    const ids = await ok(page, { type: 'createRectangle', frame: BOX });
    const style = { fill: gradient('linear'), stroke: { color: gradient('radial') } };
    await ok(page, { type: 'setStyle', ids, style });
    return ids;
  },
  line: (page) => ok(page, { type: 'createLine', start: { x: 10, y: 10 }, end: { x: 90, y: 50 } }),
  text: (page) =>
    ok(page, {
      type: 'createText',
      frame: BOX,
      runs: [{ text: 'abcdef', family: 'Arial', size: 16, color: RED }],
    }),
  frame: async (page) => {
    const [id] = await ok(page, { type: 'createFrame', frame: { ...BOX, width: 300 } });
    await ok(page, { type: 'createRectangle', frame: BOX, parent: id! });
    await ok(page, { type: 'addAutoLayout', ids: [id!] });
    const layoutGrids = [
      { ...GRID, type: 'grid', size: 8 },
      { ...BAND, type: 'columns' },
      { ...BAND, type: 'rows' },
    ] as const;
    await ok(page, { type: 'setNodeProps', id: id!, props: { layoutGrids } });
    return [id!];
  },
  path: (page) => ok(page, { type: 'createPath', verbs: ['move', 'line'], points: [0, 0, 40, 20] }),
  image: async (page) => {
    const ids = await ok(page, { type: 'createRectangle', frame: BOX });
    await ok(page, { type: 'setImageFill', ids, asset: IMAGE, scaleMode: 'tile' });
    return ids;
  },
  'auto-child': async (page) => {
    const [id] = await ok(page, { type: 'createFrame', frame: { ...BOX, width: 300 } });
    const ids = await ok(page, { type: 'createRectangle', frame: BOX, parent: id! });
    await ok(page, { type: 'addAutoLayout', ids: [id!] });
    return ids;
  },
  // V146-A11: strokes, bindings and text menus that the selections above do not have.
  'two strokes': async (page) => {
    const ids = await ok(page, { type: 'createRectangle', frame: BOX });
    await ok(page, { type: 'addStroke', ids });
    await ok(page, { type: 'addStroke', ids });
    return ids;
  },
  // V146-R4: the longest name of a fill's type beside the buttons of several fills.
  'two gradient fills': async (page) => {
    const ids = await ok(page, { type: 'createRectangle', frame: BOX });
    await ok(page, { type: 'addFill', ids });
    for (const [index, kind] of (['angular', 'diamond'] as const).entries()) {
      await ok(page, { type: 'setFill', ids, index, patch: { paint: gradient(kind) } });
    }
    return ids;
  },
  // V146-R4 and R5: the type of a bound gradient beside chips of several widths.
  ...Object.fromEntries(
    ['S', 'Se', 'Brand', 'Sunset', 'Primary', 'Sunset sky', 'A name longer than its chip'].flatMap(
      (name) =>
        [1, 2].map((fills) => [
          `bound gradients, ${name}, fills ${fills}`,
          async (page: Page) => {
            const ids = await ok(page, { type: 'createRectangle', frame: BOX });
            if (fills === 2) await ok(page, { type: 'addFill', ids });
            await ok(page, { type: 'addStroke', ids });
            const paint = gradient('diamond');
            const [style] = await ok(page, { type: 'createColorStyle', name, paint });
            for (const key of ['fill', 'stroke'] as const) {
              await ok(page, { type: 'bindProperty', ids, key, ref: { style: style! } });
            }
            return ids;
          },
        ]),
    ),
  ),
  'bound, short names': (page) => bound(page, 'S'),
  'bound, long names': (page) => bound(page, 'A name longer than its chip'),
  'fixed text': async (page) => {
    const ids = await SELECTIONS.text!(page);
    const fixed = { sizing: 'fixed', align: 'center', verticalAlign: 'bottom' } as const;
    await ok(page, { type: 'setTextProps', id: ids[0]!, ...fixed });
    return ids;
  },
  child: async (page) => {
    const [id] = await ok(page, { type: 'createFrame', frame: { ...BOX, width: 300 } });
    return ok(page, { type: 'createRectangle', frame: BOX, parent: id! });
  },
};

/**
 * What of the panel reaches past the column's inner edge or overlaps something else, fields,
 * buttons and all text beside them, the menus too narrow for their chosen option and, by V146-A11,
 * the chips cut below their greatest width and the narrow fields of Transform and Corner radii.
 */
function misplaced(page: Page) {
  return page.getByTestId('property-panel').evaluate((panel) => {
    let column: HTMLElement = panel as HTMLElement;
    while (!/auto|scroll/u.test(getComputedStyle(column).overflowY)) column = column.parentElement!;
    const right = column.getBoundingClientRect().left + column.clientLeft + column.clientWidth;
    const boxes: { name: string; box: DOMRect }[] = [];
    const add = (name: string, box: DOMRect) => {
      if (box.width > 0) boxes.push({ name, box });
    };
    for (const element of panel.querySelectorAll('input, select, button')) {
      add(
        element.getAttribute('aria-label') ?? element.textContent,
        element.getBoundingClientRect(),
      );
    }
    const texts = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const text = texts.currentNode;
      if (text.textContent!.trim() === '') continue;
      if (text.parentElement!.closest('button, select') !== null) continue;
      // V146-R1: the legend "Align" is not shown.
      if (getComputedStyle(text.parentElement!).clipPath !== 'none') continue;
      const range = document.createRange();
      range.selectNodeContents(text);
      // A chip cuts its text off.
      const chip = text.parentElement!.closest('[data-testid$="-binding"]');
      add(`"${text.textContent!}"`, (chip ?? range).getBoundingClientRect());
    }
    const found = boxes.filter(({ box }) => box.right > right + 0.5).map(({ name }) => name);
    boxes.forEach((a, index) => {
      for (const b of boxes.slice(index + 1)) {
        const x = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
        const y = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
        // Line boxes are taller than their letters, so a name may graze the field under it.
        if (x > 0.5 && y > 1.5) found.push(`${a.name} over ${b.name}`);
      }
    });
    for (const menu of panel.querySelectorAll('select')) {
      // The width the menu takes by itself for its chosen option alone, its arrow included.
      const chosen = menu.selectedOptions[0]?.cloneNode(true);
      if (chosen === undefined) continue;
      const alone = menu.cloneNode(false) as HTMLSelectElement;
      alone.append(chosen);
      Object.assign(alone.style, { position: 'absolute', width: 'auto', maxWidth: 'none' });
      menu.after(alone);
      const needs = alone.getBoundingClientRect().width;
      alone.remove();
      // A menu 2 px narrower still shows its whole text.
      if (needs > menu.getBoundingClientRect().width + 2) {
        found.push(`${menu.getAttribute('aria-label')!} cuts "${chosen.textContent!}"`);
      }
    }
    for (const chip of panel.querySelectorAll<HTMLElement>('[data-testid$="-binding"]')) {
      const { width } = chip.getBoundingClientRect();
      if (width < 171.5 && chip.scrollWidth > chip.clientWidth) {
        found.push(`the chip "${chip.title}" is cut at ${width} px`);
      }
    }
    for (const grid of ['transform-grid', 'corner-grid']) {
      for (const field of panel.querySelectorAll(`[data-testid="${grid}"] input`)) {
        const { width } = field.getBoundingClientRect();
        if (width < 72) found.push(`${field.getAttribute('aria-label')!} is ${width} px wide`);
      }
    }
    return { found, count: boxes.length };
  });
}

async function check(page: Page, layout: string, name: string) {
  const { found, count } = await misplaced(page);
  expect(found, name).toEqual([]);
  expect(count, name).toBeGreaterThan(10);
  if (SHOTS === undefined) return;
  const column = page.getByTestId('property-panel').locator('..');
  for (const [part, top] of [0, 700, 1400].entries()) {
    await column.evaluate((element, value) => element.scrollTo(0, value), top);
    await column.screenshot({ path: path.join(SHOTS, `${layout}-${name}-${part}.png`) });
  }
  await column.evaluate((element) => element.scrollTo(0, 0));
}

for (const [layout, url] of [
  ['studio', STUDIO],
  ['m8', '/?test=1'],
] as const) {
  test(`V62-A6 fields and names fit the column (${layout})`, async ({ page }) => {
    const errors = await open(page, url);
    for (const [name, build] of Object.entries(SELECTIONS)) {
      await select(page, await build(page));
      await check(page, layout, name);
      if (name !== 'rectangle') continue;
      // A fill row's up, down and remove buttons stay together.
      const tops = await Promise.all(
        ['up', 'down', 'remove'].map(
          async (id) => (await page.getByTestId(`fill-0-${id}`).boundingBox())!.y,
        ),
      );
      expect(new Set(tops).size).toBe(1);
    }
    // The component sections: a set, one of its variants, an instance with a focused layer.
    await open(page, `${url}&fixture=v37-variants`);
    await expect.poll(() => node(page, 'inst').catch(() => null)).not.toBeNull();
    const [set] = await ok(page, { type: 'combineAsVariants', ids: ['sA', 'sB', 'sC'] });
    await select(page, [set!]);
    await expect(page.getByLabel('Property 1 name')).toBeVisible();
    await check(page, layout, 'set');
    await select(page, ['sA']);
    await expect(page.getByLabel('Variant Property 1')).toBeVisible();
    await check(page, layout, 'variant');
    await select(page, ['inst']);
    await page.getByTestId('instance-layer-rA').click();
    await expect(page.getByLabel('Layer fill colour', { exact: true })).toBeVisible();
    await check(page, layout, 'instance');
    await ok(page, { type: 'setImageFill', ids: ['rA'], asset: IMAGE, scaleMode: 'tile' });
    await expect(page.getByLabel('Layer fill tile scale')).toBeVisible();
    await check(page, layout, 'instance-image');
    expect(errors).toEqual([]);
  });
}

test('V62-A4 demo panels show for a selected star or with ?debug=1 only', async ({ page }) => {
  const errors = await open(page, STUDIO);
  const create = page.getByRole('button', { name: 'Create star' });
  const points = page.getByLabel('Points', { exact: true });
  const data = page.getByTestId('path-debug');
  const rectangle = await ok(page, { type: 'createRectangle', frame: BOX });
  const line: Command = { type: 'createPath', verbs: ['move', 'line'], points: [0, 0, 40, 20] };
  const drawn = await ok(page, line);
  for (const ids of [[], rectangle, drawn]) {
    await select(page, ids);
    await expect(create).toHaveCount(0);
    await expect(points).toHaveCount(0);
    await expect(data).toHaveCount(0);
  }
  const star = await ok(page, { type: 'runCommand', id: 'ext.star.create', args: { frame: BOX } });
  await select(page, star);
  await expect(points).toBeVisible();
  await expect(create).toHaveCount(0);
  await points.fill('7');
  await points.press('Enter');
  expect(await node(page, star[0]!)).toMatchObject({ data: { points: 7 } });
  await select(page, [...star, ...rectangle]);
  await expect(points).toHaveCount(0);

  await open(page, `${STUDIO}&debug=1`);
  await expect(create).toBeVisible();
  await expect(data).toHaveCount(0);
  await select(page, await ok(page, line));
  await expect(data).toBeVisible();
  expect(errors).toEqual([]);
});

test('V62-A5 every built-in tool button shows an icon', async ({ page }) => {
  await open(page, STUDIO);
  const tools = page.getByRole('group', { name: 'tool', exact: true }).getByRole('button');
  // Ten tools and, since V-108, V-110, V-145 and V-174, the scale, star, hand and
  // section tools.
  await expect(tools).toHaveCount(14);
  for (const button of await tools.all()) {
    await expect(button.locator('svg')).toHaveCount(1);
    await expect(button).toHaveText('');
  }
  await expect(page.getByTestId('tool-eyedropper')).toHaveAccessibleName('Eyedropper (I)');
  if (SHOTS !== undefined) {
    await page.getByRole('toolbar', { name: 'tools' }).screenshot({
      path: path.join(SHOTS, 'toolbar.png'),
    });
  }
});

test('V62-A7 a click on a name goes to its field and keeps the text selection', async ({
  page,
}) => {
  const errors = await open(page, STUDIO);
  const ids = await SELECTIONS.text!(page);
  await select(page, ids);
  const panel = page.getByTestId('property-panel');
  const name = (text: string) => panel.locator('[data-caption]', { hasText: text });
  await name('Letter spacing').click();
  await expect(page.getByLabel('Letter spacing', { exact: true })).toBeFocused();
  await name('Sizing').click();
  await expect(page.getByLabel('Text sizing', { exact: true })).toBeFocused();
  await page.keyboard.press('Escape');

  await page.getByTestId('studio-canvas').locator('canvas').first().focus();
  await ok(page, { type: 'enterTextEdit', id: ids[0]!, anchor: 0, focus: 3 });
  const size = page.getByLabel('Font size', { exact: true });
  await panel.locator('[data-caption]', { hasText: /^Size$/u }).click();
  await expect(size).toBeFocused();
  await size.fill('40');
  await size.press('Enter');
  expect(await node(page, ids[0]!)).toMatchObject({
    runs: [
      { text: 'abc', size: 40 },
      { text: 'def', size: 16 },
    ],
  });
  expect(errors).toEqual([]);
});
