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
    found[name] = await heights(page);
    if (SHOTS === undefined) continue;
    const file = `${testInfo.project.name}-${name.replaceAll(' ', '-')}.png`;
    await page.getByTestId('property-panel').screenshot({ path: path.join(SHOTS, file) });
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
