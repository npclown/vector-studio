import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  parseDocument,
  serializeDocument,
  validateAnyDocument,
  validateDocument,
  type Color,
  type DocumentV8,
  type Gradient,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { createEditor } from '../../packages/editor-core/src/index.js';
import { paintColorAt } from '../../packages/editor-core/src/eyedropper.js';
import {
  FORMAT_REVISION,
  REVISION_RULES,
  requiredRevision,
} from '../../packages/model/src/format-revision.js';
import { parseDocumentAt } from '../../packages/model/src/parse.js';
import { color, gradient, pageDocument, PLACES } from '../support/v133-gradients.js';

// V-133 unit U1 (docs/plans/viz-v133-angular-diamond-gradients-contract.md), criteria V133-A01 and
// A02: the two kinds in a document with their format revision, and the oracle. The scene and
// renderer part (A03) is in the E23 and V-85 unit tests, the pixels (A04) in
// tests/gpu/v133-gradient-kinds.spec.ts.

const FIXTURES = path.resolve(import.meta.dirname, '../fixtures');
const PAGE_TEXT = readFileSync(path.join(FIXTURES, 'v133/page.json'), 'utf8');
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
const FORMATTED = ['v124/sources.json', 'v125/sources.json', 'v129/page.json', 'v131/page.json'];
const NEW_KINDS = ['angular', 'diamond'] as const;

describe('V133-A01 the kinds in a document (S1, S3)', () => {
  const rule = REVISION_RULES.find(({ item }) => item === 'V-133 gradient kinds')!;

  describe.each(Object.entries(PLACES))('as %s', (_place, make) => {
    it.each(NEW_KINDS)('%s parses, serializes and validates, with revision 9', (kind) => {
      const document = make(gradient(kind));
      expect(requiredRevision(document)).toBe(9);
      const text = serializeDocument(document);
      expect(text).toMatch(/^\{\n {2}"schemaVersion": 8,\n {2}"formatRevision": 9,/u);
      expect(text).toContain(`"kind": "${kind}"`);
      const read = parseDocument(text);
      expect(read).toEqual({ ok: true, document });
      expect(validateDocument(document)).toEqual({ ok: true, document });
      expect(validateAnyDocument(values(text))).toEqual({ ok: true, document });
      expect(parseDocumentAt(text, 8)).toMatchObject(NEWER);
    });

    it('takes a radial one without a stamp, and refuses an unknown kind', () => {
      const document = make(gradient('radial'));
      expect(requiredRevision(document)).toBe(1);
      const text = serializeDocument(document);
      expect(text).not.toContain('formatRevision');
      expect(text.split('"kind": "radial"')).toHaveLength(2);
      const conic = text.replace('"kind": "radial"', '"kind": "conic"');
      const read = parseDocument(conic);
      expect(read).toMatchObject({ ok: false, code: 'document.invalid-field' });
      expect(!read.ok && read.path?.endsWith('/kind')).toBe(true);
    });
  });

  it('is revision 9, and the next one is newer to this build', () => {
    expect(rule.revision).toBe(9);
    expect(FORMAT_REVISION).toBeGreaterThanOrEqual(9);
    const next = { ...pageDocument(), formatRevision: FORMAT_REVISION + 1 };
    expect(parseDocument(JSON.stringify(next))).toMatchObject(NEWER);
  });

  it('has the committed page as its document', () => {
    expect(values(serializeDocument(pageDocument()))).toEqual(values(PAGE_TEXT));
    const read = parseDocument(PAGE_TEXT);
    expect(read.ok && values(serializeDocument(read.document))).toEqual(values(PAGE_TEXT));
  });

  it('gives no document committed before this revision the new one', () => {
    const earlier = readdirSync(FIXTURES, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.json') && !/^v1(?:3[34]|69|75)/u.test(file))
      .flatMap((file) => {
        const read = parseDocument(readFileSync(path.join(FIXTURES, file), 'utf8'));
        return read.ok ? [read.document] : [];
      });
    expect(earlier.length).toBeGreaterThan(10);
    for (const document of earlier) expect(requiredRevision(document)).toBeLessThan(9);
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

  it('comes from the commands that take a gradient', () => {
    let count = 0;
    const editor = createEditor({ ids: () => `n${++count}` });
    const run = (command: Parameters<typeof editor.execute>[0]) => {
      const result = editor.execute(command);
      if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
      return result.ids[0]!;
    };
    const document = (): DocumentV8 => editor.query({ type: 'document' });
    const angular = gradient('angular');
    const id = run({
      type: 'createRectangle',
      frame: { x: 0, y: 0, width: 100, height: 100 },
      fill: angular,
      stroke: null,
    });
    expect(document().nodes[id]).toMatchObject({ fills: [{ paint: angular }] });
    const diamond = gradient('diamond', { spread: 'reflect' });
    run({ type: 'setStyle', ids: [id], style: { fill: diamond, stroke: { color: angular } } });
    expect(document().nodes[id]).toMatchObject({
      fills: [{ paint: diamond }],
      stroke: { color: angular },
    });
    editor.execute({ type: 'undo' });
    expect(document().nodes[id]).toMatchObject({ fills: [{ paint: angular }], stroke: null });
  });
});

describe('V133-A02 the oracle (S2, R1)', () => {
  const RED = color(1, 0, 0);
  const BLUE = color(0, 0, 1);
  const close = (actual: Color, expected: Color) => {
    for (const lane of ['r', 'g', 'b', 'a'] as const) {
      expect(actual[lane]).toBeCloseTo(expected[lane], 9);
    }
  };
  /** The red to blue ramp at `t`. */
  const ramp = (t: number) => color(1 - t, 0, t);
  /** Of the ramp's paint at a point given in gradient space. */
  const at = (paint: Gradient, x: number, y: number) => {
    const [a, b, c, d, e, f] = paint.transform;
    return paintColorAt(paint, { x: a * x + c * y + e, y: b * x + d * y + f });
  };

  it('angular: the clockwise angle in turns, whatever the distance', () => {
    const paint = gradient('angular');
    const unit = (x: number, y: number) => paintColorAt(paint, { x, y });
    // The unit box has y down: right, below, left and above the centre, then each quarter.
    close(unit(1, 0.5), ramp(0));
    close(unit(0.5, 1), ramp(0.25));
    close(unit(0, 0.5), ramp(0.5));
    close(unit(0.5, 0), ramp(0.75));
    close(unit(0.6, 0.6), ramp(0.125));
    close(unit(0.1, 0.9), ramp(0.375));
    close(unit(0.3, 0.3), ramp(0.625));
    close(unit(0.9, 0.1), ramp(0.875));
    close(unit(0.75, 0.5 + 0.25 * Math.tan(Math.PI / 6)), ramp(1 / 12));
  });

  it('angular: the first colour on the seam and at the centre, a jump across it', () => {
    const paint = gradient('angular');
    const identity: Gradient = { ...paint, transform: [1, 0, 0, 1, 0, 0] };
    close(paintColorAt(identity, { x: 1, y: 1e-12 }), RED);
    close(paintColorAt(identity, { x: 1, y: -1e-12 }), BLUE);
    // The angle rounds to a whole turn, which is 0.
    close(paintColorAt(identity, { x: 1, y: -1e-300 }), RED);
    for (const [x, y] of [
      [0, 0],
      [-0, 0],
      [0, -0],
      [-0, -0],
      [1, -0],
    ] as const) {
      expect(paintColorAt(identity, { x, y })).toEqual(RED);
    }
    close(paintColorAt(identity, { x: -1, y: -0 }), ramp(0.5));
    // Stops away from the ends: a flat part on each side of the seam.
    const inner = {
      ...identity,
      stops: [
        { offset: 0.1, color: RED },
        { offset: 0.9, color: BLUE },
      ],
    };
    close(paintColorAt(inner, { x: 1, y: 0.1 }), RED);
    close(paintColorAt(inner, { x: 1, y: -0.1 }), BLUE);
  });

  it('angular: counter-clockwise under a mirrored transform, and along a sheared one', () => {
    const mirrored = gradient('angular', { transform: [0.5, 0, 0, -0.5, 0.5, 0.5] });
    close(paintColorAt(mirrored, { x: 0.5, y: 0 }), ramp(0.25));
    close(paintColorAt(mirrored, { x: 0.5, y: 1 }), ramp(0.75));
    const sheared = gradient('angular', { transform: [0.4, 0.1, 0.2, 0.3, 0.5, 0.4] });
    // The seam runs through T(1, 0), a quarter turn through T(0, 1).
    close(paintColorAt(sheared, { x: 0.5 + 0.2, y: 0.4 + 0.3 }), ramp(0.25));
    close(at(sheared, 0.2, 0.2), ramp(0.125));
    close(at(sheared, -0.3, -0.3), ramp(0.625));
  });

  it('angular: every spread gives one colour', () => {
    for (const [x, y] of [
      [0.9, 0.7],
      [0.2, 0.8],
      [0.4, 0.1],
      [3, 0.4],
    ] as const) {
      const [pad, reflect, repeat] = (['pad', 'reflect', 'repeat'] as const).map((spread) =>
        paintColorAt(gradient('angular', { spread }), { x, y }),
      );
      expect(reflect).toEqual(pad);
      expect(repeat).toEqual(pad);
    }
  });

  it('diamond: |x| + |y|, in each quarter, on the axes and at the centre', () => {
    const paint = gradient('diamond');
    close(paintColorAt(paint, { x: 0.5, y: 0.5 }), RED);
    for (const [x, y] of [
      [1, 0.5],
      [0.5, 1],
      [0, 0.5],
      [0.5, 0],
      [0.75, 0.75],
      [0.25, 0.75],
      [0.25, 0.25],
      [0.75, 0.25],
    ] as const) {
      close(paintColorAt(paint, { x, y }), BLUE);
    }
    for (const [x, y] of [
      [0.25, 0],
      [0, -0.25],
      [0.1, 0.15],
      [-0.1, 0.15],
      [-0.1, -0.15],
      [0.1, -0.15],
    ] as const) {
      close(at(paint, x, y), ramp(0.25));
      for (const transform of [
        [0.5, 0, 0, -0.5, 0.5, 0.5],
        [0.4, 0.1, 0.2, 0.3, 0.5, 0.4],
      ] as const) {
        close(at({ ...paint, transform }, x, y), ramp(0.25));
      }
    }
  });

  it('diamond: each spread outside the first diamond', () => {
    const outside = (spread: Gradient['spread']) => at(gradient('diamond', { spread }), 0.75, -0.5);
    close(outside('pad'), BLUE);
    close(outside('repeat'), ramp(0.25));
    close(outside('reflect'), ramp(0.75));
  });

  it('one stop, and two stops at one offset', () => {
    for (const kind of NEW_KINDS) {
      const one = gradient(kind, { stops: [{ offset: 0.5, color: BLUE }] });
      expect(at(one, 0.1, 0.1)).toEqual(BLUE);
      expect(at(one, 0.9, -0.1)).toEqual(BLUE);
      const hard = gradient(kind, {
        stops: [
          { offset: 0.25, color: RED },
          { offset: 0.25, color: BLUE },
        ],
      });
      // Before, on and after t = 0.25 for both kinds.
      expect(at(hard, 0.125, 0.1)).toEqual(RED);
      expect(at(hard, 0, 0.25)).toEqual(BLUE);
      expect(at(hard, -0.1, 0.25)).toEqual(BLUE);
    }
  });
});
