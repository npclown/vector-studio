import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-146 contract (docs/plans/viz-v146-panel-order-contract.md), section 7: the order and the heights
// of the property panel in the studio (`?test=1&layout=studio`). Runs in
// playwright.v146-panel-layout.config.ts.

type Hook = Readonly<{ editor: Editor }>;
type Heights = Readonly<{ panel: number; sections: Readonly<Record<string, number>> }>;

const RED = { r: 1, g: 0, b: 0, a: 1 };
const BOX = { x: 40, y: 40, width: 120, height: 80 };
const SHOTS = process.env.V146_SHOTS;
/** The heights at the base, one file per project; every ratio of the contract starts from them. */
const BASE = path.resolve(import.meta.dirname, 'base-heights');

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?test=1&layout=studio');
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

test('the heights of the four panels, beside those at the base', async ({ page }, testInfo) => {
  const errors = await open(page);
  const found: Record<string, Heights> = {};
  for (const [name, build] of Object.entries(SELECTIONS)) {
    await select(page, await build(page));
    await settled(page);
    found[name] = await heights(page);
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
  for (const [name, { panel }] of Object.entries(found)) {
    const ratio = (panel / base[name]!.panel).toFixed(3);
    console.log(`V146 ${testInfo.project.name} ${name}: ${panel} px, ratio ${ratio}`);
  }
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

test('V146-A6 Tab visits the controls in the order of their positions', async ({ page }) => {
  await open(page);
  for (const [name, build] of Object.entries(SELECTIONS)) {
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
