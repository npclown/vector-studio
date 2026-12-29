import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
} from '@vector-studio/editor-core';
import { EditorProvider, PropertyPanel } from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { alignButtons, alignEnabled } from '../../packages/ui/src/align-model.js';
import { hasIcon } from '../../packages/ui/src/icons.js';

// V-42 (docs/plans/viz-v42-align-buttons-contract.md): the property panel's align and distribute
// buttons, V42-A01 (commands and enabling) and V42-A02 (the rendered section).

const editor = (): Editor => createEditor({ ids: createCounterIdSource('n') });

function ok(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}

function rect(target: Editor, x: number, y: number, size: number, parent?: string): string {
  return ok(target, {
    type: 'createRectangle',
    frame: { x, y, width: size, height: size },
    ...(parent === undefined ? {} : { parent }),
  })[0]!;
}

const frame = (target: Editor, x: number): string =>
  ok(target, { type: 'createFrame', frame: { x, y: 0, width: 200, height: 100 } })[0]!;

const group = (target: Editor, ids: readonly string[]): string =>
  ok(target, { type: 'groupNodes', ids, kind: 'group' })[0]!;

const enabled = (target: Editor, ids: readonly string[]) =>
  alignEnabled(target.getSnapshot().document, ids);

const NONE = { align: false, distribute: false, tidy: false };
/** One layer. */
const ALIGN = { align: true, distribute: false, tidy: false };
/** Two layers: V-151's second line shows. */
const TWO = { ...ALIGN, tidy: true };
const BOTH = { align: true, distribute: true, tidy: true };

function panel(target: Editor): string {
  return renderToString(
    createElement(EditorProvider, { editor: target }, createElement(PropertyPanel)),
  );
}

/** The opening tag of the button with `testId`. */
const tag = (html: string, testId: string): string =>
  new RegExp(`<button[^>]*data-testid="${testId}"[^>]*>`, 'u').exec(html)![0];

describe('V42-A01 commands', () => {
  // Boxes [0, 20], [30, 40], [100, 130] on both axes; union [0, 130]; the even gap is 35.
  it.each([
    ['align-left', 'x', [0, 0, 0]],
    ['align-hcenter', 'x', [55, 60, 50]],
    ['align-right', 'x', [110, 120, 100]],
    ['align-top', 'y', [0, 0, 0]],
    ['align-vcenter', 'y', [55, 60, 50]],
    ['align-bottom', 'y', [110, 120, 100]],
    ['distribute-horizontal', 'x', [0, 55, 100]],
    ['distribute-vertical', 'y', [0, 55, 100]],
  ] as const)('%s moves the selection in one undo step and keeps it', (testId, axis, expected) => {
    const target = editor();
    const ids = [rect(target, 0, 0, 20), rect(target, 30, 30, 10), rect(target, 100, 100, 30)];
    ok(target, { type: 'setSelection', ids });
    const { document, keymap, history } = target.getSnapshot();
    const buttons = alignButtons(document, ids, keymap);
    const button = [...buttons.align, ...buttons.distribute].find((b) => b.testId === testId)!;
    ok(target, button.command!);
    const after = target.getSnapshot();
    const other = axis === 'x' ? 'y' : 'x';
    expect(ids.map((id) => after.document.nodes[id]!.frame[axis])).toEqual(expected);
    expect(ids.map((id) => after.document.nodes[id]!.frame[other])).toEqual([0, 30, 100]);
    expect(after.selection).toEqual(ids);
    expect(after.history.undoDepth).toBe(history.undoDepth + 1);
    ok(target, { type: 'undo' });
    expect(target.getSnapshot().document).toEqual(document);
  });
});

describe('V42-A01 enabling', () => {
  it('counts the selection roots: one, two, three, and a parent with its child', () => {
    const target = editor();
    const [a, b, c] = [rect(target, 0, 0, 10), rect(target, 20, 0, 10), rect(target, 50, 0, 10)];
    expect(enabled(target, [])).toEqual(NONE);
    expect(enabled(target, [a])).toEqual(NONE);
    expect(enabled(target, [a, b])).toEqual(TWO);
    expect(enabled(target, [a, b, c])).toEqual(BOTH);
    const f = frame(target, 300);
    const child = rect(target, 10, 10, 10, f);
    expect(enabled(target, [f, child])).toEqual(NONE);
    expect(enabled(target, [child, f, a])).toEqual(TWO);
  });

  it('aligns one layer to its frame, directly or through a group', () => {
    const target = editor();
    const f = frame(target, 0);
    const direct = rect(target, 10, 10, 10, f);
    const grouped = rect(target, 40, 10, 10, f);
    const g = group(target, [grouped]);
    expect(enabled(target, [direct])).toEqual(ALIGN);
    expect(enabled(target, [g])).toEqual(ALIGN);
    expect(enabled(target, [grouped])).toEqual(ALIGN);
    const loose = rect(target, 400, 0, 10);
    group(target, [loose]);
    expect(enabled(target, [loose])).toEqual(NONE);
  });

  it('is off for layers auto layout places, except layers of one group', () => {
    const target = editor();
    const f = frame(target, 0);
    const direct = [0, 20, 40].map((x) => rect(target, x, 0, 10, f));
    const inside = [60, 80, 100].map((x) => rect(target, x, 0, 10, f));
    const nested = rect(target, 120, 0, 10, f);
    group(target, inside);
    group(target, [group(target, [nested])]);
    const free = [rect(target, 400, 0, 10), rect(target, 450, 0, 10)];
    ok(target, { type: 'addAutoLayout', ids: [f] });
    expect(enabled(target, [direct[0]!])).toEqual(NONE);
    expect(enabled(target, direct)).toEqual(NONE);
    expect(enabled(target, [inside[0]!])).toEqual(NONE);
    expect(enabled(target, [nested])).toEqual(NONE);
    expect(enabled(target, [direct[0]!, ...free])).toEqual(NONE);
    expect(enabled(target, [inside[0]!, ...free])).toEqual(NONE);
    expect(enabled(target, inside.slice(0, 2))).toEqual(TWO);
    expect(enabled(target, inside)).toEqual(BOTH);
    // The group's layers do line up with each other under the layout.
    ok(target, { type: 'alignNodes', ids: inside, edge: 'left' });
    const { nodes } = target.getSnapshot().document;
    expect(new Set(inside.map((id) => nodes[id]!.frame.x)).size).toBe(1);
    // The auto-layout frame itself is free on the page.
    expect(enabled(target, [f, ...free])).toEqual(BOTH);
  });

  it('aligns one layer to a symbol or a component set, and is off in a laid-out mask group', () => {
    const target = editor();
    const symbols = [0, 100].map((x) => {
      const child = rect(target, x, 0, 20);
      return { child, symbol: ok(target, { type: 'createSymbol', ids: [child] })[0]! };
    });
    const [first, second] = symbols as [(typeof symbols)[0], (typeof symbols)[0]];
    expect(enabled(target, [first.child])).toEqual(ALIGN);
    expect(enabled(target, [first.symbol])).toEqual(NONE);
    ok(target, { type: 'combineAsVariants', ids: [first.symbol, second.symbol] });
    expect(enabled(target, [first.symbol])).toEqual(ALIGN);

    const f = frame(target, 400);
    const path = ok(target, {
      type: 'createPath',
      verbs: ['move', 'line', 'line', 'close'],
      points: [0, 0, 50, 0, 50, 50],
      parent: f,
    })[0]!;
    const masked = rect(target, 0, 0, 20, f);
    ok(target, { type: 'groupNodes', ids: [path, masked], kind: 'maskGroup' });
    ok(target, { type: 'addAutoLayout', ids: [f] });
    expect(enabled(target, [masked])).toEqual(NONE);
  });

  it('sends the whole selection, a parent with its child included', () => {
    const target = editor();
    const f = frame(target, 300);
    const ids = [rect(target, 10, 10, 10, f), f, rect(target, 0, 0, 10)];
    const { document, keymap } = target.getSnapshot();
    expect(alignButtons(document, ids, keymap).align[0]!.command).toEqual({
      type: 'alignNodes',
      ids,
      edge: 'left',
    });
  });

  it('acts on locked layers, as the panel does', () => {
    const target = editor();
    const ids = [rect(target, 0, 0, 10), rect(target, 20, 0, 10)];
    ok(target, { type: 'setLayerState', ids, locked: true });
    expect(enabled(target, ids)).toEqual(TWO);
  });
});

describe('V42-A02 section', () => {
  it('comes first with a selection, names each button and disables what does not apply', () => {
    const target = editor();
    const ids = [rect(target, 0, 0, 10), rect(target, 20, 0, 10)];
    ok(target, { type: 'setSelection', ids: [] });
    expect(panel(target)).not.toContain('data-testid="align-row"');
    ok(target, { type: 'setSelection', ids });
    const html = panel(target);
    expect(html).toMatch(
      /data-testid="property-panel"><fieldset[^>]*><legend[^>]*>Align<\/legend>/u,
    );
    // The U2 table, in order.
    const names = [
      ['align-left', 'Align left', ' (Alt+A)'],
      ['align-hcenter', 'Align horizontal centres', ' (Alt+H)'],
      ['align-right', 'Align right', ' (Alt+D)'],
      ['align-top', 'Align top', ' (Alt+W)'],
      ['align-vcenter', 'Align vertical centres', ' (Alt+V)'],
      ['align-bottom', 'Align bottom', ' (Alt+S)'],
      ['distribute-horizontal', 'Distribute horizontal spacing', ' (Alt+Shift+H)'],
      ['distribute-vertical', 'Distribute vertical spacing', ' (Alt+Shift+V)'],
    ] as const;
    expect(html.match(/(?<=data-testid=")(?:align|distribute)-(?!row)[a-z]+/gu)).toEqual(
      names.map(([testId]) => testId),
    );
    for (const [testId, label, chord] of names) {
      expect(hasIcon(testId), testId).toBe(true);
      const button = tag(html, testId);
      expect(button).toContain(`aria-label="${label}" title="${label}${chord}"`);
      expect(button.includes('disabled'), testId).toBe(testId.startsWith('distribute'));
    }
  });

  it('shows a host-bound shortcut in the tooltip', () => {
    const target = editor();
    ok(target, {
      type: 'setKeymap',
      bindings: [
        { chord: 'Alt+1', action: 'align', args: { edge: 'left' } },
        { chord: 'Alt+A', action: null },
        { chord: 'Alt+D', action: null },
      ],
    });
    ok(target, { type: 'setSelection', ids: [rect(target, 0, 0, 10)] });
    const html = panel(target);
    expect(tag(html, 'align-left')).toContain('title="Align left (Alt+1)"');
    expect(tag(html, 'align-right')).toContain('title="Align right"');
  });
});
