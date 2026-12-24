import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-92 contract (docs/plans/viz-v92-number-fields-contract.md), V92-A4 to A6: calculations and arrow
// keys in the studio's number fields. Runs in playwright.v92-number-fields.config.ts.

type Hook = Readonly<{ editor: Editor }>;

async function ok(page: Page, command: Command): Promise<readonly string[]> {
  const result = await page.evaluate((text: string) => {
    const hook = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = hook.editor.execute(JSON.parse(text) as Command);
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.ids;
}

async function open(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?test=1&layout=studio');
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  return errors;
}

const depth = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot().history.undoDepth,
  );

const field = (page: Page, label: string) =>
  page.getByRole('textbox', { name: label, exact: true });

const rectangle = (page: Page, x = 40) =>
  ok(page, { type: 'createRectangle', frame: { x, y: 40, width: 200, height: 80 } });

/** Runs `edit` and expects the field to show `value` after `steps` undo steps. */
async function edits(
  page: Page,
  label: string,
  edit: () => Promise<void>,
  value: string,
  steps: number,
  invalid = false,
) {
  const before = await depth(page);
  await edit();
  await expect(field(page, label)).toHaveValue(value);
  await expect(field(page, label)).toHaveAttribute('aria-invalid', String(invalid));
  expect(await depth(page), `${label} ${value}`).toBe(before + steps);
}

test('V92-A4 calculations', async ({ page }) => {
  const errors = await open(page);
  await ok(page, { type: 'setSelection', ids: await rectangle(page) });
  const type = (label: string, text: string) => async () => {
    await field(page, label).fill(text);
    await page.keyboard.press('Enter');
  };
  await edits(page, 'W', type('W', '100+20'), '120', 1);
  await edits(page, 'W', type('W', '50%'), '60', 1);
  await edits(page, 'W', type('W', '50*2'), '100', 1);
  // The value it already has: nothing is sent, and the field shows the value, not the text.
  await edits(page, 'W', type('W', '50*2'), '100', 0);
  await edits(page, 'W', type('W', '100+'), '100+', 0, true);
  await edits(page, 'W', type('W', '10-20'), '10-20', 0, true);
  await edits(page, 'Fill opacity', type('Fill opacity', '80*50%'), '40', 1);
  // On blur too.
  await edits(
    page,
    'X',
    async () => {
      await field(page, 'X').fill('30/2');
      await field(page, 'Y').focus();
    },
    '15',
    1,
  );
  expect(errors).toEqual([]);
});

test('V92-A4 the arrow keys', async ({ page }) => {
  const errors = await open(page);
  await ok(page, { type: 'setSelection', ids: await rectangle(page) });
  const press = (label: string, key: string) => async () => {
    await field(page, label).focus();
    await page.keyboard.press(key);
  };
  await edits(page, 'W', press('W', 'ArrowUp'), '201', 1);
  await edits(page, 'W', press('W', 'Shift+ArrowDown'), '191', 1);
  await edits(page, 'W', press('W', 'Control+ArrowUp'), '191', 0);
  await edits(page, 'W', press('W', 'Alt+ArrowUp'), '191', 0);
  // A held key repeats, one undo step for each.
  await edits(
    page,
    'W',
    async () => {
      await field(page, 'W').focus();
      for (let i = 0; i < 3; i += 1) await page.keyboard.down('ArrowUp');
      await page.keyboard.up('ArrowUp');
    },
    '194',
    3,
  );
  // A typed text is part of the press's step, and the blur sends nothing more.
  await edits(
    page,
    'W',
    async () => {
      await field(page, 'W').fill('100+20');
      await page.keyboard.press('ArrowUp');
      await expect(field(page, 'W')).toHaveValue('121');
      await field(page, 'H').focus();
    },
    '121',
    1,
  );
  await edits(
    page,
    'W',
    async () => {
      await field(page, 'W').fill('abc');
      await page.keyboard.press('ArrowUp');
    },
    'abc',
    0,
    true,
  );
  await field(page, 'W').fill('1');
  await page.keyboard.press('Enter');
  await edits(page, 'W', press('W', 'ArrowDown'), '1', 0);
  // At a limit, and from a text beyond it.
  await edits(page, 'Fill opacity', press('Fill opacity', 'ArrowUp'), '100', 0);
  await edits(page, 'Fill opacity', press('Fill opacity', 'Shift+ArrowDown'), '90', 1);
  await edits(
    page,
    'Fill opacity',
    async () => {
      await field(page, 'Fill opacity').fill('150');
      await page.keyboard.press('ArrowDown');
    },
    '100',
    1,
  );
  await edits(page, 'Fill alpha', press('Fill alpha', 'ArrowDown'), '0.99', 1);
  // The rotation is shown as the document holds it.
  await field(page, 'Rotation').fill('180');
  await page.keyboard.press('Enter');
  await edits(page, 'Rotation', press('Rotation', 'ArrowUp'), '-179', 1);
  expect(errors).toEqual([]);
});

test('V92-A5 several layers and cleared fields', async ({ page }) => {
  const errors = await open(page);
  const [one] = await rectangle(page);
  const [two] = await rectangle(page, 300);
  await ok(page, {
    type: 'setNodeProps',
    id: one!,
    props: { cornerRadii: [4, 4, 4, 4] },
  });
  await ok(page, { type: 'setSelection', ids: [one!, two!] });
  const radius = field(page, 'Corner radius top left');
  await expect(radius).toHaveAttribute('data-mixed', 'true');
  await edits(
    page,
    'Corner radius top left',
    async () => {
      await radius.focus();
      await page.keyboard.press('ArrowUp');
    },
    '',
    0,
  );
  await edits(
    page,
    'Corner radius top left',
    async () => {
      await radius.fill('50%');
      await page.keyboard.press('Enter');
    },
    '50%',
    0,
    true,
  );
  await edits(
    page,
    'Corner radius top left',
    async () => {
      await radius.fill('10+5');
      await page.keyboard.press('Enter');
    },
    '15',
    1,
  );

  // An emptied size limit goes away, an emptied line gap follows the gap again.
  const [frame] = await ok(page, {
    type: 'createFrame',
    frame: { x: 40, y: 200, width: 300, height: 200 },
  });
  const [child] = await ok(page, {
    type: 'createRectangle',
    frame: { x: 0, y: 0, width: 50, height: 50 },
    parent: frame!,
  });
  await ok(page, { type: 'addAutoLayout', ids: [frame!] });
  await ok(page, {
    type: 'setLayout',
    ids: [frame!],
    autoLayout: { direction: 'horizontal', wrap: true, gap: 7 },
  });
  const set = (label: string, text: string) => async () => {
    await field(page, label).fill(text);
    await page.keyboard.press('Enter');
  };
  await ok(page, { type: 'setSelection', ids: [frame!] });
  await edits(page, 'Line gap', set('Line gap', '2*10'), '20', 1);
  await edits(page, 'Line gap', set('Line gap', ''), '7', 1);
  await ok(page, { type: 'setSelection', ids: [child!] });
  await edits(page, 'Min width', set('Min width', '50+10'), '60', 1);
  await edits(page, 'Min width', set('Min width', ''), '', 1);
  expect(errors).toEqual([]);
});

test('V92-A3 the fields of a text style', async ({ page }) => {
  const errors = await open(page);
  await ok(page, {
    type: 'createTextStyle',
    name: 'Body',
    style: { family: 'Inter', size: 16, weight: 400, letterSpacing: 0, lineHeight: 1.2 },
  });
  await page.getByTestId('text-style-1-edit').click();
  const rules = await page
    .locator('input[data-number][aria-label^="Text style 1"]')
    .evaluateAll((inputs) =>
      inputs.map((input) => [input.getAttribute('aria-label'), input.getAttribute('data-number')]),
    );
  expect(rules).toEqual([
    ['Text style 1 size', 'value 1 >0 4096'],
    ['Text style 1 letter spacing', 'factor 0.01 -1 10'],
    ['Text style 1 line height', 'factor 0.1 0.1 10'],
  ]);
  expect(errors).toEqual([]);
});

test('V92-A6 arrow keys in the font size keep the text selection', async ({ page }) => {
  const errors = await open(page);
  const [id] = await ok(page, {
    type: 'createText',
    frame: { x: 100, y: 100, width: 200, height: 40 },
    runs: [{ text: 'abcd', family: 'Inter', size: 20, color: { r: 0, g: 0, b: 0, a: 1 } }],
  });
  await ok(page, { type: 'setSelection', ids: [id!] });
  await ok(page, { type: 'enterTextEdit', id: id! });
  await ok(page, { type: 'setTextSelection', anchor: 1, focus: 3 });
  await field(page, 'Font size').focus();
  await page.keyboard.press('Shift+ArrowUp');
  await expect(field(page, 'Font size')).toHaveValue('30');
  const state = await page.evaluate((node: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const found = editor.query({ type: 'node', id: node }) as unknown as {
      frame: { x: number; y: number };
      runs: { text: string; size: number }[];
    };
    return {
      position: { x: found.frame.x, y: found.frame.y },
      runs: found.runs.map((run) => [run.text, run.size]),
    };
  }, id!);
  expect(state.runs).toEqual([
    ['a', 20],
    ['bc', 30],
    ['d', 20],
  ]);
  expect(state.position).toEqual({ x: 100, y: 100 });
  await page.keyboard.press('ArrowDown');
  await expect(field(page, 'Font size')).toHaveValue('29');
  const selection = await page.evaluate(() => {
    const { textEdit } = (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot();
    return textEdit === null ? null : [textEdit.anchor, textEdit.focus];
  });
  expect(selection).toEqual([1, 3]);
  expect(errors).toEqual([]);
});
