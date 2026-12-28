import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  bindingHolds,
  isTextValue,
  parseDocument,
  resolvedVariableValue,
  serializeDocument,
  tablesOf,
  type VariableSet,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import {
  FORMAT_REVISION,
  REVISION_RULES,
  requiredRevision,
} from '../../packages/model/src/format-revision.js';
import { parseDocumentAt } from '../../packages/model/src/parse.js';
import { box, frame, rect, text, type Loose } from '../support/v78-layout-documents.js';
import {
  bound,
  group,
  instance,
  numberOf,
  raw,
  refusal,
  symbol,
  valid,
  variables,
  without,
} from '../support/v147-numbers.js';

// V-147 contract (docs/plans/viz-v147-variables-sizes-text-contract.md), unit U2: V147-A01 for the
// string and boolean variables and the keys `characters` and `visible`, and V147-A06.

const black = { r: 0, g: 0, b: 0, a: 1 };
const run = (value: string, size = 10) => ({ text: value, family: 'Inter', size, color: black });
const variable = (id: string, type: string, compact: unknown, comfy: unknown) => ({
  ...numberOf(id, compact, comfy),
  type,
});
const words = (value: string, extra: Record<string, unknown> = {}) =>
  text('n', 'p1', box(0, 0, 10, 10), value, {
    runs: [run(value)],
    ...bound({ characters: 'label' }),
    ...extra,
  });
const label = (compact: unknown, comfy: unknown = 'other') =>
  variables([variable('label', 'string', compact, comfy)]);
const shown = (compact: unknown, comfy: unknown = false) =>
  variables([variable('shown', 'boolean', compact, comfy)]);
const at = '/nodes/n/bindings';

describe('V147-A01 string and boolean variables (S1)', () => {
  it.each<[string, unknown, unknown]>([
    ['string', 'Buy now', ''],
    ['string', 'missing', 'loop'],
    ['string', 'one\ntwo', 'x'.repeat(16384)],
    ['string', '값', '👩‍👩‍👧 é'],
    ['boolean', true, false],
  ])('a %s is read, written and read again', (type, compact, comfy) => {
    const document = valid(raw([], variables([variable('v', type, compact, comfy)])));
    const written = serializeDocument(document);
    const again = parseDocument(written);
    expect(again.ok && serializeDocument(again.document)).toBe(written);
    const { values } = (JSON.parse(written) as { variables: VariableSet }).variables.items[0]!;
    expect(values).toEqual({ compact, comfy });
    expect(resolvedVariableValue(document, 'v', 'compact')).toBe(compact);
    expect(resolvedVariableValue(document, 'v', 'comfy')).toBe(comfy);
  });

  it.each<[string, unknown, string]>([
    ['string', 1, 'document.invalid-field'],
    ['string', true, 'document.invalid-field'],
    ['string', null, 'document.invalid-field'],
    ['string', black, 'document.invalid-field'],
    ['string', 'x'.repeat(16385), 'document.invalid-field'],
    ['string', '\ud800', 'document.invalid-field'],
    ['string', 'a\rb', 'document.invalid-field'],
    ['boolean', 'true', 'document.invalid-field'],
    ['boolean', 1, 'document.invalid-field'],
    ['number', 'ab', 'document.invalid-field'],
    ['number', true, 'document.invalid-field'],
    ['color', 'ab', 'document.invalid-field'],
    ['words', 'ab', 'document.invalid-field'],
  ])('a %s refuses %j', (type, value, code) => {
    const first = { string: 'ab', boolean: true, number: 1, color: black }[type] ?? 'ab';
    const [answer, where] = refusal(raw([], variables([variable('v', type, first, value)])))!;
    expect(answer).toBe(code);
    expect(where).toMatch(type === 'words' ? /items\/0\/type$/u : /items\/0\/values\/comfy/u);
  });

  it('takes the strings a text layer takes', () => {
    for (const value of ['', 'ab', 'a\nb', 'a\tb', 'a\rb', '\u0000', '\ud800', 'x'.repeat(16385)]) {
      const layer = refusal(raw([without(words(value), 'bindings')], null)) === null;
      expect([JSON.stringify(value).slice(0, 20), isTextValue(value)]).toEqual([
        JSON.stringify(value).slice(0, 20),
        layer,
      ]);
    }
  });

  it('an alias names a variable of its type, and no loop', () => {
    const items = (value: unknown, type = 'string') =>
      raw(
        [],
        variables([
          variable('a', 'string', 'x', { alias: 'b' }),
          variable('b', type, type === 'string' ? 'loop' : true, value),
        ]),
      );
    const document = valid(items('missing'));
    expect(resolvedVariableValue(document, 'a', 'comfy')).toBe('missing');
    expect(refusal(items({ alias: 'a' }))?.[1]).toMatch(/values\/comfy/u);
    expect(refusal(items({ alias: 'zz' }))?.[0]).toBe('document.dangling-reference');
    // The same answers as the numbers of V-138 give.
    const numbers = (value: unknown, type: string) =>
      raw(
        [],
        variables([
          numberOf('a', 1, { alias: 'b' }),
          variable('b', type, type === 'number' ? 1 : true, value),
        ]),
      );
    expect(refusal(items({ alias: 'a' }))).toEqual(refusal(numbers({ alias: 'a' }, 'number')));
    expect(refusal(items(true, 'boolean'))).toEqual(refusal(numbers(true, 'boolean')));
  });
});

describe('V147-A01 `characters` and `visible` (S2)', () => {
  const places = box(0, 0, 40, 40);
  const layers: Record<string, readonly Loose[]> = {
    rectangle: [rect('n', 'p1', places)],
    ellipse: [{ ...without(rect('n', 'p1', places), 'cornerRadii'), type: 'ellipse' }],
    text: [without(words('ab'), 'bindings')],
    frame: [frame('n', 'p1', places, [])],
    symbol: [symbol('n', places, [])],
    group: [group('n', 'p1', places, ['c']), rect('c', 'n', places)],
    instance: [instance('n', 'p1', 's', places), symbol('s', box(100, 0, 40, 40), [])],
  };
  const tables = variables([
    variable('label', 'string', 'ab', 'other'),
    variable('shown', 'boolean', true, false),
    numberOf('one', 1, 1),
    variable('ink', 'color', black, black),
  ]);
  const with_ = (type: string, refs: object) => {
    const [first, ...rest] = layers[type]!;
    return refusal(raw([{ ...first!, bindings: refs }, ...rest], tables));
  };

  it('`visible` is on every type and `characters` on a text alone', () => {
    for (const type of Object.keys(layers)) {
      expect(with_(type, { visible: { variable: 'shown' } }), type).toBeNull();
      expect(with_(type, { characters: { variable: 'label' } }), type).toEqual(
        type === 'text' ? null : ['document.invalid-field', `${at}/characters`],
      );
    }
  });

  it('each takes a variable of its own type, and no other key takes one', () => {
    for (const key of ['characters', 'visible']) {
      for (const name of ['label', 'shown', 'one', 'ink']) {
        const fits = name === (key === 'characters' ? 'label' : 'shown');
        expect(with_('text', { [key]: { variable: name } }), `${key} ${name}`).toEqual(
          fits ? null : ['document.invalid-field', `${at}/${key}`],
        );
      }
      expect(with_('text', { [key]: { variable: 'zz' } })).toEqual([
        'document.dangling-reference',
        `${at}/${key}`,
      ]);
    }
    for (const key of ['fill', 'opacity', 'width', 'cornerRadius']) {
      for (const name of ['label', 'shown']) {
        expect(with_('rectangle', { [key]: { variable: name } }), key).toEqual([
          'document.invalid-field',
          `${at}/${key}`,
        ]);
      }
    }
  });

  it('are written after `fontSize` and before the style keys', () => {
    const blur = { kind: 'layerBlur', visible: true, radius: 2 };
    const node = words('ab', {
      effects: [blur],
      bindings: {
        effectStyle: { style: 'st' },
        ...bound({ visible: 'shown', characters: 'label', fontSize: 'ten' }).bindings,
      },
    });
    const all = { ...tables, items: [...tables.items, numberOf('ten', 10, 20)] };
    const document = valid({
      ...raw([node], all),
      effectStyles: [{ id: 'st', name: 'S', effects: [blur] }],
    });
    const written = JSON.parse(serializeDocument(document)) as typeof document;
    expect(Object.keys(written.nodes.n!.bindings!)).toEqual([
      'fontSize',
      'characters',
      'visible',
      'effectStyle',
    ]);
  });

  it('hold only the value of the mode: the runs joined, whatever their styles', () => {
    expect(refusal(raw([words('ab')], label('ab')))).toBeNull();
    expect(refusal(raw([words('ab')], label('abc')))).toEqual([
      'document.invalid-field',
      `${at}/characters`,
    ]);
    const three = words('', { runs: [run('one\n'), run('tw', 20), run('o')] });
    expect(refusal(raw([three], label('one\ntwo')))).toBeNull();
    expect(refusal(raw([words('')], label('')))).toBeNull();
    const aliased = variables([
      variable('label', 'string', { alias: 'b' }, ''),
      variable('b', 'string', 'missing', ''),
    ]);
    expect(refusal(raw([words('missing')], aliased))).toBeNull();
    const layer = (visible: boolean) =>
      refusal(
        raw([rect('n', 'p1', places, { visible, ...bound({ visible: 'shown' }) })], shown(true)),
      );
    expect(layer(true)).toBeNull();
    expect(layer(false)).toEqual(['document.invalid-field', `${at}/visible`]);
  });

  it('are judged with the tables and the mode a caller gives', () => {
    const document = valid(raw([words('ab')], label('ab')));
    const holds = (mode: string) =>
      bindingHolds(
        document.nodes.n!,
        'characters',
        { variable: 'label' },
        tablesOf(document),
        mode,
      );
    expect([holds('compact'), holds('comfy')]).toEqual([true, false]);
  });
});

describe('V147-A01, A06 the format revision (S6)', () => {
  const rule = REVISION_RULES.find(({ item }) => item === 'V-147 string and boolean variables')!;
  const newer = { ok: false, code: 'document.newer-version', path: '/formatRevision' };

  it.each<[string, object]>([
    ['an unused string variable', raw([], label('ab'))],
    ['an unused boolean variable', raw([], shown(true))],
    ['a bound text', raw([words('ab')], label('ab'))],
  ])('is 15 with %s, which the build before refuses as newer', (_name, value) => {
    expect(rule.revision).toBe(15);
    const document = valid(value);
    expect(requiredRevision(document)).toBe(15);
    const written = serializeDocument(document);
    expect(written).toMatch(/^\{\n {2}"schemaVersion": 8,\n {2}"formatRevision": 15,/u);
    expect(parseDocumentAt(written, 14)).toMatchObject(newer);
    expect(parseDocumentAt(written, 15).ok).toBe(true);
  });

  it('leaves a document of number variables as it was, and the next one is newer', () => {
    const old = rect('n', 'p1', box(0, 0, 40, 40), bound({ width: 'side' }));
    const document = valid(raw([old]));
    expect(rule.uses(document)).toBe(false);
    expect(requiredRevision(document)).toBe(14);
    expect(serializeDocument(document)).toMatch(/"formatRevision": 14,/u);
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
