import type { DocumentV8 } from '@vector-studio/model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildCss } from '../../packages/editor-core/src/export-css.js';
import { buildExportScene, exportSceneToSvg } from '../../packages/editor-core/src/export.js';
import type { Editor } from '../../packages/editor-core/src/index.js';
import { exportPdf } from '../../packages/react/src/export-pdf.js';
import { pageHasSettings, settingLayers } from '../../packages/ui/src/export-model.js';
import { mulberry32 } from '../support/boolean-oracle.js';
import { box, fill, shadow, stroke } from '../support/v129-documents.js';
import { newResults } from '../support/v129-oracle.js';
import { documentWith, frame, rect, RED } from '../support/v153-colours.js';
import { randomDocument } from '../support/v155-random-documents.js';
import {
  customOf,
  expansionsOf,
  intoSections,
  layoutOf,
  oracle,
  placesDocument,
  section,
  sectionsOf,
} from '../support/v174-sections.js';

// V-174 contract (docs/plans/viz-v174-sections-contract.md), unit U1, criterion A07: exports of a
// document with sections are those of the oracle's tree (X1, X2), and export settings on and in a
// section are found (X3). The PNG half is `tests/v30-export/v174-sections.spec.ts`.

const PAGE = 'page-1';
const source = (document: DocumentV8) => ({
  ...{ document, pageId: PAGE, custom: customOf, expansions: expansionsOf(), layout: layoutOf },
  results: newResults(),
});
const sceneOf = (document: DocumentV8, ids?: readonly string[]) =>
  buildExportScene(source(document), ids);
const svg = (document: DocumentV8, ids?: readonly string[]) => {
  const scene = sceneOf(document, ids);
  return scene === null ? null : exportSceneToSvg(scene);
};
const pdf = async (document: DocumentV8, ids?: readonly string[]) => {
  const scene = sceneOf(document, ids);
  const blob = await exportPdf({ query: () => scene } as unknown as Editor);
  return blob === null ? null : Buffer.from(await blob.arrayBuffer());
};
/** The whole page, a frame inside a section, a section by itself, and one in a section. */
const WHAT: readonly (readonly [string, readonly string[] | undefined])[] = [
  ['the page', undefined],
  ['a frame inside a section', ['card']],
  ['a section', ['outer']],
  ['a section in a section', ['inner']],
  ['a section and a layer', ['free', 'inner']],
];

/** The PDF writer asks for a canvas that can filter; nothing here is painted on it. */
class Canvas {
  getContext() {
    const get = (_of: object, name: string) => (name === 'filter' ? 'none' : () => undefined);
    return new Proxy({}, { get, set: () => true });
  }
}
beforeEach(() => vi.stubGlobal('OffscreenCanvas', Canvas));
afterEach(() => vi.unstubAllGlobals());

describe('V174-A07 SVG and PDF (X1, X2)', () => {
  const document = placesDocument({
    outer: { moreStrokes: [stroke(8, { align: 'inside', dash: { pattern: [6, 3], phase: 0 } })] },
    inner: { stroke: stroke(3, { align: 'outside' }) },
  });

  it.each(WHAT)('%s is that of the oracle', async (_name, ids) => {
    const drawn = svg(document, ids);
    expect(drawn).toContain('<svg');
    expect(drawn).toBe(svg(oracle(document), ids));
    const written = await pdf(document, ids);
    expect(written!.length).toBeGreaterThan(500);
    expect(written!.equals((await pdf(oracle(document), ids))!)).toBe(true);
  });

  it('a section by itself has the box of what it draws', () => {
    // 300 less half the stroke of 4, to the ellipse that hangs out to 740.
    expect(sceneOf(document, ['outer'])!.bounds).toEqual(box(298, 198, 442, 304).frame);
  });

  it('random documents with effects and texts give the same scene and SVG', () => {
    const plain = (value: unknown): unknown => (value === null ? null : structuredClone(value));
    let alone = 0;
    for (let at = 0; at < 60; at += 1) {
      const next = mulberry32(174_800 + at);
      const random = intoSections(randomDocument(next), next);
      const tree = oracle(random);
      const wholes = [
        undefined,
        ...sectionsOf(random)
          .slice(0, 3)
          .map(({ id }) => [id]),
      ];
      for (const ids of wholes) {
        expect(plain(sceneOf(random, ids)), `case ${at} ${ids?.join()}`).toEqual(
          plain(sceneOf(tree, ids)),
        );
        expect(svg(random, ids), `case ${at} ${ids?.join()}`).toBe(svg(tree, ids));
        if (ids !== undefined && sceneOf(random, ids) !== null) alone += 1;
      }
    }
    expect(alone).toBeGreaterThan(50);
  }, 30_000);
});

describe('V174-A07 CSS (X2)', () => {
  const inside = () => ({
    dot: rect(RED, { ...box(10, 20, 30, 40), effects: [shadow()] }),
    card: frame({ low: rect() }, { ...box(60, 20, 30, 40), fills: [fill(1)] }),
  });
  const more = {
    ...box(40, 50, 120, 90),
    fills: [fill(0.4), fill(0.8, { opacity: 0.5 })],
    stroke: stroke(3, { align: 'inside' }),
  };

  it('of a section is that of an open frame with its box, paints and children', () => {
    const css = (document: DocumentV8, ids: readonly string[]) => buildCss(source(document), ids)!;
    const area = documentWith({ area: section(inside(), more) });
    const framed = documentWith({ area: frame(inside(), { ...more, clipContent: false }) });
    for (const ids of [['area'], ['area', 'card'], ['card'], ['area', 'dot', 'card', 'low']]) {
      const written = css(area, ids);
      expect(written.text).toContain('width');
      expect(written, ids.join()).toEqual(css(framed, ids));
    }
  });
});

describe('V174-A07 export settings (X3)', () => {
  const rows = { exportSettings: [{ format: 'svg' }] };

  it('on a section and on a layer inside one are found by both buttons', () => {
    const document = placesDocument({ inner: rows, leaf: rows, inside: rows });
    expect(settingLayers(document, PAGE)).toHaveLength(3);
    expect(new Set(settingLayers(document, PAGE))).toEqual(new Set(['inner', 'leaf', 'inside']));
    expect(settingLayers(document, PAGE, ['inner'])).toEqual(['inner']);
    for (const id of ['outer', 'leaf', 'inside']) {
      expect(pageHasSettings(placesDocument({ [id]: rows }), PAGE), id).toBe(true);
    }
    expect(pageHasSettings(placesDocument(), PAGE)).toBe(false);
  });

  it('are found in the order of the oracle', () => {
    const document = placesDocument({ outer: rows, inner: rows, leaf: rows, free: rows });
    expect(settingLayers(document, PAGE)).toEqual(settingLayers(oracle(document), PAGE));
  });
});
