import {
  ENVELOPE_VERSION,
  FORMAT_REVISION,
  isSplitEnvelopeText,
  newerFormat,
  openSplitEnvelope,
  parseEnvelope,
  serializeDocument,
  serializeEnvelope,
  serializeSplitEnvelope,
  SPLIT_ENVELOPE_VERSION,
  type ImageAsset,
  type PersistenceEnvelope,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { serializeSplitEnvelope as serializeFromSource } from '../../packages/model/src/envelope.js';
import { REVISION_RULES, type RevisionRule } from '../../packages/model/src/format-revision.js';
import { image, withImages } from '../support/v179-images.js';

// V-179 U1 (docs/plans/viz-v179-stored-images-contract.md), V179-A01 and the text half of A07.

const HEAD = '{\n  "envelopeVersion": 2,\n';
const many = (count: number) => Array.from({ length: count }, (_, index) => image(index + 1));
const sorted = (keys: readonly string[]) => [...keys].sort((a, b) => (a < b ? -1 : 1));

const FIXTURES: readonly (readonly [string, () => PersistenceEnvelope])[] = [
  ['one image', () => withImages(many(1))],
  ['three images', () => withImages(many(3))],
  ['forty images', () => withImages(many(40))],
  ['an entry no layer uses', () => withImages(many(1), { unused: [image(90)] })],
  ['Korean text', () => withImages(many(2), { name: '첫 페이지' })],
];

type Fields = Record<string, unknown>;
/** The split text of a document with two images, as a value to change. */
const fields = () =>
  JSON.parse(serializeSplitEnvelope(withImages(many(2))).text) as Fields & {
    images: string[];
    document: Fields;
  };
/** The split text of the value, changed. */
const changed = (changes: Fields): string =>
  `${JSON.stringify({ ...fields(), ...changes }, null, 2)}\n`;
const inDocument = (changes: Fields): string =>
  changed({ document: { ...fields().document, ...changes } });
const failed = (code: string, path: string) => ({ ok: false, code, path });

function opened(text: string) {
  const result = openSplitEnvelope(text);
  if (!result.ok) throw new Error(`${result.code} at ${result.path}`);
  return result;
}

describe('V179-A01 serializeSplitEnvelope (M1, M2)', () => {
  it.each(FIXTURES)('writes the text of S2: %s', (_name, make) => {
    const envelope = make();
    const { text, images } = serializeSplitEnvelope(envelope);
    const whole = JSON.parse(serializeDocument(envelope.document)) as Fields;
    delete whole.images;
    const expected = {
      envelopeVersion: 2,
      lastOpenPageId: 'page',
      images: sorted(Object.keys(envelope.document.images!)),
      document: whole,
    };
    expect(text).toBe(`${JSON.stringify(expected, null, 2)}\n`);
    expect(text.startsWith(HEAD)).toBe(true);
    expect(SPLIT_ENVELOPE_VERSION).toBe(2);
    expect(images).toBe(envelope.document.images);
  });

  it('writes the format revision the document needs', () => {
    const [key, asset] = image(1);
    const envelope = withImages([[key, asset]]);
    const document = {
      ...envelope.document,
      variables: {
        modes: [{ id: 'm', name: 'Mode' }],
        mode: 'm',
        items: [{ id: 'v', name: 'Word', type: 'string', values: { m: 'ab' } }],
      },
    } as unknown as typeof envelope.document;
    const { text } = serializeSplitEnvelope({ ...envelope, document });
    expect(JSON.parse(text)).toMatchObject({ document: { formatRevision: 15 } });
  });

  it('writes a revision that only the image table asks for', () => {
    const rules = REVISION_RULES as RevisionRule[];
    const later = FORMAT_REVISION + 1;
    rules.push({ revision: later, item: 'later', uses: (held) => 'images' in held });
    try {
      const { text } = serializeFromSource(withImages(many(1)));
      expect(JSON.parse(text)).toMatchObject({ document: { formatRevision: later } });
      expect(text).not.toContain('"data"');
    } finally {
      rules.pop();
    }
  });

  it('throws for a document without images', () => {
    const bare = withImages([]);
    expect(() => serializeSplitEnvelope(bare)).toThrow();
    const empty = { ...bare, document: { ...bare.document, images: {} } };
    expect(() => serializeSplitEnvelope(empty)).toThrow();
  });

  it("never reads an asset's data", () => {
    const envelope = withImages(many(2));
    const images = Object.fromEntries(
      Object.entries(envelope.document.images!).map(([key, asset]) => [
        key,
        {
          ...asset,
          get data(): string {
            throw new Error('data was read');
          },
        } satisfies ImageAsset,
      ]),
    );
    const { text } = serializeSplitEnvelope({
      ...envelope,
      document: { ...envelope.document, images },
    });
    expect(text).toBe(serializeSplitEnvelope(envelope).text);
  });
});

describe('V179-A01 openSplitEnvelope and finish (M3, M4)', () => {
  it.each(FIXTURES)('answers what the whole text answers: %s', (_name, make) => {
    const envelope = make();
    const { text, images } = serializeSplitEnvelope(envelope);
    const split = opened(text);
    expect(split.images).toEqual(sorted(Object.keys(images)));
    const finished = split.finish(split.images.map((key) => images[key]));
    expect(finished).toEqual(parseEnvelope(serializeEnvelope(envelope)));
    expect(finished).toEqual({ ok: true, envelope });
    expect(finished.ok && serializeEnvelope(finished.envelope)).toBe(serializeEnvelope(envelope));
  });

  it('tells a split text by its head', () => {
    const envelope = withImages(many(1));
    const { text } = serializeSplitEnvelope(envelope);
    expect(isSplitEnvelopeText(text)).toBe(true);
    for (const other of [
      serializeEnvelope(envelope),
      JSON.stringify(JSON.parse(text)),
      ` ${text}`,
      HEAD.slice(0, -1),
      '',
    ]) {
      expect(isSplitEnvelopeText(other)).toBe(false);
    }
  });

  const MANY_DEEP = '['.repeat(300) + ']'.repeat(300);
  const A = 'a'.repeat(64);
  const B = 'b'.repeat(64);
  // In the order of M3: each row also holds the fault of a later row.
  it.each<[string, string, string, string]>([
    ['no JSON', `${HEAD}`, 'envelope.malformed-json', ''],
    ['no object', '[]', 'envelope.invalid-field', ''],
    [
      'a later envelope before a later document',
      changed({
        envelopeVersion: 3,
        document: { schemaVersion: 8, formatRevision: FORMAT_REVISION + 1 },
      }),
      'envelope.newer-version',
      '/envelopeVersion',
    ],
    [
      'a later revision before an unknown key',
      changed({
        document: { schemaVersion: 8, formatRevision: FORMAT_REVISION + 1, images: {} },
        extra: 1,
      }),
      'document.newer-version',
      '/document/formatRevision',
    ],
    [
      'a later schema before a bad list',
      changed({ document: { schemaVersion: 9 }, images: [] }),
      'document.newer-version',
      '/document/schemaVersion',
    ],
    [
      'the whole version before an unknown key',
      changed({ envelopeVersion: 1, extra: 1 }),
      'envelope.unsupported-version',
      '/envelopeVersion',
    ],
    [
      'a version that is none',
      changed({ envelopeVersion: 2.5 }),
      'envelope.unsupported-version',
      '/envelopeVersion',
    ],
    [
      'a key twice before a bad page',
      changed({ lastOpenPageId: '' }).replace('"images":', '"images": [],\n  "images":'),
      'envelope.invalid-field',
      '/images',
    ],
    [
      'a node twice',
      changed({}).replace('"nodes": {', '"nodes": {\n"n0": 1,'),
      'document.duplicate-id',
      '/document/nodes/n0',
    ],
    [
      'a document key twice',
      changed({}).replace('"nodes": {', '"nodes": 1,\n"nodes": {'),
      'document.invalid-field',
      '/document/nodes',
    ],
    [
      'too deep',
      changed({}).replace('"nodes": {', `"deep": ${MANY_DEEP},\n"nodes": {`),
      'document.invalid-field',
      `/document/deep${'/0'.repeat(255)}`,
    ],
    [
      'a missing key before an unknown one',
      changed({ images: undefined, extra: 1 }),
      'envelope.invalid-field',
      '/images',
    ],
    [
      'an unknown key before a bad page',
      changed({ extra: 1, lastOpenPageId: '' }),
      'envelope.invalid-field',
      '/extra',
    ],
    [
      'a bad page before a bad list',
      changed({ lastOpenPageId: '', images: [] }),
      'envelope.invalid-field',
      '/lastOpenPageId',
    ],
    [
      'an empty list before a bad document',
      changed({ images: [], document: 1 }),
      'envelope.invalid-field',
      '/images',
    ],
    ['a list that is none', changed({ images: {} }), 'envelope.invalid-field', '/images'],
    [
      'a key that is no hash',
      changed({ images: [A, 'B'.repeat(64)] }),
      'envelope.invalid-field',
      '/images/1',
    ],
    ['a key of no string', changed({ images: [1] }), 'envelope.invalid-field', '/images/0'],
    ['keys out of order', changed({ images: [B, A] }), 'envelope.invalid-field', '/images/1'],
    ['a key listed twice', changed({ images: [A, A] }), 'envelope.invalid-field', '/images/1'],
    ['a document that is none', changed({ document: [] }), 'document.invalid-field', '/document'],
    [
      'a document with images, whatever else is wrong with it',
      inDocument({ images: {}, pages: 1 }),
      'envelope.invalid-field',
      '/document/images',
    ],
  ])('refuses %s', (_name, text, code, path) => {
    expect(openSplitEnvelope(text)).toEqual(failed(code, path));
  });

  it('answers the first missing image, before a fault of the document or another value', () => {
    const split = opened(inDocument({ pages: 1 }));
    expect(split.finish([1, undefined])).toEqual(failed('envelope.missing-image', '/images/1'));
    expect(split.finish([undefined, undefined])).toEqual(
      failed('envelope.missing-image', '/images/0'),
    );
  });

  it("answers the document's fault, then the page's", () => {
    const envelope = withImages(many(2));
    const { images } = serializeSplitEnvelope(envelope);
    const values = sorted(Object.keys(images)).map((key) => images[key]);
    const [first, second] = sorted(Object.keys(images));
    const finish = (text: string, given: readonly unknown[] = values) => opened(text).finish(given);
    expect(finish(changed({}), [values[0], 1])).toEqual(
      failed('document.invalid-field', `/document/images/${second}`),
    );
    expect(finish(changed({}), [{ ...values[0], width: 0 }, null])).toEqual(
      failed('document.invalid-field', `/document/images/${first}/width`),
    );
    const nowhere = { ...fields(), lastOpenPageId: 'nowhere' };
    expect(
      finish(JSON.stringify({ ...nowhere, document: { ...nowhere.document, pages: [] } })),
    ).toEqual(failed('document.invalid-field', '/document/pages'));
    expect(finish(changed({ lastOpenPageId: 'nowhere' }))).toEqual(
      failed('envelope.unknown-page', '/lastOpenPageId'),
    );
    // A layer whose image the list leaves out.
    const fewer = finish(changed({ images: [first] }), [values[0]]);
    expect(fewer).toMatchObject({ ok: false, code: 'document.invalid-field' });
  });

  it('throws for an array of another length', () => {
    const split = opened(changed({}));
    expect(() => split.finish([])).toThrow();
    expect(() => split.finish([1, 2, 3])).toThrow();
  });
});

describe('V179-A01 and A07 a split text for the whole readers', () => {
  it('is a newer envelope to them, and to the check of main 7329d5b', () => {
    const { text } = serializeSplitEnvelope(withImages(many(1)));
    const newer = failed('envelope.newer-version', '/envelopeVersion');
    expect(parseEnvelope(text)).toEqual(newer);
    expect(newerFormat(text)).toEqual(newer);
    const { envelopeVersion } = JSON.parse(text) as { envelopeVersion: unknown };
    expect(Number.isInteger(envelopeVersion) && (envelopeVersion as number) > 1).toBe(true);
  });

  it('leaves the numbers of the whole text and of the document', () => {
    // The literal is main's revision when this was written; a later format change raises it.
    expect(ENVELOPE_VERSION).toBe(1);
    expect(FORMAT_REVISION).toBeGreaterThanOrEqual(30);
  });
});
