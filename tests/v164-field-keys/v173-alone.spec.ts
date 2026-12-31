import { expect, test, type Page } from '@playwright/test';
import type { Editor } from '@vector-studio/editor-core';
import { bundle } from '../support/alone-page.js';
import { enter, field, send } from '../support/field-keys-page.js';

// V173-A2 and A7: `PropertySections` alone under an editor, and a host's field with `useFieldKeys`
// inside and outside `EditorPanels`.

const SOURCE = `
import { createEditor } from '@vector-studio/editor-core';
import { createTextDom } from '@vector-studio/text-dom';
import {
  EditorPanels, EditorProvider, PanelProvider, PropertySections, useFieldKeys,
} from '@vector-studio/ui';
import { createElement as h, useState } from 'react';
import { createRoot } from 'react-dom/client';
const editor = createEditor({
  extensions: [{ id: 'own' }],
  textLayout: createTextDom({ document }),
});
window.editor = editor;
function Field({ label }) {
  const [draft, setDraft] = useState(null);
  const keys = useFieldKeys();
  return h('input', {
    'aria-label': label,
    value: draft ?? '',
    onChange: (event) => setDraft(event.target.value),
    onKeyDown: (event) =>
      keys.keyDown(event, { unaccepted: draft !== null, drop: () => setDraft(null) }),
    onBlur: () => keys.blur(),
  });
}
const Body = () => h(Field, { label: 'inside' });
const contributions = [
  { extension: 'own', panels: [{ id: 'own', title: 'Own', component: Body }] },
];
createRoot(document.getElementById('root')).render(
  h(EditorProvider, { editor },
    h(PropertySections),
    h(Field, { label: 'outside' }),
    h(PanelProvider, { contributions }, h(EditorPanels))),
);
`;

type Alone = Readonly<{ editor: Editor }>;
const UNDO = { key: 'z', code: 'KeyZ', ctrlKey: true } as const;

let script = '';
test.beforeAll(async () => {
  script = await bundle(SOURCE);
});

const depth = (page: Page) =>
  page.evaluate(() => (window as unknown as Alone).editor.getSnapshot().history.undoDepth);

/** The page with one line, whose making is the one step; it is selected on request. */
async function alone(page: Page, select: boolean) {
  await page.goto('about:blank');
  await page.setContent('<div id="root" style="width: 280px"></div>');
  await page.addScriptTag({ content: script });
  await page.evaluate((selected) => {
    const { editor } = window as unknown as Alone;
    const made = editor.execute({
      type: 'createLine',
      start: { x: 0, y: 0 },
      end: { x: 60, y: 40 },
    });
    if (made.ok) editor.execute({ type: 'setSelection', ids: selected ? made.ids : [] });
  }, select);
  expect(await depth(page)).toBe(1);
}

test('V173-A2 the sections alone with a layer', async ({ page }) => {
  await alone(page, true);
  await page.getByRole('checkbox', { name: 'Visible', exact: true }).focus();
  await page.keyboard.press('Space');
  expect(await depth(page)).toBe(2);
  await page.keyboard.press('Control+z');
  expect(await depth(page)).toBe(1);
  const menu = page.getByRole('combobox', { name: 'Start arrow' });
  await menu.focus();
  await page.keyboard.press('Control+y');
  expect(await depth(page)).toBe(2);
  await expect(menu).toBeFocused();
});

test('V173-A2 the sections alone with a text about to be typed', async ({ page }) => {
  await alone(page, false);
  await page.evaluate(() => {
    const { editor } = window as unknown as Alone;
    editor.execute({ type: 'setTool', tool: 'text' });
    for (const kind of ['pointerdown', 'pointerup'] as const) {
      const modifiers = { shift: false, alt: false, ctrl: false, meta: false };
      editor.execute({ type: 'input', event: { kind, point: { x: 200, y: 90 }, modifiers } });
    }
  });
  const bold = page.getByTestId('text-bold');
  await bold.focus();
  await page.keyboard.press('Control+z');
  expect(await depth(page)).toBe(0);
  await page.keyboard.press('Control+y');
  expect(await depth(page)).toBe(1);
});

test('V173-A7 the hook inside and outside EditorPanels', async ({ page }) => {
  await alone(page, false);
  await field(page, 'outside').focus();
  expect(await send(page, UNDO)).toBe(false);
  expect(await depth(page)).toBe(1);
  await enter(page, field(page, 'inside'), 'a');
  expect(await send(page, UNDO)).toBe(false);
  await page.keyboard.press('Escape');
  await expect(field(page, 'inside')).toHaveValue('');
  expect(await send(page, UNDO)).toBe(true);
  expect(await depth(page)).toBe(0);
});
