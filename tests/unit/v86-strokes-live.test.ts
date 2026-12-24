import {
  createCounterIdSource,
  createEditor,
  type Command,
  type DocumentV8,
  type Fill,
  type Stroke,
} from '@vector-studio/editor-core';
import { parseDocument, serializeDocument } from '@vector-studio/model';
import { expect, it } from 'vitest';
import { RecordingRenderer } from '../support/p5-recording-renderer.js';

// V-86 contract (docs/plans/viz-v86-multiple-strokes-contract.md), V86-A02: after any sequence of
// edits, the scene that changes built up is the scene that the document alone gives, although a
// layer turns into a container and back as it gains and loses strokes (R1). Every document also
// survives serializing.

// Eight tests of four seeds each: a slow machine needs seconds for all of them.
const FIRST_SEEDS = [1, 6, 11, 16, 21, 26, 31, 36];
const SEEDS = 4;
const STEPS = 25;
const OPTIONS = { projectBlend: true, projectEffects: 'v1', projectImages: true } as const;

function random(seed: number): () => number {
  let state = (seed * 2_654_435_761) >>> 0 || 1;
  return () => {
    state = (state ^ (state << 13)) >>> 0;
    state ^= state >>> 17;
    state = (state ^ (state << 5)) >>> 0;
    return state / 2 ** 32;
  };
}

const renderer = () =>
  new RecordingRenderer('supported', {
    effects: 'v1',
    blend: 'v0',
    dashes: 'supported',
    groupOpacity: 'supported',
    paints: 'image',
  });
const sceneOf = ({ mirror }: RecordingRenderer) => {
  const scene = mirror.readRetainedScene()!;
  return { root: scene.rootOrder, nodes: new Map(scene.nodes.map((node) => [node.id, node])) };
};

it.each(FIRST_SEEDS)('V86-A02 keeps a live scene equal to a fresh one, seeds from %i', (first) => {
  let several = 0;
  for (let seed = first; seed < first + SEEDS; seed += 1) {
    const next = random(seed);
    const pick = <T>(values: readonly T[]): T => values[Math.floor(next() * values.length)]!;
    const editor = createEditor({ ids: createCounterIdSource('n'), ...OPTIONS });
    const live = renderer();
    editor.attachRenderer(live);
    /** Runs a command, which the random document may refuse; returns its first id. */
    const run = (command: Command): string => {
      const result = editor.execute(command);
      return result.ok ? (result.ids[0] ?? '') : '';
    };
    const colour = () => ({ r: next(), g: 0, b: 0, a: 1 });
    const stroke = (): Stroke => ({
      color: colour(),
      width: pick([0, 3, 4, 10]),
      cap: pick(['butt', 'square']),
      join: pick(['round', 'miter']),
      miterLimit: 4,
      dash: next() < 0.2 ? { pattern: [3, 2], phase: 0 } : null,
      ...(next() < 0.4 ? { align: pick(['inside', 'outside']) } : {}),
    });
    const strokes = (least = 0): Stroke[] =>
      Array.from({ length: least + Math.floor(next() * 4) }, stroke);
    const fills = (): Fill[] =>
      Array.from({ length: Math.floor(next() * 4) }, () => ({
        paint: colour(),
        visible: next() > 0.2,
        opacity: pick([1, 0.5]),
        blendMode: pick(['normal', 'multiply']),
      }));
    const frame = (x: number, y: number, width: number, height: number, parent?: string) =>
      run({
        type: 'createFrame',
        frame: { x, y, width, height },
        fill: colour(),
        stroke: stroke(),
        ...(parent === undefined ? {} : { parent }),
      });
    const outer = frame(0, 0, 80, 60);
    const inner = frame(5, 5, 40, 30, outer);
    const small = { width: 9, height: 9 };
    run({
      type: 'createRectangle',
      frame: { x: 7, y: 7, ...small },
      parent: inner,
      stroke: stroke(),
    });
    const source = frame(200, 0, 80, 60);
    run({
      type: 'createEllipse',
      frame: { x: 210, y: 7, ...small },
      parent: source,
      stroke: stroke(),
    });
    run({
      type: 'createLine',
      start: { x: 210, y: 30 },
      end: { x: 260, y: 40 },
      parent: source,
      endArrow: 'triangle',
    });
    const symbol = run({ type: 'createSymbol', ids: [source] });
    const placed = { x: 300, y: 0, width: 80, height: 60 };
    const instance = run({ type: 'createInstance', symbol, frame: placed });
    run({ type: 'createInstance', symbol, parent: inner, frame: { ...placed, x: 10, y: 10 } });

    const edits: ((id: string, document: DocumentV8) => Command)[] = [
      (id) => ({ type: 'setStyle', ids: [id], style: { strokes: strokes() } }),
      (id) => ({ type: 'addStroke', ids: [id] }),
      (id) => ({
        type: 'setStroke',
        ids: [id],
        index: pick([0, 1]),
        patch: { width: pick([0, 6]), align: pick(['center', 'inside', 'outside']) },
      }),
      (id) => ({ type: 'removeStroke', ids: [id], index: pick([0, 1]) }),
      (id) => ({ type: 'moveStroke', ids: [id], from: 0, to: 1 }),
      (id) => ({ type: 'setStyle', ids: [id], style: { fills: fills() } }),
      (id) => ({
        type: 'setFrames',
        frames: [
          {
            id,
            frame: {
              x: next() * 100,
              y: next() * 100,
              width: pick([1, 20, 50]),
              height: pick([1, 20, 50]),
            },
          },
        ],
      }),
      (id) => ({
        type: 'setNodeProps',
        id,
        props: { opacity: pick([1, 0.5]), visible: next() > 0.2 },
      }),
      (id) => ({
        type: 'moveNodes',
        ids: [id],
        parent: pick([outer, inner, symbol]),
        index: 0,
      }),
      (id) => ({ type: 'groupNodes', ids: [id], kind: 'group' }),
      () => ({ type: pick(['undo', 'undo', 'redo']) }),
      (_, { nodes }) => {
        const node = nodes[symbol];
        const children = node !== undefined && 'children' in node ? node.children : [];
        return {
          type: 'setInstanceOverride',
          id: instance,
          node: pick([symbol, ...children]),
          props: pick([
            { stroke: pick([stroke(), null]) },
            { moreStrokes: strokes() },
            { stroke: stroke(), moreStrokes: strokes() },
          ]),
        };
      },
      (id) => ({ type: 'setStyle', ids: [id], style: { blendMode: pick(['multiply', 'normal']) } }),
      (id) => ({ type: 'addEffect', ids: [id], kind: pick(['dropShadow', 'backgroundBlur']) }),
    ];
    for (let step = 0; step < STEPS; step += 1) {
      const document = editor.query({ type: 'document' });
      run(pick(edits)(pick(Object.keys(document.nodes)), document));

      const edited = editor.query({ type: 'document' });
      const again = createEditor({ ids: createCounterIdSource('z'), ...OPTIONS });
      expect(again.execute({ type: 'loadDocument', document: edited }).ok).toBe(true);
      const fresh = renderer();
      again.attachRenderer(fresh);
      const scene = sceneOf(live);
      expect(scene, `seed ${seed}, step ${step}`).toEqual(sceneOf(fresh));
      for (const id of scene.nodes.keys()) if (/\0(stroke|border)1$/u.test(id)) several += 1;
      const text = serializeDocument(edited);
      const parsed = parseDocument(text);
      if (!parsed.ok) throw new Error(parsed.code);
      expect(serializeDocument(parsed.document)).toBe(text);
    }
    expect(live.calls.filter(({ result }) => result.status === 'invalid-scene')).toEqual([]);
  }
  // The edits did reach layers with several strokes.
  expect(several).toBeGreaterThan(50);
});
