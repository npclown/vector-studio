import { createHash } from 'node:crypto';
import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, type Page } from '@playwright/test';

// V-162 contract (docs/plans/viz-v162-korean-ui-dark-theme-contract.md), V162-A05 and A06: the states of
// the studio whose colours light-colours.spec.ts and dark.spec.ts read.

export type Hook = Readonly<{ editor: Editor }>;
/**
 * Brings the page to a state and answers the selector of the part to read. `look` is what a state
 * that opens the page again adds to its address.
 */
export type Surface = (page: Page, look: string) => Promise<string>;

export const BOX = { x: 40, y: 40, width: 120, height: 80 };
/** A PNG of one pixel. */
const DOT =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
export const RED = { r: 1, g: 0, b: 0, a: 1 };

export async function open(page: Page, query = '') {
  await page.goto(`/?test=1&layout=studio${query}`);
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.getByTestId('property-panel')).toBeVisible();
}

export async function ok(page: Page, command: Command): Promise<readonly string[]> {
  const result = await page.evaluate((text: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = editor.execute(JSON.parse(text) as Command);
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.ids;
}
export const select = (page: Page, ids: readonly string[]) =>
  ok(page, { type: 'setSelection', ids });

/** The next command of one of `types` is refused. */
export const refuseNext = (page: Page, types: readonly string[]) =>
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
export const settled = (page: Page) =>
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
export const rest = (page: Page) => page.mouse.move(640, 895);

export const rectangle = (page: Page) => ok(page, { type: 'createRectangle', frame: BOX });

/** A document with a style, a variable of two modes, and layers of several types. */
export async function content(page: Page) {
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

/** The Korean names of the fields that a surface fills, since korean.spec.ts opens them too. */
const KOREAN: Readonly<Record<string, string>> = {
  'Fill colour': '채우기 색상',
  Name: '이름',
  Sides: '변 개수',
};

export const enter = async (page: Page, name: string, value: string) => {
  const korean = KOREAN[name];
  const field = page.getByRole(
    'textbox',
    korean === undefined
      ? { name, exact: true }
      : { name: new RegExp(`^(?:${name}|${korean})$`, 'u') },
  );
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
export const SURFACES: Readonly<Record<string, Surface>> = {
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
  'the file list': async (page, look) => {
    await open(page, `&persist=1${look}`);
    await page.getByTestId('files').click();
    // The dialog opens empty, and the list is read after that.
    await expect(page.getByTestId('files-dialog').getByRole('listitem')).toHaveCount(1);
    return '.vs-dialog[open]';
  },
  'the version history': async (page, look) => {
    await open(page, `&persist=1${look}`);
    await rectangle(page);
    await page.getByTestId('version-history').click();
    const dialog = page.getByTestId('versions-dialog');
    await dialog.getByRole('textbox').fill('First');
    await dialog.locator('button[type="submit"]').click();
    await expect(dialog.getByRole('listitem')).toHaveCount(1);
    await dialog.getByRole('listitem').getByRole('button').last().click();
    await expect(dialog.locator('.vs-dialog-danger')).toBeVisible();
    return '.vs-dialog[open]';
  },
  'the WebGPU guide': async (page, look) => {
    await page.addInitScript(() => {
      navigator.gpu.requestAdapter = () => Promise.resolve(null);
    });
    await open(page, look);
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
