import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-162 contract (docs/plans/viz-v162-korean-ui-dark-theme-contract.md), V162-A05: the light studio's
// computed colours are those that main had before the theme units (light-colours.json, recorded with
// V162_RECORD=1), except for the changes of V162-T3. An element that is not in the list is left
// out; one of the list that is gone fails. Runs in playwright.v162-theme.config.ts.

type Hook = Readonly<{ editor: Editor }>;
type Colours = Readonly<Record<string, string>>;
/** `styles` are the texts that `surfaces` name by index, since most elements share a few. */
type Recorded = Readonly<{
  styles: readonly string[];
  surfaces: Readonly<Record<string, Readonly<Record<string, number>>>>;
}>;

const LIST = path.resolve(import.meta.dirname, 'light-colours.json');
const RECORD = process.env.V162_RECORD === '1';
const BOX = { x: 40, y: 40, width: 120, height: 80 };
/** A PNG of one pixel. */
const DOT =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const RED = { r: 1, g: 0, b: 0, a: 1 };

/** V162-T3's changes: the test IDs whose colours change, with the old and the new colour. */
const CHANGES: readonly Readonly<{ at: RegExp; from: string; to: string }>[] = [
  {
    // T1: `--vs-danger`, which the studio sets, in place of `ui`'s `#b00`.
    at: /^(?:align-refusal|appearance-error|property-refusal|shape-refusal|styles-error)(?:>|$)/u,
    from: 'rgb(187, 0, 0)',
    to: 'rgb(196, 48, 43)',
  },
];

/** The recorded colours of `key` after V162-T3. */
const expected = (key: string, colours: string) =>
  CHANGES.reduce(
    (text, change) => (change.at.test(key) ? text.replaceAll(change.from, change.to) : text),
    colours,
  );

/**
 * The computed colours of the elements in `scope`, by the nearest test ID and the path below it.
 * A path counts only siblings of the same tag that have no test ID. IDs of the document, which
 * differ in each run, are numbered in the document's order.
 */
const coloursIn = (page: Page, scope: string): Promise<Colours> =>
  page.locator(scope).evaluateAll((roots) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const text = JSON.stringify(editor.getSnapshot().document);
    const ids = new Map<string, string>();
    for (const [, id] of text.matchAll(
      /"([0-9a-f]{8}-[0-9a-f-]{27}|[a-z]+[-_][\w-]*\d[\w-]*)"/gu,
    )) {
      if (!ids.has(id!)) ids.set(id!, `id${ids.size + 1}`);
    }
    const nameOf = (element: Element): string | null => {
      const id = element.getAttribute('data-testid');
      if (id === null) return null;
      let name = id;
      for (const [from, to] of ids) name = name.replaceAll(from, to);
      const same = [...document.querySelectorAll(`[data-testid="${CSS.escape(id)}"]`)];
      return same.length === 1 ? name : `${name}#${same.indexOf(element) + 1}`;
    };
    const keyOf = (element: Element): string => {
      const own = nameOf(element);
      if (own !== null) return own;
      const parent = element.parentElement;
      if (parent === null) return element.localName;
      const alike = [...parent.children].filter(
        (child) => child.localName === element.localName && !child.hasAttribute('data-testid'),
      );
      return `${keyOf(parent)}>${element.localName}${alike.indexOf(element) + 1}`;
    };
    const colours: Record<string, string> = {};
    for (const root of roots) {
      for (const element of [root, ...root.querySelectorAll('*')]) {
        if (element.localName === 'style') continue;
        // The rows of the font list are the machine's.
        if (element.parentElement?.closest('[data-testid="font-list"]') != null) continue;
        const style = getComputedStyle(element);
        const read = [
          style.color,
          style.backgroundColor,
          style.borderColor,
          style.outlineColor,
          style.boxShadow,
          ...(element instanceof SVGElement ? [style.fill, style.stroke] : []),
        ];
        colours[keyOf(element)] = read.join(' | ');
      }
    }
    return colours;
  }, undefined);

async function open(page: Page, query = '') {
  await page.goto(`/?test=1&layout=studio${query}`);
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.getByTestId('property-panel')).toBeVisible();
}

async function ok(page: Page, command: Command): Promise<readonly string[]> {
  const result = await page.evaluate((text: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = editor.execute(JSON.parse(text) as Command);
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.ids;
}
const select = (page: Page, ids: readonly string[]) => ok(page, { type: 'setSelection', ids });

/** The next command of one of `types` is refused. */
const refuseNext = (page: Page, types: readonly string[]) =>
  page.evaluate((refused) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const execute = editor.execute.bind(editor);
    const set = (value: typeof execute) =>
      Object.defineProperty(editor, 'execute', { configurable: true, writable: true, value });
    set((command) => {
      if (!refused.includes(command.type)) return execute(command);
      set(execute);
      return { ok: false, code: 'editor.gesture-active' };
    });
  }, types);

/** Waits until no element has come or gone for ten frames: some controls mount late. */
const settled = (page: Page) =>
  page.evaluate(async () => {
    const count = () => document.querySelectorAll('.vs-studio *').length;
    for (let last = count(), same = 0; same < 10;) {
      await new Promise(requestAnimationFrame);
      const now = count();
      same = now === last ? same + 1 : 0;
      last = now;
    }
  });

/** Moves the mouse to a corner of the status bar, where it rests on no control. */
const rest = (page: Page) => page.mouse.move(640, 895);

const rectangle = (page: Page) => ok(page, { type: 'createRectangle', frame: BOX });

/** A document with a style, a variable of two modes, and layers of several types. */
async function content(page: Page) {
  await ok(page, { type: 'createColorStyle', name: 'Brand', paint: RED });
  await ok(page, { type: 'createVariable', name: 'Size', kind: 'number', value: 8 });
  await ok(page, { type: 'addVariableMode', name: 'Compact' });
  const [rect] = await rectangle(page);
  const [polygon] = await ok(page, {
    type: 'createShape',
    frame: { ...BOX, x: 240 },
    shape: { kind: 'polygon', sides: 5 },
  });
  const [text] = await ok(page, {
    type: 'createText',
    frame: { ...BOX, y: 200 },
    runs: [{ text: 'abcdef', family: 'Arial', size: 16, color: RED }],
  });
  const [frame] = await ok(page, { type: 'createFrame', frame: { ...BOX, x: 240, y: 200 } });
  await select(page, []);
  return { rect: rect!, polygon: polygon!, text: text!, frame: frame! };
}

const enter = async (page: Page, name: string, value: string) => {
  const field = page.getByRole('textbox', { name, exact: true });
  await field.fill(value);
  await field.press('Enter');
};
/** The refusal lines of `ui`'s panels by test ID, and what shows each. */
const REFUSALS: Readonly<Record<string, (page: Page) => Promise<void>>> = {
  'align-refusal': async (page) => {
    await refuseNext(page, ['alignNodes']);
    await page.getByTestId('align-top').click();
  },
  'appearance-error': async (page) => {
    await refuseNext(page, ['setStyle', 'setFill']);
    await enter(page, 'Fill colour', '#00ff00');
  },
  'property-refusal': async (page) => {
    await refuseNext(page, ['setNodeProps']);
    await enter(page, 'Name', 'Refused');
  },
  'shape-refusal': async (page) => {
    await refuseNext(page, ['setNodeShape']);
    await enter(page, 'Sides', '7');
  },
  'styles-error': async (page) => {
    await refuseNext(page, ['createColorStyle']);
    await page.getByTestId('add-style').click();
  },
};

const STUDIO = '.vs-studio';
const RIGHT = '.vs-right';

/** The surfaces of A06 that main has, by name: what to do, and the part of the page to read. */
const SURFACES: Readonly<Record<string, (page: Page) => Promise<string>>> = {
  'the empty studio': async (page) => {
    await expect(page.getByTestId('ruler-top')).toBeVisible();
    return STUDIO;
  },
  'nothing selected': async (page) => {
    await content(page);
    return STUDIO;
  },
  'a selected polygon': async (page) => {
    const { polygon } = await content(page);
    const ids = [polygon];
    await ok(page, { type: 'addStroke', ids });
    await ok(page, { type: 'addEffect', ids, kind: 'dropShadow' });
    const [style] = await ok(page, { type: 'createColorStyle', name: 'Red', paint: RED });
    await ok(page, { type: 'bindProperty', ids, key: 'fill', ref: { style: style! } });
    await select(page, ids);
    await expect(page.getByTestId('ruler-top-extent').first()).toBeVisible();
    return STUDIO;
  },
  'several fills': async (page) => {
    const ids = [(await content(page)).rect];
    await ok(page, { type: 'addFill', ids });
    await select(page, ids);
    return RIGHT;
  },
  'an image fill, with the swatches': async (page) => {
    const key = createHash('sha256').update(Buffer.from(DOT, 'base64')).digest('hex');
    const [image] = await ok(page, {
      type: 'insertImages',
      assets: [{ key, mimeType: 'image/png', data: DOT, width: 1, height: 1 }],
      at: { x: 80, y: 80 },
    });
    await select(page, [image!]);
    await expect(page.getByTestId('fill-swatches')).toBeVisible();
    return RIGHT;
  },
  'a selected text': async (page) => {
    await select(page, [(await content(page)).text]);
    return RIGHT;
  },
  'a selected frame': async (page) => {
    const { frame } = await content(page);
    await ok(page, { type: 'createRectangle', frame: BOX, parent: frame });
    await ok(page, { type: 'addAutoLayout', ids: [frame] });
    await select(page, [frame]);
    await page.getByTestId('layout-grid-add-grid').click();
    return RIGHT;
  },
  'several layers and a hovered row': async (page) => {
    const { rect, polygon, text } = await content(page);
    await select(page, [rect, polygon]);
    await page.getByTestId(`layer-name-${text}`).hover();
    return STUDIO;
  },
  'a pressed tool': async (page) => {
    await ok(page, { type: 'setTool', tool: 'polygon' });
    await expect(page.getByTestId('polygon-sides')).toBeVisible();
    return '.vs-topbar';
  },
  'the zoom menu': async (page) => {
    await page.getByTestId('zoom').click();
    await page.getByRole('menuitem').first().hover();
    return '.vs-menu';
  },
  'the context menu': async (page) => {
    const { rect } = await content(page);
    await page.getByTestId(`layer-name-${rect}`).click({ button: 'right' });
    await page.getByTestId('context-sub-arrange').hover();
    await expect(page.getByTestId('context-sub-arrange-menu')).toBeVisible();
    return '.vs-menu';
  },
  'the colour picker': async (page) => {
    await select(page, [(await content(page)).rect]);
    await page.getByTestId('fill-colour-picker').click();
    await expect(page.getByTestId('fill-colour-picker-dialog')).toBeVisible();
    return '.vs-colour-dialog';
  },
  'a style menu': async (page) => {
    await select(page, [(await content(page)).rect]);
    await page.getByTestId('fill-bind').click();
    await expect(page.getByTestId('fill-menu')).toBeVisible();
    return RIGHT;
  },
  'the font list': async (page) => {
    await select(page, [(await content(page)).text]);
    await page.getByTestId('font-list-button').click();
    await expect(page.getByTestId('font-list')).toBeVisible();
    return RIGHT;
  },
  'the shortcut list': async (page) => {
    await page.getByTestId('shortcuts').click();
    await expect(page.getByTestId('shortcut-list')).toBeVisible();
    return '.vs-dialog[open]';
  },
  'the command search': async (page) => {
    await page.getByTestId('commands').click();
    await expect(page.getByTestId('command-search')).toBeVisible();
    return '.vs-dialog[open]';
  },
  'the find panel': async (page) => {
    await content(page);
    await page.locator('canvas[data-text-edit-focus]').focus();
    await page.keyboard.press('ControlOrMeta+f');
    await page.getByTestId('find-text').fill('abc');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('find-current')).toBeVisible();
    return '.vs-find-box';
  },
  'the file list': async (page) => {
    await open(page, '&persist=1');
    await page.getByTestId('files').click();
    await expect(page.locator('.vs-dialog[open]')).toBeVisible();
    return '.vs-dialog[open]';
  },
  'the version history': async (page) => {
    await open(page, '&persist=1');
    await rectangle(page);
    await page.getByTestId('version-history').click();
    const dialog = page.getByRole('dialog', { name: 'Version history' });
    await dialog.getByRole('textbox', { name: 'Version name' }).fill('First');
    await dialog.getByRole('button', { name: 'Add version', exact: true }).click();
    await expect(dialog.getByRole('listitem')).toHaveCount(1);
    await dialog.getByRole('button', { name: 'Delete First', exact: true }).click();
    await expect(dialog.locator('.vs-dialog-danger')).toBeVisible();
    return '.vs-dialog[open]';
  },
  'the WebGPU guide': async (page) => {
    await page.addInitScript(() => {
      navigator.gpu.requestAdapter = () => Promise.resolve(null);
    });
    await open(page);
    await expect(page.getByTestId('webgpu-guide-copy')).toBeVisible();
    return '.vs-guide';
  },
  ...Object.fromEntries(
    Object.entries(REFUSALS).map(([id, refuse]) => [
      `the refusal line ${id}`,
      async (page: Page) => {
        const { polygon, rect } = await content(page);
        if (id === 'align-refusal') await select(page, [polygon, rect]);
        else if (id !== 'styles-error') await select(page, [polygon]);
        await refuse(page);
        await expect(page.getByTestId(id)).toBeVisible();
        return `[data-testid="${id}"]`;
      },
    ]),
  ),
};

const recorded = (): Recorded =>
  existsSync(LIST)
    ? (JSON.parse(readFileSync(LIST, 'utf8')) as Recorded)
    : { styles: [], surfaces: {} };

/** Puts the colours of one surface into the list. */
function record(name: string, colours: Colours) {
  const { styles, surfaces } = recorded();
  const known = [...styles];
  const entry: Record<string, number> = {};
  for (const [key, text] of Object.entries(colours)) {
    if (!known.includes(text)) known.push(text);
    entry[key] = known.indexOf(text);
  }
  const next: Recorded = { styles: known, surfaces: { ...surfaces, [name]: entry } };
  writeFileSync(LIST, `${JSON.stringify(next, null, 2)}\n`);
}

async function check(page: Page, name: string, scope: string) {
  await settled(page);
  const colours = await coloursIn(page, scope);
  expect(Object.keys(colours).length, 'elements read').toBeGreaterThan(0);
  if (RECORD) {
    record(name, colours);
    return;
  }
  const { styles, surfaces } = recorded();
  const wanted: Record<string, string> = {};
  const found: Record<string, string> = {};
  for (const [key, index] of Object.entries(surfaces[name] ?? {})) {
    wanted[key] = expected(key, styles[index]!);
    found[key] = colours[key] ?? 'not on the page';
  }
  expect(Object.keys(wanted).length, 'elements in the list').toBeGreaterThan(0);
  expect(found).toEqual(wanted);
}

for (const [name, prepare] of Object.entries(SURFACES)) {
  test(`V162-A05 the light colours of ${name}`, async ({ page }) => {
    await open(page);
    await rest(page);
    await check(page, name, await prepare(page));
  });
}
