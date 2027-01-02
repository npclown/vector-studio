import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  adjustColor,
  imageAdjustCoefficients,
  SCENE_IMAGE_ADJUST_KEYS,
} from '@vector-studio/contracts';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
} from '@vector-studio/editor-core';
import {
  IMAGE_ADJUST_KEYS,
  parseDocument,
  serializeDocument,
  validateDocument,
  type DocumentV8,
  type Fill,
  type ImageAdjust,
  type ImagePaint,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { composePaint } from '../../packages/editor-core/src/projector.js';
import {
  FORMAT_REVISION,
  REVISION_RULES,
  requiredRevision,
} from '../../packages/model/src/format-revision.js';
import { parseDocumentAt } from '../../packages/model/src/parse.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { entry, makeAsset } from '../support/v32-images.js';
import { ADJUST_KEYS, imagePaint, MIXED, pageDocument, PLACES } from '../support/v134-adjust.js';

// V-134 unit U1 (docs/plans/viz-v134-image-adjustments-contract.md), criteria V134-A01 to A03: the
// field with its format revision, the rule, the commands and the projector. The scene contract and
// the records (K1, K4) are in the V-32 unit tests, the pixels (A04) in
// tests/gpu/v134-image-adjust.spec.ts.

const FIXTURES = path.resolve(import.meta.dirname, '../fixtures');
const values = (text: string): unknown => JSON.parse(text);
const NEWER = { ok: false, code: 'document.newer-version', path: '/formatRevision' };
/** Documents of earlier items as the serializer wrote them, */
const SERIALIZED = [
  'v122/depth-256.json',
  'v122/styled-levels.json',
  'v122/three-levels.json',
  'v37-variants/variants.v8.json',
];
/** and those whose white space the formatter changed. */
const FORMATTED = [
  'v124/sources.json',
  'v125/sources.json',
  'v129/page.json',
  'v131/page.json',
  'v133/page.json',
];

describe('V134-A01 the field in a document (S1 to S3)', () => {
  describe.each(Object.entries(PLACES))('in %s', (_place, make) => {
    /** The document with `adjust` as the raw text of its paint's field. */
    const read = (adjust: unknown) =>
      parseDocument(
        serializeDocument(make(imagePaint({ contrast: 0.5 }))).replace(
          /"adjust": \{[^}]*\}/u,
          () => `"adjust": ${JSON.stringify(adjust)}`,
        ),
      );
    const taken = (adjust: unknown): DocumentV8 => {
      const result = read(adjust);
      if (!result.ok) throw new Error(`${result.code} ${result.path}`);
      return result.document;
    };

    it('is written last with its keys in order, and read back, with revision 10', () => {
      const document = make(
        imagePaint(
          { shadows: -1, exposure: 1, tint: 0.25 },
          { flipX: true, crop: { x: 0, y: 1, zoom: 2 } },
        ),
      );
      expect(requiredRevision(document)).toBe(10);
      const text = serializeDocument(document);
      expect(text).toMatch(/^\{\n {2}"schemaVersion": 8,\n {2}"formatRevision": 10,/u);
      expect(text).toMatch(
        /"zoom": 2\s*\},\s*"adjust": \{\s*"exposure": 1,\s*"tint": 0\.25,\s*"shadows": -1\s*\}\s*\}/u,
      );
      expect(parseDocument(text)).toEqual({ ok: true, document });
      expect(validateDocument(document)).toEqual({ ok: true, document });
      expect(parseDocumentAt(text, 9)).toMatchObject(NEWER);
    });

    it('orders the keys it reads and drops zeros and an empty object', () => {
      const text = serializeDocument(taken({ shadows: 0.5, tint: -0, contrast: 0, exposure: -1 }));
      expect(text).toMatch(/"adjust": \{\s*"exposure": -1,\s*"shadows": 0\.5\s*\}/u);
      const plain = make(imagePaint());
      expect(requiredRevision(plain)).toBe(1);
      for (const adjust of [{}, { exposure: 0 }, { tint: -0, shadows: 0 }]) {
        expect(taken(adjust)).toEqual(plain);
        expect(serializeDocument(taken(adjust))).toBe(serializeDocument(plain));
      }
    });

    it('refuses another key, a value outside the range and another type at its path', () => {
      const refused = (adjust: unknown) => {
        const result = read(adjust);
        return result.ok ? 'ok' : `${result.code} ${result.path?.replace(/^.*\/paint/u, '')}`;
      };
      for (const key of ADJUST_KEYS) {
        for (const value of [1.01, -1.01, '0', null, true]) {
          expect(refused({ [key]: value })).toBe(`document.invalid-field /adjust/${key}`);
        }
        for (const value of [1, -1]) expect(refused({ [key]: value })).toBe('ok');
      }
      expect(refused({ blur: 0 })).toBe('document.invalid-field /adjust/blur');
      for (const value of [null, 1, 'x', []]) {
        expect(refused(value)).toBe('document.invalid-field /adjust');
      }
    });
  });

  it('refuses numbers that are not finite', () => {
    const [make] = Object.values(PLACES);
    const document = JSON.parse(JSON.stringify(make!(imagePaint({ tint: 1 })))) as {
      nodes: { a: { fills: { paint: { adjust: object } }[] } };
    };
    for (const tint of [Number.NaN, Infinity, undefined]) {
      document.nodes.a.fills[0]!.paint.adjust = { tint };
      expect(validateDocument(document)).toMatchObject({
        code: 'document.invalid-field',
        path: '/nodes/a/fills/0/paint/adjust/tint',
      });
    }
  });

  it('is revision 10, and the next one is newer to this build', () => {
    expect(REVISION_RULES.find(({ item }) => item === 'V-134 image adjustments')!.revision).toBe(
      10,
    );
    expect(FORMAT_REVISION).toBeGreaterThanOrEqual(10);
    const next = { ...pageDocument(), formatRevision: FORMAT_REVISION + 1 };
    expect(parseDocument(JSON.stringify(next))).toMatchObject(NEWER);
  });

  it('has the committed page as its document', () => {
    const text = readFileSync(path.join(FIXTURES, 'v134/page.json'), 'utf8');
    expect(values(serializeDocument(pageDocument()))).toEqual(values(text));
    const read = parseDocument(text);
    expect(read.ok && values(serializeDocument(read.document))).toEqual(values(text));
  });

  it('gives no document committed before this revision the new one', () => {
    const earlier = readdirSync(FIXTURES, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.json') && !/^v1(?:34|69|75)/u.test(file))
      .flatMap((file) => {
        const read = parseDocument(readFileSync(path.join(FIXTURES, file), 'utf8'));
        return read.ok ? [read.document] : [];
      });
    expect(earlier.length).toBeGreaterThan(10);
    for (const document of earlier) expect(requiredRevision(document)).toBeLessThan(10);
  });

  it.each(SERIALIZED)('keeps the bytes of %s', (file) => {
    const text = readFileSync(path.join(FIXTURES, file), 'utf8');
    const read = parseDocument(text);
    expect(read.ok && serializeDocument(read.document)).toBe(text);
  });

  it.each(FORMATTED)('keeps the values and key order of %s', (file) => {
    const text = readFileSync(path.join(FIXTURES, file), 'utf8');
    const read = parseDocument(text);
    expect(read.ok && JSON.stringify(values(serializeDocument(read.document)))).toBe(
      JSON.stringify(values(text)),
    );
  });
});

describe('V134-A02 the rule R (section 4)', () => {
  const C = [0.2, 0.4, 0.6] as const;
  const run = (adjust: ImageAdjust, color: readonly [number, number, number] = C) =>
    adjustColor(color, imageAdjustCoefficients(adjust));
  const close = (actual: readonly number[], expected: readonly number[]) => {
    expect(actual).toHaveLength(3);
    expected.forEach((value, index) => expect(actual[index]).toBeCloseTo(value, 8));
  };

  it('gives the seven coefficients of each value alone', () => {
    const none = { slopes: [1, 1, 1], intercept: 0, saturation: 1, low: 0.25, high: 0.75 };
    expect(imageAdjustCoefficients({})).toStrictEqual(none);
    for (const [adjust, changed] of [
      [{ exposure: 1 }, { slopes: [2, 2, 2] }],
      [{ exposure: -1 }, { slopes: [0.5, 0.5, 0.5] }],
      [{ contrast: 1 }, { slopes: [2, 2, 2], intercept: -0.5 }],
      [{ contrast: -1 }, { slopes: [0, 0, 0], intercept: 0.5 }],
      [{ saturation: 1 }, { saturation: 2 }],
      [{ saturation: -1 }, { saturation: 0 }],
      [{ temperature: 1 }, { slopes: [1.25, 1, 0.75] }],
      [{ temperature: -1 }, { slopes: [0.75, 1, 1.25] }],
      [{ tint: 1 }, { slopes: [1, 0.75, 1] }],
      [{ tint: -1 }, { slopes: [1, 1.25, 1] }],
      [{ highlights: 1 }, { high: 0.875 }],
      [{ highlights: -1 }, { high: 0.625 }],
      [{ shadows: 1 }, { low: 0.375 }],
      [{ shadows: -1 }, { low: 0.125 }],
    ] as const) {
      expect(imageAdjustCoefficients(adjust), JSON.stringify(adjust)).toStrictEqual({
        ...none,
        ...changed,
      });
    }
  });

  it.each([
    [{ exposure: 1 }, [0.4, 0.8, 1]],
    [{ exposure: -1 }, [0.1, 0.2, 0.3]],
    [{ contrast: 1 }, [0, 0.3, 0.7]],
    [{ contrast: -1 }, [0.5, 0.5, 0.5]],
    // The luminance of the colour is 0.3718.
    [{ saturation: 1 }, [0.0282, 0.4282, 0.8282]],
    [{ saturation: -1 }, [0.3718, 0.3718, 0.3718]],
    [{ temperature: 1 }, [0.25, 0.4, 0.45]],
    [{ temperature: -1 }, [0.15, 0.4, 0.75]],
    [{ tint: 1 }, [0.2, 0.3, 0.6]],
    [{ tint: -1 }, [0.2, 0.5, 0.6]],
    [{ highlights: 1 }, [0.2, 0.4, 0.65]],
    [{ highlights: -1 }, [0.2, 0.4, 0.55]],
    [{ shadows: 1 }, [0.3, 0.45, 0.6]],
    [{ shadows: -1 }, [0.1, 0.35, 0.6]],
    [MIXED.M1, [0.26543286, 0.45094917, 0.63646548]],
    [MIXED.M2, [0.1725, 0.4375, 0.5125]],
    // Saturation before the curve: the other way round blue would be 0.694.
    [MIXED.M3, [0, 0.27230504, 0.66762207]],
  ] as const)('%o', (adjust, expected) => {
    close(run(adjust), expected);
  });

  it('has one list of keys in the document and in the scene', () => {
    expect(SCENE_IMAGE_ADJUST_KEYS).toEqual(IMAGE_ADJUST_KEYS);
  });

  it('is the identity at 0', () => {
    for (const color of [C, [0, 0.5, 1], [0.25, 0.75, 0.1]] as const) {
      expect(run({}, color)).toEqual(color);
      expect(run({ exposure: 0, highlights: 0 }, color)).toEqual(color);
    }
  });

  it('clamps after the gain and after the saturation', () => {
    // Unclamped, the doubled red would give the grey 0.712.
    close(run({ exposure: 1, saturation: -1 }, [1, 0.2, 0]), [0.499, 0.499, 0.499]);
    close(run({ saturation: 1 }, [1, 0, 0]), [1, 0, 0]);
    // Unclamped, the curve would go on past 0 and 1.
    close(run({ saturation: 1, highlights: 1, shadows: -1 }, [1, 0, 0]), [1, 0, 0]);
  });

  it('always rises', () => {
    for (const adjust of [
      { highlights: 1, shadows: 1 },
      { highlights: -1, shadows: -1 },
    ]) {
      let last = -1;
      for (let step = 0; step <= 64; step += 1) {
        const [value] = run(adjust, [step / 64, step / 64, step / 64]);
        expect(value).toBeGreaterThan(last);
        last = value;
      }
      expect(last).toBe(1);
    }
  });
});

const asset = makeAsset(1, 200, 100);
const other = makeAsset(2, 50, 50);
const frame = { x: 0, y: 0, width: 100, height: 100 };
const editor = (): Editor =>
  createEditor({ ids: createCounterIdSource('n'), textLayout: createFakeTextLayout() });
const doc = (target: Editor) => target.query({ type: 'document' });
const depth = (target: Editor) => target.query({ type: 'history' }).undoDepth;
function ok(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}
const fillsOf = (target: Editor, id: string) =>
  (doc(target).nodes[id] as unknown as { fills: readonly Fill[] }).fills;
const paintOf = (target: Editor, id: string) => fillsOf(target, id).at(-1)!.paint as ImagePaint;
const adjustOf = (target: Editor, id: string) => paintOf(target, id).adjust;

function picture(target: Editor, adjust?: ImageAdjust): string {
  const [id] = ok(target, { type: 'createRectangle', frame });
  ok(target, { type: 'setImageFill', ids: [id!], asset });
  if (adjust !== undefined) ok(target, { type: 'setImagePaint', ids: [id!], adjust });
  return id!;
}

describe('V134-A03 commands (C1, S2)', () => {
  it('merges a patch into each paint in one step, and removes values', () => {
    const target = editor();
    const a = picture(target, { shadows: 0.2, exposure: 0.5 });
    const b = picture(target);
    const plain = paintOf(target, b);
    const before = depth(target);
    const patch = { contrast: -1, exposure: 0, tint: undefined } as unknown as ImageAdjust;
    ok(target, { type: 'setImagePaint', ids: [a, b], adjust: patch });
    expect(depth(target)).toBe(before + 1);
    expect(adjustOf(target, a)).toStrictEqual({ contrast: -1, shadows: 0.2 });
    expect(Object.keys(adjustOf(target, a)!)).toEqual(['contrast', 'shadows']);
    expect(adjustOf(target, b)).toStrictEqual({ contrast: -1 });
    ok(target, { type: 'setImagePaint', ids: [b], adjust: { contrast: 0 } });
    expect(paintOf(target, b)).toStrictEqual(plain);
    ok(target, { type: 'setImagePaint', ids: [a], adjust: null });
    expect('adjust' in paintOf(target, a)).toBe(false);
  });

  it('records no step for a patch that changes nothing', () => {
    const target = editor();
    const id = picture(target, { tint: 0.5 });
    const steps = depth(target);
    ok(target, { type: 'setImagePaint', ids: [id], adjust: { tint: 0.5, shadows: 0 } });
    ok(target, { type: 'setImagePaint', ids: [picture(target)], adjust: null });
    // The second picture took two steps, its adjust none.
    expect(depth(target)).toBe(steps + 2);
  });

  it('refuses an empty patch, another key and a value outside the range', () => {
    const target = editor();
    const id = picture(target, { tint: 0.5 });
    const run = (adjust: unknown) => {
      const before = target.getSnapshot();
      const result = target.execute({ type: 'setImagePaint', ids: [id], adjust } as Command);
      expect(target.getSnapshot()).toBe(before);
      return result.ok ? 'ok' : `${result.code} ${result.path}`;
    };
    for (const adjust of [{}, { tint: undefined }, 1, 'x', []]) {
      expect(run(adjust)).toBe('editor.invalid-command /adjust');
    }
    expect(run(undefined)).toBe('editor.invalid-command /scaleMode');
    expect(run({ exposure: 1.5 })).toBe('editor.invalid-command /adjust/exposure');
    expect(run({ exposure: 1, shadows: -2 })).toBe('editor.invalid-command /adjust/shadows');
    for (const value of [Number.NaN, Infinity, '1', null]) {
      expect(run({ tint: value })).toBe('editor.invalid-command /adjust/tint');
    }
    expect(run({ tint: 1, 'a/b': 1 })).toBe('editor.invalid-command /adjust/a~1b');
  });

  it('reaches the topmost fill only, and an image there', () => {
    const target = editor();
    const id = picture(target, { tint: 0.5 });
    const image = fillsOf(target, id)[0]!;
    ok(target, { type: 'addFill', ids: [id] });
    ok(target, { type: 'setFill', ids: [id], index: 1, patch: { paint: image.paint } });
    ok(target, { type: 'setImagePaint', ids: [id], adjust: { tint: 1 } });
    expect(fillsOf(target, id).map(({ paint }) => (paint as ImagePaint).adjust)).toEqual([
      { tint: 0.5 },
      { tint: 1 },
    ]);
    const [box] = ok(target, { type: 'createRectangle', frame });
    expect(
      target.execute({ type: 'setImagePaint', ids: [box!], adjust: { tint: 1 } }),
    ).toMatchObject({ ok: false, code: 'editor.image-no-target' });
  });

  it('keeps the values through every edit that keeps the paint', () => {
    const target = editor();
    const adjust = MIXED.M2;
    const id = picture(target, adjust);
    ok(target, { type: 'setImagePaint', ids: [id], scaleMode: 'tile', scale: 2 });
    ok(target, { type: 'setImagePaint', ids: [id], scaleMode: 'fill', crop: { zoom: 2 } });
    ok(target, { type: 'flipNodes', ids: [id], axis: 'horizontal' });
    expect(paintOf(target, id)).toMatchObject({ adjust, flipX: true, crop: { zoom: 2 } });
    // A replaced file keeps the flips and the values, not the crop.
    ok(target, { type: 'setImageFill', ids: [id], asset: other });
    expect(paintOf(target, id)).toStrictEqual({
      kind: 'image',
      image: other.key,
      scaleMode: 'fill',
      scale: 1,
      flipX: true,
      adjust,
    });
    const [copy] = ok(target, { type: 'duplicateNodes', ids: [id] });
    expect(adjustOf(target, copy!)).toEqual(adjust);
    const plain = picture(target);
    ok(target, { type: 'setSelection', ids: [id] });
    ok(target, { type: 'copyStyle' });
    ok(target, { type: 'pasteStyle', ids: [plain] });
    expect(adjustOf(target, plain)).toEqual(adjust);
    ok(target, { type: 'copy' });
    const text = target.query({ type: 'clipboard' })!;
    const second = editor();
    const [pasted] = ok(second, { type: 'paste', text });
    expect(adjustOf(second, pasted!)).toEqual(adjust);
  });

  it("goes through a component's instance, its override and a detach", () => {
    const target = editor();
    const id = picture(target, { tint: 0.5 });
    const [symbol] = ok(target, { type: 'createSymbol', ids: [id] });
    const at = { x: 300, y: 0, width: 100, height: 100 };
    const [instance] = ok(target, { type: 'createInstance', symbol: symbol!, frame: at });
    const paints = () =>
      [...target.query({ type: 'exportScene' })!.nodes.values()].flatMap((node) =>
        'fill' in node && node.fill !== null && 'adjust' in node.fill ? [node.fill.adjust] : [],
      );
    expect(paints()).toEqual([{ tint: 0.5 }, { tint: 0.5 }]);
    const inner = Object.values(doc(target).nodes).find((node) => node.type === 'rectangle')!;
    const paint = { ...paintOf(target, inner.id), adjust: MIXED.M1 };
    ok(target, {
      type: 'setInstanceOverride',
      id: instance!,
      node: inner.id,
      props: { fills: [{ paint, visible: true, opacity: 1, blendMode: 'normal' }] },
    });
    expect(paints()).toEqual([{ tint: 0.5 }, MIXED.M1]);
    ok(target, { type: 'detachInstances', ids: [instance!] });
    expect(paints()).toEqual([{ tint: 0.5 }, MIXED.M1]);
    const stored = Object.values(doc(target).nodes).filter((node) => node.type === 'rectangle');
    expect(stored.map((node) => adjustOf(target, node.id))).toContainEqual(MIXED.M1);
  });
});

describe('V134-A03 the projector (K1)', () => {
  const images = { [asset.key]: entry(asset) };

  it('copies the values in every mode, and nothing without them', () => {
    for (const scaleMode of ['fill', 'fit', 'stretch', 'tile'] as const) {
      for (const more of [{}, { flipX: true }, { crop: { x: 0, y: 0, zoom: 2 } }]) {
        const plain = { kind: 'image', image: asset.key, scaleMode, scale: 1, ...more } as const;
        const scene = composePaint(plain, 70, 90, images)!;
        expect('adjust' in scene).toBe(false);
        expect(composePaint({ ...plain, adjust: MIXED.M1 }, 70, 90, images)).toStrictEqual({
          ...scene,
          adjust: MIXED.M1,
        });
      }
    }
  });
});
