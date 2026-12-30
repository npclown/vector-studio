import { expect, test, type Page } from '@playwright/test';
import { latinWords } from '../support/v162-words.js';
import {
  BOX,
  content,
  ok,
  open,
  rectangle,
  rest,
  select,
  settled,
  SURFACES,
  type Hook,
} from './surfaces.js';

// V-162 contract (docs/plans/viz-v162-korean-ui-dark-theme-contract.md), V162-A03 and S5: the Korean
// studio fits its bars and panels, and shows no English word of its own. Runs in
// playwright.v162-theme.config.ts. V162_SHOTS=<folder> also writes screenshots.

const KO = '&lang=ko';
const SHOTS = process.env.V162_SHOTS;

/** The visible parts of the interface that are cut: a text wider than its box, by test ID. */
const cutIn = (page: Page, scope: string) =>
  page.locator(scope).evaluateAll((roots) => {
    const cut: string[] = [];
    for (const element of new Set(roots.flatMap((root) => [root, ...root.querySelectorAll('*')]))) {
      if (!(element instanceof HTMLElement) || element.closest('style') !== null) continue;
      if (!element.checkVisibility({ visibilityProperty: true })) continue;
      const style = getComputedStyle(element);
      const name = `${element.closest('[data-testid]')?.getAttribute('data-testid') ?? ''} ${element.localName}`;
      if (element instanceof HTMLSelectElement) {
        // A list's own width says nothing of its text, so the picked option is measured alone.
        const alone = element.cloneNode(false) as HTMLSelectElement;
        const option = document.createElement('option');
        option.textContent = element.selectedOptions[0]?.textContent ?? '';
        alone.append(option);
        alone.style.cssText += ';position:absolute;width:auto;min-width:0;max-width:none;flex:none';
        element.after(alone);
        const wanted = alone.getBoundingClientRect().width;
        alone.remove();
        const width = element.getBoundingClientRect().width;
        if (wanted > width + 0.5 && style.textOverflow !== 'ellipsis') {
          cut.push(`${name} "${option.textContent}": ${wanted.toFixed(1)} > ${width.toFixed(1)}`);
        }
        continue;
      }
      const text = element.textContent.trim();
      // One pixel wide is a name for a screen reader alone.
      if (text === '' || element.clientWidth <= 1 || style.textOverflow === 'ellipsis') continue;
      if (element.scrollWidth > element.clientWidth) {
        cut.push(`${name} "${text.slice(0, 40)}": ${element.scrollWidth} > ${element.clientWidth}`);
      }
    }
    return cut;
  });

const RED = { r: 1, g: 0, b: 0, a: 1 };
/** The selections of the V-146 panel suite. */
const SELECTIONS: Readonly<Record<string, (page: Page) => Promise<readonly string[]>>> = {
  'nothing selected': () => Promise.resolve([]),
  'a rectangle': (page) => ok(page, { type: 'createRectangle', frame: BOX }),
  'a rectangle with a stroke': async (page) => {
    const ids = await ok(page, { type: 'createRectangle', frame: BOX });
    await ok(page, { type: 'setStyle', ids, style: { stroke: { width: 2 } } });
    return ids;
  },
  'a text': (page) =>
    ok(page, {
      type: 'createText',
      frame: BOX,
      runs: [{ text: 'abcdef', family: 'Arial', size: 16, color: RED }],
    }),
  'a frame with auto layout': async (page) => {
    const [id] = await ok(page, { type: 'createFrame', frame: { ...BOX, width: 300 } });
    await ok(page, { type: 'createRectangle', frame: BOX, parent: id! });
    await ok(page, { type: 'addAutoLayout', ids: [id!] });
    return [id!];
  },
};

for (const [width, height] of [
  [1280, 720],
  [1920, 1080],
] as const) {
  for (const [name, build] of Object.entries(SELECTIONS)) {
    test(`V162-A03 Korean fits at ${width} x ${height} with ${name}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page, KO);
      await select(page, await build(page));
      await settled(page);
      for (const part of ['.vs-topbar', '.vs-left', '.vs-right', '.vs-status']) {
        await expect(page.locator(part)).toBeVisible();
        expect.soft(await cutIn(page, part), part).toEqual([]);
      }
      const right = await page
        .locator('.vs-right')
        .evaluate((panel) => panel.scrollWidth - panel.clientWidth);
      expect(right).toBeLessThanOrEqual(0);
    });
  }

  test(`V162-A03 Korean menus fit at ${width} x ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, KO);
    const { rect } = await content(page);
    await page.getByTestId('zoom').click();
    expect.soft(await cutIn(page, '.vs-menu')).toEqual([]);
    await page.keyboard.press('Escape');
    await page.getByTestId(`layer-name-${rect}`).click({ button: 'right' });
    const groups = page.locator('[data-testid="layer-context-menu"] [data-testid^="context-sub-"]');
    const count = await groups.count();
    expect(count).toBeGreaterThan(2);
    for (let at = 0; at < count; at += 1) {
      const group = groups.nth(at);
      const id = await group.getAttribute('data-testid');
      if ((await group.getAttribute('aria-haspopup')) === null) continue;
      await group.hover();
      await expect(page.getByTestId(`${id!}-menu`)).toBeVisible();
      expect.soft(await cutIn(page, '.vs-menu'), id!).toEqual([]);
    }
  });
}

test('V162-A03 a long Korean file name stays inside the dialog', async ({ page }) => {
  const name = '긴이름'.repeat(30);
  await open(page, `&persist=1${KO}`);
  await rectangle(page);
  const dialog = page.getByTestId('files-dialog');
  await page.getByTestId('files').click();
  await dialog.getByRole('button', { name: '이름 바꾸기: Untitled', exact: true }).click();
  await dialog.getByRole('textbox').fill(name);
  await dialog.getByRole('textbox').press('Enter');
  await dialog.getByRole('button', { name: '닫기', exact: true }).click();
  await page.getByTestId('new-file').click();
  await expect(page.getByTestId('files')).not.toContainText(name);
  await page.getByTestId('files').click();
  await dialog.getByRole('button', { name: `삭제: ${name}`, exact: true }).click();
  await dialog.getByRole('button', { name: '삭제', exact: true }).click();
  await expect(dialog.getByRole('paragraph').filter({ hasText: name })).toBeVisible();
  expect(await dialog.evaluate((box) => box.scrollWidth - box.clientWidth)).toBeLessThanOrEqual(0);
});

test('V162-A03 the Korean top bar keeps its heights', async ({ page }) => {
  await open(page, KO);
  // V46-A02's widths and heights; at 930 and 900 px the toolbar wraps with the Sides field alone.
  for (const [width, height, sides] of [
    [1920, 44, 44],
    [1700, 44, 44],
    [1600, 44, 44],
    [1599, 64, 64],
    [1280, 64, 64],
    [1100, 64, 64],
    [1024, 64, 64],
    [930, 64, 98],
    [900, 64, 98],
    [768, 98, 98],
    [640, 98, 98],
  ] as const) {
    await page.setViewportSize({ width, height: 800 });
    for (const [tool, wanted] of [
      ['tool-select', height],
      ['tool-polygon', sides],
    ] as const) {
      await page.getByTestId(tool).click();
      const bar = await page.locator('.vs-topbar').evaluate((element) => {
        const controls = [...element.querySelectorAll('button, input')].filter(
          (control) => control.getClientRects().length > 0,
        );
        return {
          height: element.getBoundingClientRect().height,
          outside: controls
            .filter((control) => {
              const { left, right } = control.getBoundingClientRect();
              return left < 0 || right > window.innerWidth;
            })
            .map((control) => control.getAttribute('data-testid')),
        };
      });
      expect.soft(bar, `${tool} at ${width} px`).toEqual({ height: wanted, outside: [] });
    }
  }
});

/** What a person reads or hears in `scope`, without what the document or the machine names. */
const heardIn = (page: Page, scope: string) =>
  page.locator(scope).evaluateAll((roots) => {
    const { editor } = (window as unknown as { __p5Host?: Hook }).__p5Host ?? {};
    const names = new Set<string>();
    JSON.stringify(editor?.getSnapshot().document ?? null, (key, value: unknown) => {
      if (typeof value === 'string' && ['name', 'text', 'family'].includes(key)) names.add(value);
      return value;
    });
    const longest = [...names].sort((a, b) => b.length - a.length);
    const heard: string[] = [];
    for (const element of new Set(roots.flatMap((root) => [root, ...root.querySelectorAll('*')]))) {
      if (element.closest('style, [data-family], .vs-studio [lang="en"]') !== null) continue;
      // The hidden field of the canvas is the package `react`'s, which has no words of its own (L1).
      if (element.matches('.vs-canvas textarea')) continue;
      const own = [...element.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.nodeValue ?? '');
      for (const attribute of [
        ...['aria-label', 'aria-description', 'aria-valuetext', 'title', 'placeholder', 'alt'],
        'label',
      ]) {
        own.push(element.getAttribute(attribute) ?? '');
      }
      heard.push(
        ...own
          .filter((text) => text.trim() !== '')
          .map((text) => longest.reduce((rest, name) => rest.replaceAll(name, ''), text)),
      );
    }
    return heard;
  });

/**
 * Not words of the interface: codes, colours, file names, addresses, units, font weights (V162-L3), the
 * names that the studio stores or this spec types, what the browser calls itself and its setting, a
 * language's name in itself, and the renderer's message behind its code.
 */
const NOT_WORDS = new RegExp(
  [
    String.raw`\b(?:editor|capability|file|persistence)\.[\w.-]+|No WebGPU adapter is available\.`,
    String.raw`#[0-9a-f]{6}\b|\w*\.png\b|(?:chrome|edge):\/\/[\w/]+|\b(?:kB|MB|GB)\b`,
    String.raw`\b(?:Thin|(?:Extra )?[Ll]ight|Regular|Medium|Semibold|(?:Extra )?[Bb]old|Black) \d00\b`,
    String.raw`\b(?:Untitled|First|abc|def|Chrome|Edge|English)\b`,
    '“Use graphics acceleration when available”',
  ].join('|'),
  'gu',
);

const MORE: typeof SURFACES = {
  'the Preferences dialog': async (page) => {
    await page.getByTestId('studio-preferences').click();
    await expect(page.getByTestId('language-fixed')).toBeVisible();
    return '.vs-dialog[open]';
  },
  'the Star panel and the path data': async (page, look) => {
    await open(page, `&debug=1${look}`);
    await select(page, await ok(page, { type: 'createRectangle', frame: BOX }));
    return '.vs-right';
  },
};

for (const [name, prepare] of Object.entries({ ...SURFACES, ...MORE })) {
  test(`V162-S5 no English word in ${name}`, async ({ page }) => {
    const look = `${KO}&theme=dark`;
    await open(page, look);
    await rest(page);
    const scope = await prepare(page, look);
    await settled(page);
    const heard = await heardIn(page, scope);
    expect(heard.length, 'texts read').toBeGreaterThan(0);
    const english = heard.filter((text) => latinWords(text.replace(NOT_WORDS, '')).length > 0);
    if (SHOTS !== undefined) {
      await page.screenshot({ path: `${SHOTS}/${name.replaceAll(' ', '-')}.png` });
    }
    expect([...new Set(english)]).toEqual([]);
  });
}
