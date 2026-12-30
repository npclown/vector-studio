import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-146 contract (docs/plans/viz-v146-panel-order-contract.md), section 7: the order and the heights
// of the property panel in the studio (`?test=1&layout=studio`), and the icon buttons of the page
// and layer lists in both layouts. Runs in
// playwright.v146-panel-layout.config.ts.

type Hook = Readonly<{ editor: Editor }>;
type Heights = Readonly<{ panel: number; sections: Readonly<Record<string, number>> }>;

const RED = { r: 1, g: 0, b: 0, a: 1 };
const BOX = { x: 40, y: 40, width: 120, height: 80 };
const SHOTS = process.env.V146_SHOTS;
/** The heights at the base, one file per project; every ratio of the contract starts from them. */
const BASE = path.resolve(import.meta.dirname, 'base-heights');

async function open(page: Page, query = '/?test=1&layout=studio') {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(query);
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

const select = (page: Page, ids: readonly string[]) => ok(page, { type: 'setSelection', ids });

/** Waits until no control has come or gone for ten frames: the screen pickers mount late. */
const settled = (page: Page) =>
  page.getByTestId('property-panel').evaluate(async (panel) => {
    const controls = () => panel.querySelectorAll('input, select, button, textarea').length;
    for (let last = controls(), same = 0; same < 10;) {
      await new Promise(requestAnimationFrame);
      const now = controls();
      same = now === last ? same + 1 : 0;
      last = now;
    }
  });

/** The four selections of section 2.1, by name. */
const SELECTIONS: Readonly<Record<string, (page: Page) => Promise<readonly string[]>>> = {
  rectangle: (page) => ok(page, { type: 'createRectangle', frame: BOX }),
  'rectangle with a stroke': async (page) => {
    const ids = await ok(page, { type: 'createRectangle', frame: BOX });
    await ok(page, { type: 'setStyle', ids, style: { stroke: { width: 2 } } });
    return ids;
  },
  text: (page) =>
    ok(page, {
      type: 'createText',
      frame: BOX,
      runs: [{ text: 'abcdef', family: 'Arial', size: 16, color: RED }],
    }),
  'frame with auto layout': async (page) => {
    const [id] = await ok(page, { type: 'createFrame', frame: { ...BOX, width: 300 } });
    await ok(page, { type: 'createRectangle', frame: BOX, parent: id! });
    await ok(page, { type: 'addAutoLayout', ids: [id!] });
    return [id!];
  },
};

/** The heights of the panel and of its sections, by legend. */
const heights = (page: Page): Promise<Heights> =>
  page.getByTestId('property-panel').evaluate((panel) => {
    const height = (element: Element) =>
      Math.round(element.getBoundingClientRect().height * 100) / 100;
    return {
      panel: height(panel),
      sections: Object.fromEntries(
        [...panel.querySelectorAll('fieldset')].map((section) => [
          section.querySelector('legend')!.textContent,
          height(section),
        ]),
      ),
    };
  });

/**
 * V167-P1: the height of the line "Sides", which the base has not: from its menu's top to that of the
 * line below it. 0 for a layer without it.
 */
const sidesLine = (page: Page): Promise<number> =>
  page.getByTestId('property-panel').evaluate((panel) => {
    const sides = panel.querySelector('[data-testid="stroke-sides"]');
    if (sides === null) return 0;
    const caps = panel.querySelector('[aria-label="Stroke cap"]')!;
    const line = caps.getBoundingClientRect().y - sides.getBoundingClientRect().y;
    return Math.round(line * 100) / 100;
  });

/** V146-A10: the greatest ratio of each panel to its height at the base. */
const LIMITS: Readonly<Record<string, number>> = {
  rectangle: 0.78,
  'rectangle with a stroke': 0.8,
  text: 0.84,
  'frame with auto layout': 0.85,
};

/** V149-A08: the ratios that V-146 left, the greatest over the browsers and scrollbars of its record. */
const MERGED: Readonly<Record<string, number>> = {
  rectangle: 0.743,
  'rectangle with a stroke': 0.7695,
  text: 0.7905,
  'frame with auto layout': 0.821,
};

test('V146-A10 the heights of the four panels, beside those at the base', async ({
  page,
}, testInfo) => {
  const errors = await open(page);
  const found: Record<string, Heights> = {};
  const sides: Record<string, number> = {};
  for (const [name, build] of Object.entries(SELECTIONS)) {
    await select(page, await build(page));
    await settled(page);
    found[name] = await heights(page);
    sides[name] = await sidesLine(page);
    if (SHOTS === undefined) continue;
    const file = `${testInfo.project.name}-${name.replaceAll(' ', '-')}.png`;
    // Tall enough for the whole panel; the heights above are those at 900 px.
    await page.setViewportSize({ width: 1280, height: 1700 });
    await page.getByTestId('property-panel').screenshot({ path: path.join(SHOTS, file) });
    await page.setViewportSize({ width: 1280, height: 900 });
  }
  expect(errors).toEqual([]);
  const file = path.join(BASE, `${testInfo.project.name}.json`);
  if (process.env.V146_RECORD === '1') {
    mkdirSync(BASE, { recursive: true });
    writeFileSync(file, `${JSON.stringify(found, null, 2)}\n`);
  }
  test.skip(!existsSync(file), `no base heights for ${testInfo.project.name}`);
  const base = JSON.parse(readFileSync(file, 'utf8')) as Record<string, Heights>;
  expect(Object.keys(base)).toEqual(Object.keys(found));
  for (const [name, { panel, sections }] of Object.entries(found)) {
    // V153-P6: the base had no such section, so its height is left out.
    const extra = sections['Selection colours'] ?? 0;
    expect(extra > 0, name).toBe(name === 'frame with auto layout');
    const ratio = (panel - extra) / base[name]!.panel;
    // V167-P1: with the line "Sides" a stroked rectangle is over V149-A08's ratio, by 3 to 5 px, so that
    // check alone leaves the line out.
    expect(sides[name]! > 0, name).toBe(name === 'rectangle with a stroke');
    const merged = (panel - extra - sides[name]!) / base[name]!.panel;
    const whole = (panel / base[name]!.panel).toFixed(3);
    console.log(
      `V146 ${testInfo.project.name} ${name}: ${panel} px, ratio ${ratio.toFixed(3)}` +
        (extra > 0 ? `, ${whole} with the ${extra} px of "Selection colours"` : '') +
        (sides[name]! > 0
          ? `, ${merged.toFixed(3)} without the ${sides[name]!} px of "Sides"`
          : ''),
    );
    expect(ratio, name).toBeLessThanOrEqual(LIMITS[name]!);
    expect(merged, `V149-A08 ${name}`).toBeLessThanOrEqual(MERGED[name]!);
  }
});

test('V146-A10 a rectangle shows down to its effects without scrolling', async ({ page }) => {
  await open(page);
  await select(page, await SELECTIONS.rectangle!(page));
  await settled(page);
  const { top, effects, column } = await page.evaluate(() => {
    const right = document.querySelector('.vs-right')!;
    const legends = [...right.querySelectorAll('[data-testid="property-panel"] legend')];
    const section = legends.find(({ textContent }) => textContent === 'Effects')!.parentElement!;
    return {
      top: right.scrollTop,
      effects: section.getBoundingClientRect().bottom,
      column: Math.min(right.getBoundingClientRect().bottom, window.innerHeight),
    };
  });
  expect(top).toBe(0);
  expect(effects).toBeLessThanOrEqual(column);
});

test('V146-A9 Text takes less height', async ({ page }, testInfo) => {
  await open(page);
  const file = path.join(BASE, `${testInfo.project.name}.json`);
  test.skip(!existsSync(file), `no base heights for ${testInfo.project.name}`);
  const base = JSON.parse(readFileSync(file, 'utf8')) as Record<string, Heights>;
  await select(page, await SELECTIONS.text!(page));
  await settled(page);
  const ratio = (await heights(page)).sections.Text! / base.text!.sections.Text!;
  console.log(`V146-A9 ${testInfo.project.name}: ratio ${ratio.toFixed(3)}`);
  expect(ratio).toBeLessThanOrEqual(0.82);
});

test('V146-R6 the lines of a text', async ({ page }, testInfo) => {
  const errors = await open(page);
  const [id] = await SELECTIONS.text!(page);
  await select(page, [id!]);
  await settled(page);
  /** The boxes of the controls with these names, and each menu's width for its chosen option. */
  const read = (names: readonly string[]) =>
    page.getByTestId('property-panel').evaluate(
      (panel, labels) =>
        labels.map((label) => {
          const control = panel.querySelector<HTMLElement>(`[aria-label="${label}"]`)!;
          const { x, y, width, height } = control.getBoundingClientRect();
          const caption = control.closest('label')!.querySelector('[data-caption]')!;
          let needs = 0;
          if (control instanceof HTMLSelectElement) {
            const alone = control.cloneNode(false) as HTMLSelectElement;
            alone.append(control.selectedOptions[0]!.cloneNode(true));
            Object.assign(alone.style, { position: 'absolute', width: 'auto' });
            control.after(alone);
            needs = alone.getBoundingClientRect().width;
            alone.remove();
          }
          const cut = caption.scrollWidth > caption.clientWidth;
          return { label, x, y, width, height, needs, cut };
        }),
      names,
    );
  const numbers = await read(['Letter spacing', 'Line height', 'Paragraph spacing']);
  expect(new Set(numbers.map(({ y }) => y)).size).toBe(1);
  expect(numbers.filter(({ cut }) => cut)).toEqual([]);

  const line = await page
    .getByRole('combobox', { name: 'Text sizing', exact: true })
    .evaluate((menu) => menu.closest('label')!.parentElement!.getBoundingClientRect().width);
  let wrapped = 0;
  for (const sizing of ['autoWidth', 'autoHeight', 'fixed'] as const) {
    for (const align of ['left', 'center', 'right'] as const) {
      for (const verticalAlign of ['top', 'middle', 'bottom'] as const) {
        const name = `${sizing}, ${align}, ${verticalAlign}`;
        await ok(page, { type: 'setTextProps', id: id!, sizing, align, verticalAlign });
        await expect(page.getByLabel('Text sizing')).toHaveValue(sizing);
        await expect(page.getByLabel('Text align')).toHaveValue(align);
        await expect(page.getByLabel('Vertical align')).toHaveValue(verticalAlign);
        const menus = await read(['Text sizing', 'Text align', 'Vertical align']);
        for (const { label, width, needs, cut } of menus) {
          expect(width, `${name}: ${label}`).toBeGreaterThanOrEqual(needs - 0.5);
          expect(cut, `${name}: ${label}`).toBe(false);
        }
        const [first, second, third] = menus;
        expect(second!.y, name).toBe(first!.y);
        // "Vertical" leaves the line only where the three do not fit it.
        const room = line - 8 - menus.reduce((total, { needs }) => total + needs, 0);
        if (Math.abs(room) > 1) expect(third!.y === first!.y, name).toBe(room > 0);
        if (third!.y !== first!.y) wrapped += 1;
      }
    }
  }
  // Two texts that differ, and a browser without `field-sizing`: no menu cuts what it shows.
  const [other] = await SELECTIONS.text!(page);
  const menus = ['Text sizing', 'Text align', 'Vertical align'];
  const uncut = async (name: string) => {
    for (const { label, width, needs } of await read(menus)) {
      expect(width, `${name}: ${label}`).toBeGreaterThanOrEqual(needs - 0.5);
    }
  };
  for (const sizing of ['content', 'fixed']) {
    await select(page, [id!, other!]);
    await settled(page);
    await page.getByTestId('property-panel').evaluate(
      (panel, [value, ...labels]) => {
        for (const label of labels) {
          const menu = panel.querySelector<HTMLElement>(`[aria-label="${label}"]`)!;
          menu.style.setProperty('field-sizing', value!);
        }
      },
      [sizing, ...menus],
    );
    for (const label of menus) await expect(page.getByLabel(label)).toHaveValue('');
    await uncut(`mixed, ${sizing}`);
    await select(page, [id!]);
    await expect(page.getByLabel('Text sizing')).toHaveValue('fixed');
    expect(await page.getByLabel('Text sizing').evaluate((menu) => menu.style.fieldSizing)).toBe(
      sizing,
    );
    await uncut(`one text, ${sizing}`);
  }
  console.log(`V146-R6 ${testInfo.project.name}: "Vertical" wraps for ${wrapped} of 27`);
  expect(errors).toEqual([]);
});

test('V146-F2 at most two number fields on a line of the layout sections', async ({ page }) => {
  await open(page);
  await select(page, await SELECTIONS['frame with auto layout']!(page));
  await settled(page);
  for (const legend of ['Transform', 'Corner radii', 'Auto layout']) {
    const tops = await page
      .getByRole('group', { name: legend, exact: true })
      .locator('input[data-number]')
      .evaluateAll((fields) => fields.map((field) => field.getBoundingClientRect().y));
    expect(tops.length, legend).toBeGreaterThan(3);
    for (const top of tops) {
      expect(tops.filter((other) => Math.abs(other - top) < 8).length, legend).toBeLessThan(3);
    }
  }
});

test('V146-A7 corner radii and "Layer" take less height', async ({ page }, testInfo) => {
  await open(page);
  const file = path.join(BASE, `${testInfo.project.name}.json`);
  test.skip(!existsSync(file), `no base heights for ${testInfo.project.name}`);
  const base = JSON.parse(readFileSync(file, 'utf8')) as Record<string, Heights>;
  const sum = ({ sections }: Heights, legends: readonly string[]) =>
    legends.reduce((total, legend) => total + sections[legend]!, 0);
  for (const [name, legends, limit] of [
    ['rectangle', ['Align', 'Transform', 'Corner radii', 'Layer'], 0.75],
    ['text', ['Align', 'Transform', 'Layer'], 0.8],
  ] as const) {
    await select(page, await SELECTIONS[name]!(page));
    await settled(page);
    const ratio =
      sum(await heights(page), legends) / sum(base[name]!, [...legends, 'Name and visibility']);
    console.log(`V146-A7 ${testInfo.project.name} ${name}: ratio ${ratio.toFixed(3)}`);
    expect(ratio, name).toBeLessThanOrEqual(limit);
  }
});

test('V146-A8 Fill and Stroke take less height', async ({ page }, testInfo) => {
  await open(page);
  const file = path.join(BASE, `${testInfo.project.name}.json`);
  test.skip(!existsSync(file), `no base heights for ${testInfo.project.name}`);
  const base = JSON.parse(readFileSync(file, 'utf8')) as Record<string, Heights>;
  const paint = ({ sections }: Heights) => sections.Fill! + sections.Stroke!;
  for (const [name, limit] of [
    ['rectangle', 0.74],
    ['rectangle with a stroke', 0.77],
  ] as const) {
    await select(page, await SELECTIONS[name]!(page));
    await settled(page);
    const ratio = paint(await heights(page)) / paint(base[name]!);
    console.log(`V146-A8 ${testInfo.project.name} ${name}: ratio ${ratio.toFixed(3)}`);
    expect(ratio, name).toBeLessThanOrEqual(limit);
  }
});

test('V146-R4 and R5 the lines of a fill and of a stroke', async ({ page }) => {
  const errors = await open(page);
  const ids = await SELECTIONS['rectangle with a stroke']!(page);
  await select(page, ids);
  await settled(page);
  const panel = page.getByTestId('property-panel');
  /** The vertical middle of the controls with these names or test IDs. */
  const middles = (names: readonly string[]) =>
    Promise.all(
      names.map(async (name) => {
        const control = panel.locator(`[aria-label="${name}"], [data-testid="${name}"]`);
        const box = (await control.boundingBox())!;
        return box.y + box.height / 2;
      }),
    );
  /** The controls of a line cross one height, below those of the line before. */
  const lines = async (all: readonly (readonly string[])[]) => {
    let last = 0;
    for (const line of all) {
      const found = await middles(line);
      expect(Math.max(...found) - Math.min(...found), line.join(', ')).toBeLessThan(8);
      expect(Math.min(...found), line.join(', ')).toBeGreaterThan(last + 12);
      last = Math.max(...found);
    }
  };
  // V149-D5: the palette and the screen eyedropper are in the picker.
  const colour = (name: string) =>
    ['colour picker', 'colour', 'alpha'].map((part) => `${name} ${part}`);
  const fill = [
    ['Add fill'],
    ['Fill visible', 'Fill opacity', 'Fill blend mode'],
    ['Fill type', 'Fill style', 'Remove fill'],
    colour('Fill'),
  ];
  const stroke = [
    ['Stroke', 'Add stroke'],
    ['Stroke type', 'Stroke style'],
    colour('Stroke'),
    ['Stroke width', 'stroke-width-bind', 'Stroke position'],
    ['Stroke sides'],
    ['Stroke cap', 'Stroke join'],
    ['Miter limit', 'Dash pattern', 'Dash phase'],
  ];
  await lines([...fill, ...stroke]);
  for (const id of ['up', 'down']) await expect(page.getByTestId(`fill-0-${id}`)).toHaveCount(0);

  // The variable of a bound width has its own line, and its button keeps its place and the focus.
  const [width] = await ok(page, { type: 'createVariable', name: 'W', kind: 'number', value: 3 });
  await select(page, ids);
  const button = page.getByTestId('stroke-width-bind');
  const before = await button.boundingBox();
  await button.focus();
  await ok(page, { type: 'bindProperty', ids, key: 'strokeWidth', ref: { variable: width! } });
  await expect(page.getByTestId('stroke-width-binding')).toHaveText('W = 3');
  await expect(button).toBeFocused();
  expect(await button.boundingBox()).toEqual(before);
  await lines([...stroke.slice(0, 4), ['stroke-width-binding'], ...stroke.slice(4)]);

  // The style and remove buttons of a single bound fill stay beside its chip, on the "Type" line or
  // the next, for chips of several widths; the style button keeps the focus.
  const bind = page.getByTestId('fill-bind');
  await bind.focus();
  for (const name of ['S', 'Red', 'Sunset', 'Sunset sky', 'A name longer than its chip']) {
    const [style] = await ok(page, { type: 'createColorStyle', name, paint: RED });
    await ok(page, { type: 'bindProperty', ids, key: 'fill', ref: { style: style! } });
    await expect(page.getByTestId('fill-binding')).toHaveText(name);
    const [chip, ...rest] = await middles(['fill-binding', 'fill-bind', 'fill-0-remove']);
    for (const y of rest) expect(Math.abs(y - chip!), name).toBeLessThan(8);
    await expect(bind).toBeFocused();
  }
  await ok(page, { type: 'bindProperty', ids, key: 'fill', ref: null });
  await expect(page.getByTestId('fill-binding')).toHaveCount(0);
  await lines(fill);

  // Several fills have move buttons, which leave with the second fill; the focus stays.
  await ok(page, { type: 'addFill', ids });
  for (const row of ['0', '1']) {
    for (const id of ['up', 'down', 'remove']) {
      await expect(page.getByTestId(`fill-${row}-${id}`)).toBeVisible();
    }
  }
  const remove = page.getByTestId('fill-0-remove');
  await remove.press('Enter');
  await expect(page.getByTestId('fill-row-1')).toHaveCount(0);
  await expect(page.getByTestId('fill-0-up')).toHaveCount(0);
  await expect(remove).toBeFocused();
  expect(errors).toEqual([]);
});

test('V146-R2 the radius variable button: its line, and the focus when it changes it', async ({
  page,
}) => {
  const errors = await open(page);
  const ids = await SELECTIONS.rectangle!(page);
  await ok(page, { type: 'createVariable', name: 'Round', kind: 'number', value: 8 });
  await select(page, ids);
  const button = page.getByTestId('corner-radius-bind');
  const top = async (label: string) =>
    (await page.getByRole('textbox', { name: label, exact: true }).boundingBox())!.y;
  const link = (await page.getByRole('button', { name: 'Link corner radii' }).boundingBox())!;
  const legend = (await page.locator('legend', { hasText: 'Corner radii' }).boundingBox())!;
  // On the heading's line: both buttons cross the legend's middle.
  const middle = legend.y + legend.height / 2;
  for (const box of [link, (await button.boundingBox())!]) {
    expect(box.y).toBeLessThan(middle);
    expect(box.y + box.height).toBeGreaterThan(middle);
    expect(box.y + box.height).toBeLessThanOrEqual(await top('Corner radius top left'));
  }
  expect(await top('Corner radius top left')).toBe(await top('Corner radius top right'));
  expect(await top('Corner radius bottom left')).toBe(await top('Corner radius bottom right'));

  await button.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('corner-radius-option-1')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('corner-radius-binding')).toHaveText('Round = 8');
  await expect(button).toBeFocused();
  expect((await button.boundingBox())!.y).toBeGreaterThan(await top('Corner radius bottom left'));
  await page.keyboard.press('Enter');
  await page.getByTestId('corner-radius-detach').press('Enter');
  await expect(page.getByTestId('corner-radius-binding')).toHaveCount(0);
  await expect(button).toBeFocused();
  // Without the focus on it, it takes none.
  const name = page.getByRole('textbox', { name: 'Name', exact: true });
  await name.focus();
  await ok(page, { type: 'undo' });
  await expect(page.getByTestId('corner-radius-binding')).toBeVisible();
  await expect(name).toBeFocused();
  // An edit that Tab commits ends the binding, and the focus still reaches the button.
  const last = page.getByRole('textbox', { name: 'Corner radius bottom right', exact: true });
  await last.fill('20');
  await last.press('Tab');
  await expect(page.getByTestId('corner-radius-binding')).toHaveCount(0);
  await expect
    .poll(async () => (await button.boundingBox())?.y ?? Infinity)
    .toBeLessThan(await top('Corner radius top left'));
  await expect(button).toBeFocused();
  expect(errors).toEqual([]);
});

test('V146-A5 position and size first, layout above "Layer"', async ({ page }) => {
  await open(page);
  for (const [name, build] of Object.entries(SELECTIONS)) {
    await select(page, await build(page));
    const { top, sections } = await page.getByTestId('property-panel').evaluate((panel) => ({
      top: panel.getBoundingClientRect().top,
      sections: [...panel.querySelectorAll('fieldset')].map((section) => ({
        legend: section.querySelector('legend')!.textContent,
        top: section.getBoundingClientRect().top,
        bottom: section.getBoundingClientRect().bottom,
      })),
    }));
    const find = (legend: string) => sections.find((section) => section.legend === legend);
    expect(find('Transform')!.top - top, name).toBeLessThanOrEqual(48);
    const layer = find('Layer')!;
    const above = ['Align', 'Transform', 'Corner radii', 'Auto layout', 'Resizing']
      .map(find)
      .filter((section) => section !== undefined);
    expect(above.length, name).toBe({ text: 2, 'frame with auto layout': 5 }[name] ?? 3);
    for (const section of above) {
      expect(section.bottom, `${name}: ${section.legend}`).toBeLessThanOrEqual(layer.top + 0.5);
    }
    // R1: the legend "Align" names its group and is not shown.
    const align = page.getByRole('group', { name: 'Align', exact: true });
    await expect(align).toBeVisible();
    const legend = (await align.locator('legend').boundingBox())!;
    expect(Math.max(legend.width, legend.height)).toBeLessThanOrEqual(1);
  }
});

/** Selections of R4 to R6 that have no height at the base. */
const PAINTS: typeof SELECTIONS = {
  'a text whose menus take two lines': async (page) => {
    const ids = await SELECTIONS.text!(page);
    const fixed = { sizing: 'fixed', align: 'center', verticalAlign: 'bottom' } as const;
    await ok(page, { type: 'setTextProps', id: ids[0]!, ...fixed });
    return ids;
  },
  'two fills and two strokes': async (page) => {
    const ids = await SELECTIONS['rectangle with a stroke']!(page);
    await ok(page, { type: 'addFill', ids });
    await ok(page, { type: 'addStroke', ids });
    return ids;
  },
  'a width for each side of a stroke': async (page) => {
    const ids = await SELECTIONS['rectangle with a stroke']!(page);
    await ok(page, { type: 'setStyle', ids, style: { stroke: { sides: 'own' } } });
    return ids;
  },
  // With two kinds that differ, so the button of V168-P1 takes the focus.
  'a line': async (page) =>
    ok(page, {
      ...{ type: 'createLine', start: { x: 100, y: 100 }, end: { x: 300, y: 200 } },
      endArrow: 'reversedTriangle',
    }),
  'an open path': async (page) =>
    ok(page, {
      ...{ type: 'createPath', verbs: ['move', 'line'], points: [100, 100, 300, 200] },
      endArrow: 'reversedTriangle',
    }),
  'a bound fill and stroke width': async (page) => {
    const ids = await SELECTIONS['rectangle with a stroke']!(page);
    const [style] = await ok(page, { type: 'createColorStyle', name: 'Red', paint: RED });
    await ok(page, { type: 'bindProperty', ids, key: 'fill', ref: { style: style! } });
    const [width] = await ok(page, { type: 'createVariable', name: 'W', kind: 'number', value: 3 });
    await ok(page, { type: 'bindProperty', ids, key: 'strokeWidth', ref: { variable: width! } });
    return ids;
  },
};

test('V146-A6 Tab visits the controls in the order of their positions', async ({ page }) => {
  await open(page);
  for (const [name, build] of Object.entries({ ...SELECTIONS, ...PAINTS })) {
    await select(page, await build(page));
    await settled(page);
    const count = await page.getByTestId('property-panel').evaluate((panel) => {
      const all = [
        ...panel.querySelectorAll<HTMLElement>('input, select, button, textarea'),
      ].filter((control) => !control.matches(':disabled') && control.tabIndex >= 0);
      all.forEach((control, index) => (control.dataset.tabProbe = String(index)));
      all[0]!.focus();
      return all.length;
    });
    const visited: { probe: string; label: string; x: number; y: number; height: number }[] = [];
    for (let index = 0; index < count; index += 1) {
      visited.push(
        await page.evaluate(() => {
          const control = document.activeElement as HTMLElement;
          const column = document.querySelector('.vs-right')!;
          const box = control.getBoundingClientRect();
          return {
            probe: control.dataset.tabProbe ?? 'outside the panel',
            label: control.getAttribute('aria-label') ?? control.textContent,
            x: box.x,
            y: box.y + column.scrollTop,
            height: box.height,
          };
        }),
      );
      await page.keyboard.press('Tab');
    }
    expect(new Set(visited.map(({ probe }) => probe)).size, name).toBe(count);
    expect(visited.map(({ probe }) => probe)).not.toContain('outside the panel');
    const late: string[] = [];
    visited.forEach((a, index) => {
      for (const b of visited.slice(index + 1)) {
        const overlap = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
        const line = overlap >= Math.min(a.height, b.height) / 2;
        if (line ? b.x < a.x : b.y < a.y) late.push(`${b.label} after ${a.label}`);
      }
    });
    expect(late, name).toEqual([]);
  }
});

/** Makes the editor refuse its next command of one of `types`; `refused` is then true. */
const refuseNext = (page: Page, types: readonly string[]) =>
  page.evaluate((list: readonly string[]) => {
    const hook = (window as unknown as { __p5Host: Hook }).__p5Host;
    const state = window as unknown as { refused: boolean };
    state.refused = false;
    const { editor } = hook;
    const execute = editor.execute.bind(editor);
    const set = (value: typeof execute) =>
      Object.defineProperty(editor, 'execute', { configurable: true, writable: true, value });
    set((command) => {
      if (!list.includes(command.type)) return execute(command);
      set(execute);
      state.refused = true;
      return { ok: false, code: 'editor.gesture-active' };
    });
  }, types);
const refused = (page: Page) =>
  page.evaluate(() => (window as unknown as { refused: boolean }).refused);

/** The legend of the section directly before `testId`, and whether anything follows it. */
const place = (page: Page, testId: string) =>
  page.getByTestId(testId).evaluate((message) => ({
    after: message.previousElementSibling?.querySelector(':scope > legend')?.textContent,
    last: message.nextElementSibling === null,
  }));

test('V146-A13 a refusal stands after its section and belongs to its selection', async ({
  page,
}) => {
  const errors = await open(page);
  const ids = await SELECTIONS['rectangle with a stroke']!(page);
  const other = await SELECTIONS.rectangle!(page);
  const error = page.getByTestId('appearance-error');
  for (const [label, value, section] of [
    ['Fill colour', '#00ff00', 'Fill'],
    ['Stroke width', '7', 'Stroke'],
    ['Opacity value', '40', 'Layer'],
    ['Corner radius top left', '9', 'Corner radii'],
  ] as const) {
    await select(page, ids);
    await expect(error).toHaveCount(0);
    await refuseNext(page, ['setStyle', 'setFill', 'setStroke']);
    const field = page.getByRole('textbox', { name: label, exact: true });
    await field.fill(value);
    await field.press('Enter');
    await expect(error).toHaveText('editor.gesture-active');
    expect((await place(page, 'appearance-error')).after, label).toBe(section);
    await expect(page.getByTestId('property-refusal')).toHaveCount(0);
    await select(page, other);
    await expect(error).toHaveCount(0);
    await select(page, ids);
    await expect(error).toHaveText('editor.gesture-active');
    // The next command of the appearance clears it.
    await field.fill(value);
    await field.press('Enter');
    await expect(error).toHaveCount(0);
  }

  await refuseNext(page, ['setNodeProps']);
  const name = page.getByRole('textbox', { name: 'Name', exact: true });
  await name.fill('Refused');
  await name.press('Enter');
  await expect(page.getByTestId('property-refusal')).toHaveText('editor.gesture-active');
  expect(await place(page, 'property-refusal')).toEqual({ after: 'Path', last: true });
  await expect(error).toHaveCount(0);

  // "Choose image…" answers after the selection has changed.
  const png =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const image = { name: 'dot.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') };
  const choose = async () => {
    const chooser = page.waitForEvent('filechooser');
    await page.getByTestId('fill-image-choose').click();
    return chooser;
  };
  await select(page, ids);
  const typed = page.waitForEvent('filechooser');
  await page.getByRole('combobox', { name: 'Fill type', exact: true }).selectOption('image');
  await (await typed).setFiles(image);
  await expect(page.getByTestId('fill-image-choose')).toBeVisible();
  const late = await choose();
  await select(page, other);
  await refuseNext(page, ['setImageFill']);
  await late.setFiles(image);
  await expect.poll(() => refused(page)).toBe(true);
  await expect(error).toHaveCount(0);
  await select(page, ids);
  await expect(error).toHaveText('editor.gesture-active');
  expect((await place(page, 'appearance-error')).after).toBe('Fill');
  expect(errors).toEqual([]);
});

for (const [layout, query] of [
  ['studio', '/?test=1&layout=studio'],
  ['M8 layout', '/?test=1'],
] as const) {
  test(`V146-A12 the icon buttons of the lists, ${layout}`, async ({ page }, testInfo) => {
    const errors = await open(page, query);
    const pages = () =>
      page.evaluate(() => {
        const hook = (window as unknown as { __p5Host: Hook }).__p5Host;
        return hook.editor.getSnapshot().document.pages.map(({ name }) => name);
      });
    /** The layers of the page, front first. */
    const order = () =>
      page
        .locator('[data-testid="layers"] li')
        .evaluateAll((rows) =>
          rows.map((row) => row.getAttribute('data-testid')!.slice('layer-'.length)),
        );
    const [low] = await ok(page, { type: 'createRectangle', frame: BOX });
    const [middle] = await ok(page, { type: 'createRectangle', frame: BOX });
    const [high] = await ok(page, { type: 'createRectangle', frame: BOX });
    await select(page, [low!]);

    // Each shows its icon and nothing else, inside its own box and no other's.
    const boxes: { x: number; y: number; width: number; height: number }[] = [];
    for (const [testId, name, tooltip] of [
      ['add-page', 'add page', 'Add page'],
      ['duplicate-page', 'duplicate page', 'Duplicate page'],
      ['remove-page', 'remove page', 'Remove page'],
      ['reorder-forward', 'forward', 'Bring forward'],
      ['reorder-backward', 'backward', 'Send backward'],
      ['reorder-front', 'front', 'Bring to front'],
      ['reorder-back', 'back', 'Send to back'],
      [`layer-visible-${low!}`, 'hide', 'Hide'],
    ] as const) {
      const button = page.getByTestId(testId);
      await expect(button).toHaveAccessibleName(name);
      await expect(button).toHaveAttribute('title', tooltip);
      await expect(button).toHaveText('');
      const icon = (await button.locator('svg').boundingBox())!;
      const box = (await button.boundingBox())!;
      // The studio draws a row's eye and lock 14 px wide, as before V-146.
      expect(icon.width, testId).toBe(layout === 'studio' && name === 'hide' ? 14 : 16);
      expect(icon.x, testId).toBeGreaterThanOrEqual(box.x);
      expect(icon.y, testId).toBeGreaterThanOrEqual(box.y);
      expect(icon.x + icon.width, testId).toBeLessThanOrEqual(box.x + box.width);
      expect(icon.y + icon.height, testId).toBeLessThanOrEqual(box.y + box.height);
      for (const other of boxes) {
        const apart =
          box.x >= other.x + other.width ||
          other.x >= box.x + box.width ||
          box.y >= other.y + other.height ||
          other.y >= box.y + box.height;
        expect(apart, testId).toBe(true);
      }
      boxes.push(box);
    }
    // Three on one line, four on one line.
    expect(new Set(boxes.slice(0, 3).map(({ y }) => y)).size).toBe(1);
    expect(new Set(boxes.slice(3, 7).map(({ y }) => y)).size).toBe(1);

    expect(await order()).toEqual([high, middle, low]);
    // To the front from the bottom and to the back from the top: two places, not one.
    await page.getByTestId('reorder-front').click();
    await expect.poll(order).toEqual([low, high, middle]);
    await page.getByTestId('reorder-backward').click();
    await expect.poll(order).toEqual([high, low, middle]);
    await page.getByTestId('reorder-forward').click();
    await expect.poll(order).toEqual([low, high, middle]);
    await page.getByTestId('reorder-back').click();
    await expect.poll(order).toEqual([high, middle, low]);
    // V146-L3: the M8 layout keeps the row height the words gave (the studio's follows its font).
    if (layout === 'M8 layout') {
      expect((await page.getByTestId(`layer-${high!}`).boundingBox())!.height).toBe(37);
    }

    const eye = page.getByTestId(`layer-visible-${low!}`);
    const drawing = () => eye.locator('svg').innerHTML();
    const shown = await drawing();
    await eye.click();
    await expect(eye).toHaveAccessibleName('show');
    await expect(eye).toHaveAttribute('title', 'Show');
    expect(await drawing()).not.toBe(shown);
    if (SHOTS !== undefined) {
      const file = `${testInfo.project.name}-lists-${layout.replaceAll(' ', '-')}.png`;
      await page.screenshot({ path: path.join(SHOTS, file) });
    }
    await eye.click();
    await expect(eye).toHaveAccessibleName('hide');
    expect(await drawing()).toBe(shown);

    // A row has three Tab stops: its name, the lock and the eye.
    await page.getByTestId(`layer-name-${high!}`).focus();
    const stops: (string | null)[] = [];
    for (let index = 0; index < 4; index += 1) {
      stops.push(await page.evaluate(() => document.activeElement!.getAttribute('data-testid')));
      await page.keyboard.press('Tab');
    }
    expect(stops).toEqual([
      `layer-name-${high!}`,
      `layer-lock-${high!}`,
      `layer-visible-${high!}`,
      `layer-name-${middle!}`,
    ]);

    await expect(page.getByTestId('remove-page')).toBeDisabled();
    await page.getByTestId('add-page').click();
    await expect.poll(pages).toEqual(['Page 1', 'Page 2']);
    await page.getByTestId('duplicate-page').click();
    await expect.poll(pages).toEqual(['Page 1', 'Page 2', 'Page 2 copy']);
    await page.getByTestId('remove-page').click();
    await expect.poll(pages).toEqual(['Page 1', 'Page 2']);
    expect(errors).toEqual([]);
  });
}
