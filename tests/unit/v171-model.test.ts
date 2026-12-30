import {
  FORMAT_REVISION,
  MAX_PREFERRED_VALUES,
  parseDocument,
  serializeDocument,
  validateDocument,
  type DocumentV8,
} from '@vector-studio/model';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildExportScene,
  exportSceneToSvg,
  type ExportSource,
} from '../../packages/editor-core/src/export.js';
import { ExpansionCache } from '../../packages/editor-core/src/expansion.js';
import { hitsAt } from '../../packages/editor-core/src/hit-test.js';
import type { Editor } from '../../packages/editor-core/src/index.js';
import { projectPage } from '../../packages/editor-core/src/projector.js';
import { visualBounds } from '../../packages/editor-core/src/visual-bounds.js';
import { REVISION_RULES, requiredRevision } from '../../packages/model/src/format-revision.js';
import { parseDocumentAt } from '../../packages/model/src/parse.js';
import { exportPdf } from '../../packages/react/src/export-pdf.js';
import { build, editorOn, fixtureText, instance, symbol } from '../support/v122-nested.js';
import { property } from '../support/v122-properties.js';

// V-171 contract (docs/plans/viz-v171-exposed-properties-preferred-values-contract.md), unit U1:
// the format of `exposed` and `preferred` (A01), its revision (A02), and that nothing drawn reads
// either key (A03).

type Loose = Record<string, unknown>;
type Spec = Parameters<typeof symbol>[0][string];
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const docOf = (page: Record<string, Spec>) => copy(build(page));
const swap = (preferred?: unknown, type = 'instanceSwap') => ({
  ...property('s', 'Kind', type),
  ...(preferred === undefined ? {} : { preferred }),
});
/** An icon, and a button with an icon in it and a swap property. */
const button = (ico: object = {}, properties: unknown[] = [swap()]) => ({
  icon: symbol({ dot: {} }),
  button: symbol(
    { ico: instance('icon', { propertyRefs: { symbol: 's' }, ...ico }) },
    { properties },
  ),
  one: instance('button', { properties: { s: { symbol: 'icon' } } }),
});
const refusal = (document: unknown) => {
  const result = validateDocument(document);
  return result.ok ? null : [result.code, result.path];
};
const invalid = (path: string) => ['document.invalid-field', path];

describe('V171-A01 the keys `exposed` and `preferred`', () => {
  it('round-trip, each in its place', () => {
    const document = docOf(
      button({ properties: { zz: true }, exposed: true }, [
        property('b', 'On'),
        swap(['icon', 'gone', 'dot', 'button']),
      ]),
    );
    const read = validateDocument(document);
    if (!read.ok) throw new Error(`${read.code} ${read.path}`);
    const written = serializeDocument(read.document);
    const { nodes } = JSON.parse(written) as DocumentV8;
    expect(Object.keys(nodes.ico!).slice(-2)).toEqual(['properties', 'exposed']);
    const { properties } = nodes.button as unknown as { properties: object[] };
    expect(properties[0]).toEqual(property('b', 'On'));
    expect(Object.keys(properties[1]!)).toEqual(['id', 'name', 'type', 'preferred']);
    expect(properties[1]).toEqual(swap(['icon', 'gone', 'dot', 'button']));
    const again = parseDocument(written);
    expect(again.ok && again.document).toEqual(read.document);
    expect(again.ok && serializeDocument(again.document)).toBe(written);
  });

  it('refuses every other value of `exposed`, and the key outside a component', () => {
    for (const value of [false, 1, 0, null, 'true', {}, []]) {
      expect(refusal(docOf(button({ exposed: value }))), JSON.stringify(value)).toEqual(
        invalid('/nodes/ico/exposed'),
      );
    }
    const page = docOf(button());
    const put = (id: string) => {
      const next = copy(page);
      (next.nodes[id] as unknown as Loose).exposed = true;
      return refusal(next);
    };
    expect(put('ico')).toBeNull();
    for (const id of ['one', 'button', 'dot']) {
      expect(put(id), id).toEqual(invalid(`/nodes/${id}/exposed`));
    }
    const framed = docOf({
      ...button(),
      f: { type: 'frame', exposed: true, children: { inner: instance('button') } },
    });
    expect(refusal(framed)).toEqual(invalid('/nodes/f/exposed'));
    const inner = docOf({
      ...button(),
      f: { type: 'frame', children: { inner: instance('button', { exposed: true }) } },
    });
    expect(refusal(inner)).toEqual(invalid('/nodes/inner/exposed'));
  });

  it('refuses a bad list at its place', () => {
    const listed = (preferred: unknown, type?: string) =>
      refusal(docOf(button({}, [property('b', 'On'), swap(preferred, type)])));
    const at = '/nodes/button/properties/1/preferred';
    const many = (count: number) => Array.from({ length: count }, (_, i) => `c${i}`);
    expect(MAX_PREFERRED_VALUES).toBe(64);
    expect(listed(many(64))).toBeNull();
    for (const value of [[], many(65), null, 'icon', {}, true]) {
      expect(listed(value), JSON.stringify(value).slice(0, 20)).toEqual(invalid(at));
    }
    expect(listed(['icon', 3])).toEqual(invalid(`${at}/1`));
    expect(listed(['icon', ''])).toEqual(invalid(`${at}/1`));
    expect(listed(['icon', 'x', 'icon'])).toEqual(invalid(`${at}/2`));
    expect(listed(['icon'], 'text')).toEqual(invalid(at));
    expect(listed(['icon'], 'boolean')).toEqual(invalid(at));
  });

  it('takes the list on a set, and entries that name no component', () => {
    const page = docOf({
      icon: symbol({}),
      set: {
        type: 'symbolSet',
        properties: [swap(['small', 'gone', 'rect', 'icon', 'set'])],
        children: { small: symbol({}, { variant: { Size: 'S' } }) },
      },
      rect: {},
    });
    expect(refusal(page)).toBeNull();
  });

  it('`exposed` is an unknown key of an older schema version', () => {
    const old = (more: object) =>
      JSON.stringify({
        ...{ schemaVersion: 7, id: 'old' },
        pages: [{ id: 'p', name: 'P', children: ['icon', 'one'] }],
        nodes: Object.fromEntries(
          Object.entries({
            icon: { type: 'symbol', children: [], fill: null, stroke: null },
            one: { type: 'instance', symbol: 'icon', textOverrides: {}, ...more },
          }).map(([id, fields]) => [
            id,
            {
              ...{ id, name: id, parent: 'p', rotation: 0, opacity: 1, visible: true },
              frame: { x: 0, y: 0, width: 10, height: 10 },
              constraints: { horizontal: 'start', vertical: 'start' },
              ...{ effects: [], ...fields },
            },
          ]),
        ),
      });
    expect(parseDocument(old({})).ok).toBe(true);
    expect(parseDocument(old({ exposed: true }))).toMatchObject({
      ...{ ok: false, code: 'document.invalid-field', path: '/nodes/one/exposed' },
    });
  });

  it('a fragment holds `exposed` inside a copied or carried component only', () => {
    const editor = editorOn(docOf(button({ exposed: true })));
    const fragmentOf = (ids: string[]) => {
      editor.execute({ type: 'copy', ids });
      return editor.query({ type: 'clipboard' })!;
    };
    const changed = (fragment: string, change: (body: Loose) => void) => {
      const [marker, body] = fragment.split('\n') as [string, string];
      const value = JSON.parse(body) as Loose;
      change(value);
      return `${marker}\n${JSON.stringify(value)}`;
    };
    const paste = (text: string) => {
      const target = editorOn(build({}));
      return { result: target.execute({ type: 'paste', text }), target };
    };
    for (const ids of [['one'], ['icon', 'button']]) {
      const text = fragmentOf(ids);
      expect(text).toContain('"exposed":true');
      expect(paste(text).result.ok).toBe(true);
    }
    const loose = fragmentOf(['one']);
    const outside = changed(loose, ({ nodes }) => {
      ((nodes as Loose).one as Loose).exposed = true;
    });
    expect(paste(outside).result).toEqual({
      ...{ ok: false, code: 'document.invalid-field', path: '/nodes/one/exposed' },
    });
    const older = changed(fragmentOf(['icon', 'button']), (body) => {
      body.schemaVersion = 7;
      const { nodes } = body as { nodes: Record<string, Loose> };
      for (const node of Object.values(nodes)) {
        node.fill = null;
        for (const key of ['fills', 'blendMode', 'properties', 'propertyRefs']) delete node[key];
        if (node.type === 'instance') delete node.fill;
      }
    });
    expect(paste(older).result).toEqual({
      ...{ ok: false, code: 'document.invalid-field', path: '/nodes/ico/exposed' },
    });
  });

  it.each(['three-levels.json', 'styled-levels.json'])('%s is written as before', (name) => {
    const text = fixtureText(name);
    const read = parseDocument(text);
    expect(read.ok && serializeDocument(read.document)).toBe(
      serializeDocument(JSON.parse(text) as DocumentV8),
    );
    expect(read.ok && serializeDocument(read.document)).not.toMatch(/exposed|preferred/u);
  });
});

describe('V171-A02 the format revision', () => {
  const rule = REVISION_RULES.find(({ item }) => item.startsWith('V-171'))!;
  const exposed = docOf(button({ exposed: true }));
  const preferred = docOf(button({}, [swap(['icon'])]));
  const inSet = docOf({
    set: {
      type: 'symbolSet',
      properties: [swap(['set'])],
      children: { small: symbol({}, { variant: { Size: 'S' } }) },
    },
  });

  it('is 27 with either key, and what it was without', () => {
    expect(rule.revision).toBe(27);
    expect(FORMAT_REVISION).toBeGreaterThanOrEqual(27);
    for (const document of [exposed, preferred, inSet]) {
      const written = serializeDocument(document);
      expect(JSON.parse(written)).toMatchObject({ formatRevision: 27 });
      expect(parseDocument(written).ok).toBe(true);
      expect(parseDocumentAt(written, 26)).toMatchObject({
        ...{ ok: false, code: 'document.newer-version' },
      });
      // The clipboard's holder has no pages.
      expect(requiredRevision({ ...document, pages: [] })).toBe(27);
    }
    expect(JSON.parse(serializeDocument(docOf(button())))).toMatchObject({ formatRevision: 4 });
    const newer = JSON.stringify({ ...exposed, formatRevision: FORMAT_REVISION + 1 });
    expect(parseDocument(newer)).toMatchObject({ ok: false, code: 'document.newer-version' });
  });
});

describe('V171-A03 nothing drawn reads the keys', () => {
  afterEach(() => vi.unstubAllGlobals());
  const plain = JSON.parse(fixtureText('three-levels.json')) as DocumentV8;
  (plain.nodes.button as unknown as Loose).properties = [swap()];
  const keyed = copy(plain);
  (keyed.nodes.button as unknown as Loose).properties = [swap(['icon', 'card', 'gone'])];
  for (const id of ['card-button', 'button-icon', 'button-badge']) {
    (keyed.nodes[id] as unknown as Loose).exposed = true;
  }
  const PAGE = 'page-1';
  const none = () => null;
  const sceneOf = (document: DocumentV8) =>
    buildExportScene(
      {
        ...{ document, pageId: PAGE, custom: none },
        ...{ expansions: new ExpansionCache(), layout: undefined },
      } satisfies ExportSource,
      undefined,
    )!;

  it('the scene, the hits, the bounds and the exports are equal', async () => {
    expect(refusal(keyed)).toBeNull();
    expect(serializeDocument(keyed)).not.toBe(serializeDocument(plain));
    const project = (document: DocumentV8) => projectPage(document, PAGE, none);
    expect([...project(keyed).nodes]).toEqual([...project(plain).nodes]);
    let hits = 0;
    for (let x = 0; x < 700; x += 23) {
      for (let y = 0; y < 500; y += 23) {
        const found = hitsAt(plain, PAGE, { x, y }, 1, none);
        hits += found.length;
        expect(hitsAt(keyed, PAGE, { x, y }, 1, none)).toEqual(found);
      }
    }
    expect(hits).toBeGreaterThan(20);
    for (const id of Object.keys(plain.nodes)) {
      expect(visualBounds(keyed, keyed.nodes[id]!), id).toEqual(
        visualBounds(plain, plain.nodes[id]!),
      );
    }
    expect(exportSceneToSvg(sceneOf(keyed))).toBe(exportSceneToSvg(sceneOf(plain)));
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        getContext() {
          return new Proxy({ filter: 'none' }, { get: () => () => undefined, set: () => true });
        }
      },
    );
    const pdf = async (document: DocumentV8) => {
      const scene = sceneOf(document);
      const blob = await exportPdf({ query: () => scene } as unknown as Editor);
      return Buffer.from(await blob!.arrayBuffer()).toString('latin1');
    };
    expect(await pdf(keyed)).toBe(await pdf(plain));
  });
});
