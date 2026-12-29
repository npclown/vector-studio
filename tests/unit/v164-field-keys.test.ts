import { eventToken } from '../../packages/editor-core/src/keymap.js';
import { describe, expect, it } from 'vitest';
import { historyKey } from '../../packages/ui/src/field-keys.js';

// V-164 contract (docs/plans/viz-v164-field-keys-contract.md), V164-K1: the undo and redo keys of the
// panel fields and the colour picker. What a field does with them is `test:v164-field-keys`'s.

const event = (key: string, code: string, modifiers = '') => ({
  key,
  code,
  ctrlKey: modifiers.includes('c'),
  metaKey: modifiers.includes('m'),
  altKey: modifiers.includes('a'),
  shiftKey: modifiers.includes('s'),
});

describe('V164-K1 the undo and redo keys', () => {
  it.each([
    ['z', 'KeyZ', 'c', 'undo'],
    ['Z', 'KeyZ', 'c', 'undo'],
    ['z', 'KeyZ', 'm', 'undo'],
    ['Z', 'KeyZ', 'cs', 'redo'],
    ['y', 'KeyY', 'c', 'redo'],
    ['Y', 'KeyY', 'cs', null],
    ['z', 'KeyZ', '', null],
    ['z', 'KeyZ', 'ca', null],
    ['x', 'KeyX', 'c', null],
    // By the letter where there is one, as on a German layout.
    ['z', 'KeyY', 'c', 'undo'],
    ['y', 'KeyZ', 'c', 'redo'],
    // By the place of the key where there is none.
    ['ㅋ', 'KeyZ', 'c', 'undo'],
    ['ㅋ', 'KeyZ', 'cs', 'redo'],
    ['ㅛ', 'KeyY', 'c', 'redo'],
    ['Process', 'KeyZ', 'c', 'undo'],
    ['Unidentified', 'KeyY', 'c', 'redo'],
    ['Unidentified', '', 'c', null],
  ])('%s (%s) with "%s" is %s', (key, code, modifiers, wanted) => {
    expect(historyKey(event(key, code, modifiers))).toBe(wanted);
  });

  it('reads the letter as the canvas does', () => {
    const keys = [
      'z',
      'Z',
      'y',
      'ㅋ',
      'ㅛ',
      'я',
      'é',
      'Process',
      'Unidentified',
      'Dead',
      'Zz',
      '😀',
    ];
    for (const key of keys) {
      for (const code of ['KeyZ', 'KeyY', 'KeyA', '']) {
        const token = eventToken({ kind: 'keydown', key, code, time: 0 } as never);
        const wanted = token === 'KeyZ' ? 'undo' : token === 'KeyY' ? 'redo' : null;
        expect(historyKey(event(key, code, 'c')), `${key} ${code}`).toBe(wanted);
      }
    }
  });
});
