// V-151 contract (docs/plans/viz-v151-tidy-up-spacing-contract.md), V151-A07: the second line of the
// Align section over the rendered markup. The edits are tests/v151-tidy-up's.
import type { Editor } from '@vector-studio/editor-core';
import { PropertyPanel } from '@vector-studio/ui';
import { describe, expect, it } from 'vitest';
import { canTidy } from '../../packages/editor-core/src/arrange.js';
import { alignButtons, alignEnabled, spacingCommand } from '../../packages/ui/src/align-model.js';
import { hasIcon } from '../../packages/ui/src/icons.js';
import { markupOf, sectionsOf } from '../support/v146-panel.js';
import { ok, shown } from '../support/v62-panel-cases.js';
import { controls, expectVisibleNames } from '../support/v62-visible-names.js';

/** Rectangles 20 wide and high at these places, optionally in a container. */
const at = (target: Editor, places: readonly (readonly [number, number])[], parent?: string) =>
  places.flatMap(([x, y]) =>
    ok(target, {
      type: 'createRectangle',
      frame: { x, y, width: 20, height: 20 },
      ...(parent === undefined ? {} : { parent }),
    }),
  );
const layers = (...places: readonly (readonly [number, number])[]) =>
  shown((target) => at(target, places));
/** The first `count` of the three layers of an auto layout frame. */
const laidOut = (count: number) =>
  shown((target) => {
    const [parent] = ok(target, {
      type: 'createFrame',
      frame: { x: 0, y: 0, width: 300, height: 100 },
    });
    const ids = at(
      target,
      [
        [0, 0],
        [40, 0],
        [80, 0],
      ],
      parent,
    );
    ok(target, { type: 'addAutoLayout', ids: [parent!] });
    return ids.slice(0, count);
  });

const GRID = [
  [0, 0],
  [30, 0],
  [0, 45],
  [30, 45],
] as const;

/** The controls of the Align section after the eight buttons of its first line. */
const line = (target: Editor) => {
  const align = sectionsOf(markupOf(target, PropertyPanel)).find(
    ({ legend }) => legend === 'Align',
  )!;
  return align.controls.slice(8);
};
const BUTTON = 'button "Tidy up" #tidy-up';
const horizontal = (value: string) =>
  `textbox "Horizontal spacing" #spacing-horizontal${value === '' ? ' mixed' : ''} = "${value}"`;
const vertical = (value: string) =>
  `textbox "Vertical spacing" #spacing-vertical${value === '' ? ' mixed' : ''} = "${value}"`;

describe('V151-A07 the line of the Align section', () => {
  it.each<[string, () => Editor, readonly string[]]>([
    ['one layer', () => layers([0, 0]), []],
    ['one layer of an auto layout frame', () => laidOut(1), []],
    ['children of an auto layout frame', () => laidOut(3), []],
    ['one cell', () => layers([0, 0], [2, 2]), [BUTTON]],
    ['a row', () => layers([0, 0], [32, 0]), [BUTTON, horizontal('12')]],
    ['a column', () => layers([0, 0], [0, 27.5]), [BUTTON, vertical('7.5')]],
    ['an uneven row', () => layers([0, 0], [30, 0], [80, 0]), [BUTTON, horizontal('')]],
    ['a grid', () => layers(...GRID), [BUTTON, horizontal('10'), vertical('25')]],
    ['an overlap', () => layers([0, 0], [12, 0]), [BUTTON, horizontal('-8')]],
    // 0.1 + 20 to 20.4 is 0.29999999999999716.
    ['rounding', () => layers([0.1, 0], [20.4, 0]), [BUTTON, horizontal('0.3')]],
  ])('%s', (_, build, expected) => {
    expect(line(build())).toEqual(expected);
  });

  it('has the button alone above 500 layers', () => {
    const row = (count: number) =>
      layers(...Array.from({ length: count }, (_, i) => [i * 30, 0] as const));
    expect(line(row(500))).toEqual([BUTTON, horizontal('10')]);
    expect(line(row(501))).toEqual([BUTTON]);
  });

  it.each([
    ['two layers', () => layers([0, 0], [32, 0])],
    ['a grid', () => layers(...GRID)],
  ])('V62-A1 holds for %s', (_, build) => {
    const found = controls(markupOf(build(), PropertyPanel));
    expectVisibleNames(found);
    const name = (label: string) => found.find((control) => control.label === label)?.visible;
    expect(name('Horizontal spacing')).toBe('Horizontal');
    if (build().getSnapshot().selection.length > 2)
      expect(name('Vertical spacing')).toBe('Vertical');
  });
});

describe('V151-A07 the button and the fields as commands', () => {
  it('is on where `canTidy` holds', () => {
    for (const target of [layers([0, 0]), layers([0, 0], [32, 0]), laidOut(1), laidOut(2)]) {
      const { document, selection } = target.getSnapshot();
      expect(alignEnabled(document, selection).tidy).toBe(canTidy(document, selection));
    }
  });

  it('sends `tidyNodes` with the whole selection and names its shortcut', () => {
    const target = layers([0, 0], [32, 0]);
    const { document, selection, keymap } = target.getSnapshot();
    expect(alignButtons(document, selection, keymap).tidy).toEqual({
      testId: 'tidy-up',
      label: 'Tidy up',
      title: 'Tidy up (Ctrl+Alt+Shift+T)',
      command: { type: 'tidyNodes', ids: selection },
    });
    expect(alignButtons(document, selection, []).tidy?.title).toBe('Tidy up');
    expect(alignButtons(document, selection.slice(0, 1), keymap).tidy).toBeNull();
    expect(hasIcon('tidy-up')).toBe(true);
  });

  it('makes one `spaceNodes` of a number and nothing of another text', () => {
    const ids = ['a', 'b'];
    expect(spacingCommand(ids, 'horizontal', '-4.5')).toEqual({
      type: 'spaceNodes',
      ids,
      axis: 'horizontal',
      spacing: -4.5,
    });
    // The editor refuses it, so the section shows the code.
    expect(spacingCommand(ids, 'vertical', '10001')).toMatchObject({ spacing: 10001 });
    expect(spacingCommand(ids, 'vertical', 'wide')).toBeNull();
    expect(spacingCommand(ids, 'vertical', '')).toBeNull();
  });
});
