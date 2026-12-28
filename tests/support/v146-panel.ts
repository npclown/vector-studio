import type { Editor } from '@vector-studio/editor-core';
import type { ComponentType } from 'react';
import { EditorProvider, setInstanceFocus } from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { ok, PANEL_CASES, rect, shown } from './v62-panel-cases.js';

// V-146 contract (docs/plans/viz-v146-panel-order-contract.md), V146-A1 and A2: the sections of a
// rendered panel with their controls, and the selections both criteria name.

const RED = { r: 1, g: 0, b: 0, a: 1 };
const BOX = { x: 0, y: 0, width: 60, height: 40 };

/**
 * One section: its legend ('' for controls outside every section) and its controls in markup
 * order, each as `role "accessible name" #test-id`, then its state and value.
 */
export type PanelSection = Readonly<{ legend: string; controls: readonly string[] }>;

const unescape = (text: string) =>
  text
    .replaceAll('&quot;', '"')
    .replaceAll('&#x27;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');

const ROLES: Readonly<Record<string, string>> = {
  text: 'textbox',
  checkbox: 'checkbox',
  range: 'slider',
};

/** The sections of `html` in markup order. */
export function sectionsOf(html: string): readonly PanelSection[] {
  const sections: { legend: string; controls: string[] }[] = [];
  const open: { legend: string; controls: string[] }[] = [];
  let legend: string | null = null;
  let button: { line: (text: string) => string; label: string | undefined; text: string } | null =
    null;
  let select: { line: string; value: string } | null = null;
  let area: { line: string; value: string } | null = null;
  const add = (line: string) => {
    let section = open.at(-1);
    if (section === undefined) {
      section = sections.at(-1);
      if (section?.legend !== '') sections.push((section = { legend: '', controls: [] }));
    }
    section.controls.push(line);
  };
  for (const [token] of html.replaceAll('<!-- -->', '').matchAll(/<[^>]+>|[^<]+/gu)) {
    const attribute = (name: string) => {
      const value = new RegExp(` ${name}="([^"]*)"`, 'u').exec(token)?.[1];
      return value === undefined ? undefined : unescape(value);
    };
    const describe = (role: string, name: string) =>
      [
        `${role} ${JSON.stringify(name)}`,
        ...(attribute('data-testid') === undefined ? [] : [`#${attribute('data-testid')!}`]),
        ...(attribute('disabled') === undefined ? [] : ['disabled']),
        ...(attribute('data-mixed') === undefined ? [] : ['mixed']),
        ...(attribute('aria-pressed') === undefined
          ? []
          : [`pressed=${attribute('aria-pressed')!}`]),
      ].join(' ');
    const label = attribute('aria-label');
    if (token.startsWith('<fieldset')) {
      open.push({ legend: '', controls: [] });
      sections.push(open.at(-1)!);
    } else if (token === '</fieldset>') open.pop();
    else if (token.startsWith('<legend')) legend = '';
    else if (token === '</legend>') {
      open.at(-1)!.legend = legend!;
      legend = null;
    } else if (token.startsWith('<button')) {
      // V-149: a colour well describes itself by its colour.
      const dialog = attribute('aria-haspopup') === 'dialog';
      const colour = dialog ? ` = ${JSON.stringify(attribute('aria-description') ?? '')}` : '';
      button = { line: (text) => describe('button', text) + colour, label, text: '' };
    } else if (token === '</button>') {
      add(button!.line(button!.label ?? button!.text.trim()));
      button = null;
    } else if (token.startsWith('<select')) {
      select = { line: describe('combobox', label ?? ''), value: '' };
    } else if (token.startsWith('<option') && attribute('selected') !== undefined) {
      select!.value = attribute('value') ?? '';
    } else if (token === '</select>') {
      add(`${select!.line} = ${JSON.stringify(select!.value)}`);
      select = null;
    } else if (token.startsWith('<input')) {
      const type = attribute('type') ?? 'text';
      const value =
        type === 'checkbox'
          ? String(attribute('checked') !== undefined)
          : JSON.stringify(attribute('value') ?? '');
      add(`${describe(ROLES[type] ?? type, label ?? '')} = ${value}`);
    } else if (token.startsWith('<textarea')) {
      area = { line: describe('textbox', label ?? ''), value: '' };
    } else if (token === '</textarea>') {
      add(`${area!.line} = ${JSON.stringify(area!.value)}`);
      area = null;
    } else if (!token.startsWith('<')) {
      if (legend !== null) legend += unescape(token);
      if (button !== null) button.text += unescape(token);
      if (area !== null) area.value += unescape(token);
    }
  }
  return sections;
}

/** The markup of `component` for `editor`. */
export const markupOf = (editor: Editor, component: ComponentType): string =>
  renderToString(createElement(EditorProvider, { editor }, createElement(component)));

const text = (target: Editor) =>
  ok(target, {
    type: 'createText',
    frame: BOX,
    runs: [{ text: 'abc', family: 'Inter', size: 16, color: RED }],
  });

/** V146-A1's and A2's selections: V62-A1's and those the two criteria add. */
export const ORDER_CASES: Readonly<Record<string, () => Editor>> = {
  ...PANEL_CASES,
  'a rectangle': () => shown((target) => rect(target)),
  'a polygon': () =>
    shown((target) =>
      ok(target, { type: 'createShape', frame: BOX, shape: { kind: 'polygon', sides: 5 } }),
    ),
  'an ellipse': () => shown((target) => ok(target, { type: 'createEllipse', frame: BOX })),
  'a boolean': () =>
    shown((target) => {
      const other = ok(target, { type: 'createRectangle', frame: { ...BOX, x: 30 } });
      return ok(target, { type: 'booleanNodes', ids: [...rect(target), ...other], op: 'union' });
    }),
  'a group': () =>
    shown((target) =>
      ok(target, { type: 'groupNodes', kind: 'group', ids: [...rect(target), ...rect(target)] }),
    ),
  'a rectangle and a text': () => shown((target) => [...rect(target), ...text(target)]),
  'two strokes': () =>
    shown((target) => {
      const ids = rect(target);
      ok(target, { type: 'addStroke', ids });
      ok(target, { type: 'addStroke', ids });
      return ids;
    }),
  'a bound fill, opacity, radius and stroke width': () =>
    shown((target) => {
      const ids = rect(target);
      ok(target, { type: 'addStroke', ids });
      const [style] = ok(target, { type: 'createColorStyle', name: 'Red', paint: RED });
      ok(target, { type: 'bindProperty', ids, key: 'fill', ref: { style: style! } });
      for (const [key, value] of [
        ['opacity', 0.5],
        ['cornerRadius', 6],
        ['strokeWidth', 3],
      ] as const) {
        const [variable] = ok(target, { type: 'createVariable', name: key, kind: 'number', value });
        ok(target, { type: 'bindProperty', ids, key, ref: { variable: variable! } });
      }
      return ids;
    }),
  'a frame with a variable mode': () =>
    shown((target) => {
      ok(target, { type: 'createVariable', name: 'Size', kind: 'number', value: 1 });
      ok(target, { type: 'addVariableMode', name: 'Dark' });
      return ok(target, { type: 'createFrame', frame: BOX });
    }),
  'an instance with a focused text layer': () => {
    let layer = '';
    const target = shown((editor) => {
      [layer = ''] = text(editor);
      const [symbol] = ok(editor, { type: 'createSymbol', ids: [layer] });
      return ok(editor, { type: 'createInstance', symbol: symbol! });
    });
    setInstanceFocus(target, target.query({ type: 'selection' })[0]!, layer);
    return target;
  },
  'a text being created': () => {
    const target = shown(() => []);
    ok(target, { type: 'setViewportSize', width: 800, height: 600 });
    ok(target, { type: 'setTool', tool: 'text' });
    const modifiers = { shift: false, alt: false, meta: false, ctrl: false };
    for (const kind of ['pointerdown', 'pointerup'] as const) {
      ok(target, { type: 'input', event: { kind, point: { x: 300, y: 300 }, modifiers } });
    }
    return target;
  },
};
