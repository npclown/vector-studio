import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  bindingHolds,
  parseDocument,
  serializeDocument,
  tablesOf,
  type BindingKey,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import {
  FORMAT_REVISION,
  REVISION_RULES,
  requiredRevision,
} from '../../packages/model/src/format-revision.js';
import { parseDocumentAt } from '../../packages/model/src/parse.js';
import {
  autoLayout,
  box,
  frame,
  rect,
  sizing,
  text,
  type Loose,
} from '../support/v78-layout-documents.js';
import {
  NUMBER_KEYS,
  TOKENS,
  bound,
  group,
  instance,
  numberOf,
  raw,
  refusal,
  symbol,
  valid,
  variables,
  type NumberKey,
  without,
} from '../support/v147-numbers.js';

// V-147 contract (docs/plans/viz-v147-variables-sizes-text-contract.md), unit U1: V147-A01 for the
// eight number keys, and V147-A06.

const blur = { kind: 'layerBlur', visible: true, radius: 2 };
const invalid = (id: string, key: string) => [
  'document.invalid-field',
  `/nodes/${id}/bindings/${key}`,
];

const run = (value: string, size = 10) => ({
  text: value,
  family: 'Inter',
  size,
  color: { r: 0, g: 0, b: 0, a: 1 },
});

/** A layer that carries `key`, with its value 40 or, for a text, 10. */
function holder(key: NumberKey, extra: Record<string, unknown> = {}): Loose {
  if (key === 'fontSize') {
    return text('n', 'p1', box(0, 0, 10, 10), 'ab', {
      runs: [run('ab')],
      ...bound({ fontSize: 'type' }),
      ...extra,
    });
  }
  if (key === 'width' || key === 'height') {
    return rect('n', 'p1', box(0, 0, 40, 40), { ...bound({ [key]: 'side' }), ...extra });
  }
  return frame('n', 'p1', box(0, 0, 100, 100), [], {
    autoLayout: autoLayout({ gap: 40, padding: [40, 40, 40, 40] }),
    ...bound({ [key]: 'side' }),
    ...extra,
  });
}

describe('V147-A01 the keys (S2)', () => {
  it.each(NUMBER_KEYS)('%s is read, written and read again', (key) => {
    const document = valid(raw([holder(key)]));
    const written = serializeDocument(document);
    const again = parseDocument(written);
    expect(again.ok && serializeDocument(again.document)).toBe(written);
    expect(document.nodes.n!.bindings).toEqual({
      [key]: { variable: key === 'fontSize' ? 'type' : 'side' },
    });
  });

  it('are written after `cornerRadius` and before the style keys', () => {
    const layout = autoLayout({ gap: 40, padding: [40, 40, 40, 40] });
    const keys = NUMBER_KEYS.filter((key) => key !== 'fontSize');
    const refs = Object.fromEntries([...keys].reverse().map((key) => [key, 'side']));
    const style = { id: 'none', name: 'None', effects: [blur] };
    const node = frame('n', 'p1', box(0, 0, 40, 40), [], {
      autoLayout: layout,
      effects: [blur],
      cornerRadii: [40, 40, 40, 40],
      bindings: {
        effectStyle: { style: 'none' },
        ...bound({ ...refs, cornerRadius: 'side' }).bindings,
      },
    });
    const document = valid({ ...raw([node]), effectStyles: [style] });
    const written = JSON.parse(serializeDocument(document)) as typeof document;
    expect(Object.keys(written.nodes.n!.bindings!)).toEqual([
      'cornerRadius',
      ...keys,
      'effectStyle',
    ]);
  });

  it('are refused on every other type', () => {
    const at = box(0, 0, 40, 40);
    const all: Record<string, Loose> = {
      rectangle: rect('n', 'p1', at),
      ellipse: { ...without(rect('n', 'p1', at), 'cornerRadii'), type: 'ellipse' },
      text: text('n', 'p1', at, 'ab', { runs: [run('ab', 40)], sizing: 'fixed' }),
      frame: frame('n', 'p1', at, [], {
        autoLayout: autoLayout({ gap: 40, padding: [40, 40, 40, 40] }),
      }),
      symbol: symbol('n', at, [], {
        autoLayout: autoLayout({ gap: 40, padding: [40, 40, 40, 40] }),
      }),
      group: group('n', 'p1', at, ['c']),
      instance: instance('n', 'p1', 's', at),
    };
    const more = (type: string) =>
      type === 'group'
        ? [rect('c', 'n', at)]
        : type === 'instance'
          ? [symbol('s', box(100, 0, 40, 40), [])]
          : [];
    const taken = (type: string) =>
      NUMBER_KEYS.filter(
        (key) =>
          refusal(raw([{ ...all[type]!, ...bound({ [key]: 'side' }) }, ...more(type)])) === null,
      );
    const five = NUMBER_KEYS.slice(0, 5);
    expect(Object.fromEntries(Object.keys(all).map((type) => [type, taken(type)]))).toEqual({
      rectangle: ['width', 'height'],
      ellipse: ['width', 'height'],
      text: ['fontSize'],
      frame: [...five, 'width', 'height'],
      symbol: five,
      group: [],
      instance: [],
    });
    expect(refusal(raw([{ ...all.text!, ...bound({ width: 'side' }) }]))).toEqual(
      invalid('n', 'width'),
    );
  });

  it.each(NUMBER_KEYS)('%s takes a number variable alone', (key) => {
    const at = invalid('n', key);
    const colour = { r: 0, g: 0, b: 0, a: 1 };
    const ink = {
      id: 'ink',
      name: 'Ink',
      type: 'color',
      values: { compact: colour, comfy: colour },
    };
    const tables = { ...TOKENS, items: [...TOKENS.items, ink] };
    expect(refusal(raw([holder(key, bound({ [key]: 'ink' }))], tables))).toEqual(at);
    const styled = holder(key, { bindings: { [key]: { style: 'st' } } });
    const styles = [{ id: 'st', name: 'S', effects: [blur] }];
    expect(refusal({ ...raw([styled]), effectStyles: styles })).toEqual(at);
    expect(refusal(raw([holder(key, bound({ [key]: 'zz' }))]))).toEqual([
      'document.dangling-reference',
      at[1],
    ]);
  });

  it.each<[NumberKey, readonly number[], readonly number[]]>([
    ['gap', [-10000, 0, 10000], [-10001, 10001]],
    ...(['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'] as const).map(
      (key): [NumberKey, readonly number[], readonly number[]] => [key, [0, 10000], [-1, 10001]],
    ),
    ['width', [1e-9, 1e7], [0, -1]],
    ['height', [1e-9, 1e7], [0, -1]],
    ['fontSize', [0.5, 4096], [0.49, 4097]],
  ])('%s holds its range in the other mode too (V39-S5)', (key, fits, refused) => {
    const own = key === 'fontSize' ? 10 : 40;
    const name = key === 'fontSize' ? 'type' : 'side';
    const with_ = (other: number) =>
      refusal(raw([holder(key)], variables([numberOf(name, own, other)])));
    for (const value of fits) expect(with_(value), String(value)).toBeNull();
    for (const value of refused) expect(with_(value), String(value)).toEqual(invalid('n', key));
  });

  it('the value is that of the mode, an alias followed', () => {
    const tables = variables([numberOf('side', { alias: 'base' }, 80), numberOf('base', 40, 1)]);
    expect(refusal(raw([holder('width')], tables))).toBeNull();
    expect(refusal(raw([holder('width', { frame: box(0, 0, 41, 40) })]))).toEqual(
      invalid('n', 'width'),
    );
  });

  it('a layer without auto layout and a text of two sizes hold nothing', () => {
    const plain = frame('n', 'p1', box(0, 0, 100, 100), [], bound({ gap: 'side' }));
    expect(refusal(raw([plain]))).toEqual(invalid('n', 'gap'));
    const two = holder('fontSize', { runs: [run('a'), run('b', 11)] });
    expect(refusal(raw([two]))).toEqual(invalid('n', 'fontSize'));
  });
});

describe('V147-A01 a bound axis (S3, S4)', () => {
  it('neither hugs nor fills', () => {
    const layout = { autoLayout: autoLayout() };
    for (const [key, axis, other] of [
      ['width', 'horizontal', 'vertical'],
      ['height', 'vertical', 'horizontal'],
    ] as const) {
      const with_ = (extra: object) =>
        refusal(
          raw([
            frame('n', 'p1', box(0, 0, 40, 40), [], {
              ...layout,
              ...bound({ [key]: 'side' }),
              ...extra,
            }),
          ]),
        );
      for (const kind of ['hug', 'fill'] as const) {
        expect(with_({ layoutSizing: { ...sizing('fixed', 'fixed'), [axis]: kind } })).toEqual(
          invalid('n', key),
        );
        expect(with_({ layoutSizing: { ...sizing('fixed', 'fixed'), [other]: kind } })).toBeNull();
      }
    }
  });

  it('is within the size limits of the layer in every mode, wherever it sits', () => {
    const with_ = (layoutLimits: object, key: 'width' | 'height' = 'width') =>
      refusal(raw([holder(key, { layoutLimits })]));
    expect(with_({ minWidth: 40, maxWidth: 80 })).toBeNull();
    expect(with_({ maxWidth: 79 })).toEqual(invalid('n', 'width'));
    expect(with_({ minWidth: 41 })).toEqual(invalid('n', 'width'));
    expect(with_({ minHeight: 41, maxHeight: 50 })).toBeNull();
    expect(with_({ minHeight: 41 }, 'height')).toEqual(invalid('n', 'height'));
    // V78-S3: a minimum above the maximum wins, so only it fits.
    const same = variables([numberOf('side', 40, 40)]);
    const least = holder('width', { layoutLimits: { minWidth: 40, maxWidth: 20 } });
    expect(refusal(raw([least], same))).toBeNull();
    expect(refusal(raw([least]))).toEqual(invalid('n', 'width'));
  });

  it('is judged with the tables a caller gives', () => {
    const document = valid(raw([holder('width')]));
    const node = document.nodes.n!;
    const holds = (mode: string) =>
      bindingHolds(node, 'width', { variable: 'side' }, tablesOf(document), mode);
    expect([holds('compact'), holds('comfy')]).toEqual([true, false]);
  });
});

describe('V147-A01 font size and text style (S5)', () => {
  it('a text has one of the two', () => {
    const style = {
      id: 'st',
      name: 'Body',
      family: 'Inter',
      size: 10,
      letterSpacing: 0,
      lineHeight: 1,
    };
    const node = (refs: Partial<Record<BindingKey, object>>) =>
      refusal({
        ...raw([holder('fontSize', { bindings: refs })]),
        textStyles: [style],
      });
    const both = { fontSize: { variable: 'type' }, textStyle: { style: 'st' } };
    expect(node({ fontSize: both.fontSize })).toBeNull();
    expect(node({ textStyle: both.textStyle })).toBeNull();
    expect(node(both)).toEqual(invalid('n', 'fontSize'));
  });
});

describe('V147-A01, A06 the format revision (S6)', () => {
  const rule = REVISION_RULES.find(({ item }) => item.startsWith('V-147 variables for spacing'))!;
  const newer = { ok: false, code: 'document.newer-version', path: '/formatRevision' };

  it.each(NUMBER_KEYS)('is 14 with %s, which the build before refuses as newer', (key) => {
    expect(rule.revision).toBe(14);
    const document = valid(raw([holder(key)]));
    expect(requiredRevision(document)).toBe(14);
    const written = serializeDocument(document);
    expect(written).toMatch(/^\{\n {2}"schemaVersion": 8,\n {2}"formatRevision": 14,/u);
    expect(parseDocumentAt(written, 13)).toMatchObject(newer);
  });

  it('leaves a document of the older keys as it was, and the next one is newer', () => {
    const old = rect('n', 'p1', box(0, 0, 40, 40), {
      cornerRadii: [40, 40, 40, 40],
      ...bound({ cornerRadius: 'side' }),
    });
    const document = valid(raw([old]));
    expect(requiredRevision(document)).toBe(1);
    expect(serializeDocument(document)).not.toMatch(/formatRevision/u);
    const next = { ...document, formatRevision: FORMAT_REVISION + 1 };
    expect(parseDocument(JSON.stringify(next))).toMatchObject(newer);
  });

  it('gives no document committed before this revision the new one', () => {
    const root = path.resolve(import.meta.dirname, '../fixtures');
    const earlier = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.json') && !file.startsWith('v147'))
      .flatMap((file) => {
        const result = parseDocument(readFileSync(path.join(root, file), 'utf8'));
        return result.ok ? [result.document] : [];
      });
    expect(earlier.length).toBeGreaterThan(10);
    for (const document of earlier) expect(rule.uses(document)).toBe(false);
  });
});
