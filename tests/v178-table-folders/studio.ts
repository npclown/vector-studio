import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, type Page } from '@playwright/test';

// V-178 contract (docs/plans/viz-v178-style-variable-folders-contract.md), U2: the studio for this
// suite, and the rows of its Styles panel.

export type Hook = Readonly<{ editor: Editor }>;

export const RED = { r: 1, g: 0, b: 0, a: 1 };
export const BLUE = { r: 0, g: 0, b: 1, a: 1 };
export const GREY = { r: 0.5, g: 0.5, b: 0.5, a: 1 };
export const TYPE = { family: 'Inter', size: 16, letterSpacing: 0, lineHeight: 1.2 };

export async function ready(page: Page): Promise<void> {
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.getByTestId('styles-panel')).toBeVisible();
}

export async function open(page: Page, query = '?test=1&layout=studio'): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // Branded Chrome and Edge have the EyeDropper API, whose buttons widen the colour rows; a headless
  // Chromium may not, so a stub gives the smoke run the same rows.
  await page.addInitScript(() => {
    const scope = window as unknown as { EyeDropper?: unknown };
    scope.EyeDropper ??= class {
      open() {
        return Promise.reject(new DOMException('aborted', 'AbortError'));
      }
    };
  });
  await page.goto(`/${query}`);
  await ready(page);
  return errors;
}

export async function ok(page: Page, command: Command): Promise<readonly string[]> {
  const result = await page.evaluate((text: string) => {
    const hook = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = hook.editor.execute(JSON.parse(text) as Command);
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.ids;
}

/** Makes one entry and returns its ID. */
export const make = async (page: Page, command: Command) => (await ok(page, command))[0]!;

/** V178-A9: entries of every kind without "/" in a name, two modes, and a variable that uses one. */
export async function plainTables(page: Page): Promise<void> {
  const gradient = {
    kind: 'linear',
    spread: 'pad',
    transform: [1, 0, 0, 1, 0, 0],
    stops: [
      { offset: 0, color: RED },
      { offset: 1, color: BLUE },
    ],
  } as const;
  for (const name of ['Blue', 'Red'])
    await make(page, { type: 'createColorStyle', name, paint: RED });
  await make(page, { type: 'createColorStyle', name: 'Ramp', paint: gradient });
  for (const [name, more] of [
    ['Title', { weight: 700, italic: true }],
    ['Body', {}],
  ] as const) {
    await make(page, { type: 'createTextStyle', name, style: { ...TYPE, ...more } });
  }
  const blur = { kind: 'layerBlur', radius: 4, visible: true } as const;
  await make(page, { type: 'createEffectStyle', name: 'Soft', effects: [blur] });
  await make(page, { type: 'createEffectStyle', name: 'Hard', effects: [blur] });
  const grid = { type: 'grid', size: 10, color: RED, visible: true } as const;
  await make(page, { type: 'createGridStyle', name: 'Page', grids: [grid] });
  await make(page, { type: 'createGridStyle', name: 'Card', grids: [grid, grid] });
  const ink = await make(page, { type: 'createVariable', name: 'Ink', kind: 'color', value: RED });
  const top = await make(page, { type: 'createVariable', name: 'Top', kind: 'color', value: RED });
  await make(page, { type: 'createVariable', name: 'Size', kind: 'number', value: 12 });
  await make(page, { type: 'createVariable', name: 'Words', kind: 'string', value: 'Hello' });
  await make(page, { type: 'createVariable', name: 'Shown', kind: 'boolean', value: true });
  const mode = await make(page, { type: 'addVariableMode', name: 'Dark' });
  await make(page, { type: 'updateVariable', id: top, values: { [mode]: { alias: ink } } });
}

/**
 * Gives every text style's, effect style's and grid style's row a summary that filled one line to
 * its end before V-178, with the name field as it was, and returns those rows' lines then and now.
 */
export const filledRows = (page: Page) =>
  page.getByTestId('styles-panel').evaluate((root) =>
    [...root.querySelectorAll<HTMLElement>('[data-testid$="-summary"]')].map((summary) => {
      const row = summary.parentElement!;
      const grip = row.querySelector<HTMLElement>('[data-drag-handle]')!;
      const input = row.querySelector('input')!;
      const oneLine = () => {
        const middles = [...row.children].map((part) => {
          const box = part.getBoundingClientRect();
          return box.height === 0 ? null : box.top + box.height / 2;
        });
        const shown = middles.filter((middle) => middle !== null);
        return Math.max(...shown) - Math.min(...shown) < 4;
      };
      const styles = [input.style.cssText, grip.style.cssText] as const;
      for (const name of ['flex', 'min-width', 'box-sizing']) input.style.removeProperty(name);
      grip.style.display = 'none';
      const field = input.getBoundingClientRect().width;
      const parts = [...row.children].filter((part) => part !== grip && part !== summary);
      const taken = parts.reduce((sum, part) => sum + part.getBoundingClientRect().width, 0);
      const room = row.getBoundingClientRect().width - taken - 4 * parts.length;
      Object.assign(summary.style, { flex: 'none', width: `${room - 0.1}px`, overflow: 'hidden' });
      summary.style.whiteSpace = 'nowrap';
      const before = oneLine();
      input.style.cssText = styles[0];
      grip.style.cssText = styles[1];
      return { field, before, now: oneLine(), width: input.getBoundingClientRect().width };
    }),
  );

/** Gives the right column a scrollbar that takes `px` of its width, as Windows draws it. */
export const scrollbar = (page: Page, px: number) =>
  page.locator('.vs-right').evaluate((column: HTMLElement, wanted) => {
    const bar = column.offsetWidth - column.clientWidth;
    column.style.paddingRight = `${Math.max(0, wanted - bar)}px`;
  }, px);

/** The accessible names of the panel's controls in order; the screen pickers mount late. */
export const controls = async (page: Page): Promise<readonly string[]> => {
  const panel = page.getByTestId('styles-panel');
  await expect(panel.getByTestId('style-1-colour-screen-pick')).toHaveCount(1);
  return panel.evaluate((root) =>
    [...root.querySelectorAll('input, select, button')].map(
      (control) => control.ariaLabel ?? control.textContent,
    ),
  );
};

/**
 * Every entry's row: the lines it takes, the lines it took before V-178 in this browser's fonts (no
 * grip, and the name field without `NAME_STYLE`), and the width of its name field in px.
 */
export const rows = (page: Page) =>
  page.getByTestId('styles-panel').evaluate((root) => {
    const named = [...root.querySelectorAll('input')].filter((input) =>
      /^(Style|Text style|Effect style|Grid style|Variable) \d+ name$/u.test(input.ariaLabel ?? ''),
    );
    const linesOf = (row: HTMLElement) => {
      let lines = 0;
      let bottom = -Infinity;
      for (const part of row.children) {
        const box = part.getBoundingClientRect();
        if (box.width === 0) continue;
        if (box.top >= bottom) lines += 1;
        bottom = box.top >= bottom ? box.bottom : Math.max(bottom, box.bottom);
      }
      return lines;
    };
    return named.map((input) => {
      let row = input.parentElement!;
      while (getComputedStyle(row).flexWrap !== 'wrap') row = row.parentElement!;
      const now = { lines: linesOf(row), width: input.getBoundingClientRect().width };
      const grip = row.querySelector<HTMLElement>('[data-drag-handle]');
      const styles = [input.style.cssText, grip?.style.cssText];
      for (const name of ['flex', 'min-width', 'box-sizing']) input.style.removeProperty(name);
      if (grip !== null) grip.style.display = 'none';
      const linesBefore = linesOf(row);
      input.style.cssText = styles[0]!;
      if (grip !== null) grip.style.cssText = styles[1]!;
      return { name: input.ariaLabel!, ...now, linesBefore };
    });
  });

export type Table = 'colorStyles' | 'textStyles' | 'effectStyles' | 'gridStyles' | 'variables';

/** The names of a table in its stored order, and the undo depth. */
export const stored = (page: Page, table: Table = 'colorStyles') =>
  page.evaluate((wanted) => {
    const { document, history } = (
      window as unknown as { __p5Host: Hook }
    ).__p5Host.editor.getSnapshot();
    const entries = wanted === 'variables' ? document.variables?.items : document[wanted];
    return {
      names: (entries ?? []).map((entry) => entry.name).join(', '),
      undo: history.undoDepth,
    };
  }, table);

export const panelOf = (page: Page) => page.getByTestId('styles-panel');
export const field = (page: Page, label: string) =>
  panelOf(page).getByRole('textbox', { name: label, exact: true });
export const button = (page: Page, label: string) =>
  panelOf(page).getByRole('button', { name: label, exact: true });

/** The names in the fields of one list, folders by their own part, from top to bottom. */
export const shown = (page: Page, prefix: string) =>
  panelOf(page).evaluate((root, start) => {
    const names = [...root.querySelectorAll('input')].filter((input) => {
      const label = input.ariaLabel ?? '';
      return label.startsWith(start) && label.endsWith(' name');
    });
    return names
      .map((input) => (input.ariaLabel!.includes(' folder ') ? `[${input.value}]` : input.value))
      .join(', ');
  }, prefix);

/** The accessible name of the focused control, or `canvas`. */
export const focused = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement;
    return active?.matches('canvas') === true ? 'canvas' : (active?.ariaLabel ?? null);
  });

/** Presses the grip `label` and moves to just inside an edge of the block `to`, without a release. */
export async function dragTo(
  page: Page,
  label: string,
  to: string,
  end: 'top' | 'bottom',
): Promise<void> {
  const grip = button(page, label);
  await blockOf(page, to).scrollIntoViewIfNeeded();
  await grip.scrollIntoViewIfNeeded();
  const from = (await grip.boundingBox())!;
  const block = (await blockOf(page, to).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  const y = end === 'top' ? block.y + 2 : block.y + block.height - 2;
  await page.mouse.move(block.x + 20, y, { steps: 5 });
}

/** The element that is one sibling of its level: an entry's, or a folder's with all in it. */
export const blockOf = (page: Page, name: string) =>
  field(page, name)
    .locator('xpath=ancestor::div[@data-table-row][1]')
    .locator(name.includes(' folder ') ? 'xpath=..' : 'xpath=.');
export const dragged = (page: Page) => page.locator('[data-table-dragged]');
export const mark = (page: Page) => page.locator('[data-table-drop]');
