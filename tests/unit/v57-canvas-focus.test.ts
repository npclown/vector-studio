import { describe, expect, test } from 'vitest';
import {
  returnsFocus as decide,
  takesFocusOnOpen,
  takesSelectAll,
  type FocusSituation,
} from '../../apps/next-host/src/v57-canvas-focus.js';
import { textHost } from '../support/m6b-text-host.js';

// V-57 contract, V57-A5: where focus goes after a pointer press in the studio, and what
// the canvas does with it.

const returnsFocus = (
  active: Parameters<typeof decide>[0],
  situation: Partial<FocusSituation> = {},
) => decide(active, { textSelected: false, menuOpen: false, picked: false, ...situation });

/** An element that matches the simple selectors in `own`, inside ones that match `around`. */
function element(own: readonly string[], around: readonly string[] = []) {
  const has = (list: readonly string[], selector: string) =>
    selector.split(',').some((part) => list.includes(part.trim()));
  return {
    matches: (selector: string) => has(own, selector),
    closest: (selector: string) => (has([...own, ...around], selector) ? {} : null),
  };
}

// V-144 contract (docs/plans/viz-v144-focus-on-open-contract.md), V144-A7.
describe('takesFocusOnOpen', () => {
  const still = { textSelected: false, menuOpen: false, picked: false };
  const own = { framed: false, documentFocused: true };

  test.each([
    ['nothing has focus', null, still, own, true],
    ['own page without window focus', null, still, { ...own, documentFocused: false }, true],
    ['frame with the focus', null, still, { framed: true, documentFocused: true }, true],
    ['frame without the focus', null, still, { framed: true, documentFocused: false }, false],
    ['a field has focus', element(['input']), still, own, false],
    ['a button has focus', element(['button']), still, own, false],
    ['a menu is open', null, { ...still, menuOpen: true }, own, false],
    ['page text is selected', null, { ...still, textSelected: true }, own, false],
  ] as const)('%s', (_, active, situation, page, takes) => {
    expect(takesFocusOnOpen(active, situation, page)).toBe(takes);
  });
});

// V-181 contract (docs/plans/viz-v181-page-selection-rows-contract.md), V181-A6.
describe('takesSelectAll', () => {
  const still = { menuOpen: false, modalOpen: false, guideShown: false };

  test.each([
    ['nothing has focus', null, still, true],
    ['a button has focus', element(['button']), still, true],
    [
      'a button has focus while the guide is shown',
      element(['button']),
      { guideShown: true },
      true,
    ],
    ['a text area has focus', element(['textarea']), still, false],
    ['the canvas has focus', element(['canvas']), still, false],
    ['a button of a dialog', element(['button'], ['dialog']), { modalOpen: true }, false],
    ['a slider of the colour picker', element([], ['[role="dialog"]']), still, false],
    ['nothing has focus under a modal dialog', null, { modalOpen: true }, false],
    ['a button of the guide', element(['button'], ['.vs-guide']), { guideShown: true }, false],
    ['nothing has focus while the guide is shown', null, { guideShown: true }, false],
    ['a menu is open', element(['button']), { menuOpen: true }, false],
  ] as const)('%s', (_, active, situation, takes) => {
    expect(takesSelectAll(active, { ...still, ...situation })).toBe(takes);
  });
});

describe('returnsFocus', () => {
  test('a pressed button, checkbox, radio, file control or summary gives focus back', () => {
    for (const own of [
      'button',
      'summary',
      'input[type="button"]',
      'input[type="checkbox"]',
      'input[type="radio"]',
      'input[type="file"]',
    ]) {
      expect(returnsFocus(element([own])), own).toBe(true);
    }
  });

  test('focus nowhere goes back unless text on the page is selected', () => {
    expect(returnsFocus(null)).toBe(true);
    expect(returnsFocus(null, { textSelected: true })).toBe(false);
  });

  test('fields, sliders and unknown widgets keep focus', () => {
    for (const own of ['input', 'textarea', '[role="slider"]']) {
      expect(returnsFocus(element([own])), own).toBe(false);
      expect(returnsFocus(element([own]), { picked: true }), own).toBe(false);
    }
  });

  test('a select, colour well or slider gives focus back only once its choice is made', () => {
    for (const own of ['select', 'input[type="color"]', 'input[type="range"]']) {
      expect(returnsFocus(element([own])), own).toBe(false);
      expect(returnsFocus(element([own]), { picked: true }), own).toBe(true);
    }
  });

  test('nothing moves while a menu is open, wherever focus is', () => {
    expect(returnsFocus(null, { menuOpen: true })).toBe(false);
    expect(returnsFocus(element(['button']), { menuOpen: true })).toBe(false);
  });

  test('a dialog keeps focus', () => {
    for (const around of ['dialog', '[role="dialog"]']) {
      expect(returnsFocus(element(['button'], [around])), around).toBe(false);
    }
  });
});

describe('V57-F5: focus on the canvas', () => {
  test('goes to the text input in text edit mode, without leaving it', () => {
    const host = textHost();
    host.editor.execute({ type: 'enterTextEdit', id: 't' });
    host.commands.length = 0;
    host.canvas.focus();
    host.input.focused();
    expect(host.focused()).toBe('textarea');
    expect(host.editor.getSnapshot().textEdit).not.toBeNull();
    expect(host.commands).toEqual([]);
  });

  test('stays on the canvas otherwise', () => {
    const host = textHost();
    host.canvas.focus();
    host.input.focused();
    expect(host.focused()).toBe('canvas');
  });
});
