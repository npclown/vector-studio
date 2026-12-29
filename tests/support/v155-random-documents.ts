import type { DocumentV8 } from '@vector-studio/model';
import {
  createEditor,
  starExtension,
  type Command,
  type Editor,
  type OutlineItem,
} from '../../packages/editor-core/src/index.js';
import { createFakeTextLayout, type FakeTextLayout } from './fake-text-layout.js';
import { instance, symbol } from './v122-nested.js';
import { bool, box, pathSpec, shadow, stroke } from './v129-documents.js';
import { arc, polygon, shaped } from './v131-shapes.js';
import {
  BLUE,
  documentWith,
  frame,
  GREEN,
  IMAGE,
  line,
  paint,
  RED,
  run,
  text,
  type Spec,
} from './v153-colours.js';

// V-155 (docs/plans/viz-v155-outline-view-pixel-grid-contract.md, V155-A03): random pages with
// every kind of layer that an outline can be of, and an editor on a document.

/** An editor that owns the star type; the text port is the fake one unless `port` is null. */
export function outlineEditor(
  document: unknown,
  port: FakeTextLayout | null = createFakeTextLayout(),
): Editor {
  let count = 0;
  return createEditor({
    document,
    ids: () => `n${++count}`,
    extensions: [starExtension],
    ...(port === null ? {} : { textLayout: port }),
  });
}

export const itemsOf = (editor: Editor): readonly OutlineItem[] =>
  editor.query({ type: 'outlineScene' }).items;

export function ok(editor: Editor, command: Command): readonly string[] {
  const result = editor.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}

export const star = (more: object = {}): Spec => ({
  type: 'custom',
  customType: 'ext.star',
  data: { points: 5, innerRatio: 0.5 },
  ...box(0, 0, 40, 40),
  ...more,
});
export const lineSpec = (more: object = {}): Spec => ({
  type: 'line',
  ...box(0, 0, 60, 40),
  points: [0, 0, 1, 1],
  startArrow: 'none',
  endArrow: 'none',
  stroke: stroke(2),
  ...more,
});

const PLACES = ['start', 'end', 'center', 'startEnd', 'scale'];

/** A random document whose first page holds 2 to 60 layers beside its components. */
export function randomDocument(next: () => number): DocumentV8 {
  const pick = <T>(from: readonly T[]): T => from[Math.floor(next() * from.length)]!;
  const chance = (of: number) => next() < of;
  const whole = (low: number, high: number) => low + Math.floor(next() * (high - low + 1));
  let left = whole(2, 60);
  let named = 0;
  const id = () => `n${(named += 1)}`;
  const colour = () => pick([RED, BLUE, GREEN]);
  /** A page on which every layer is hidden. */
  const hidden = chance(0.05);
  /** The components an instance may show, with the size of each. */
  const components: { id: string; width: number; height: number }[] = [];

  const placed = (flat = 0.05) => {
    const none = chance(flat);
    const side = () => (none ? 0 : chance(0.5) ? whole(1, 120) : 1 + next() * 120);
    return {
      ...box(next() * 400 - 200, next() * 400 - 200, side(), side()),
      ...(chance(0.4) ? { rotation: (next() - 0.5) * 6 } : {}),
      ...(chance(0.12) ? { visible: false } : {}),
      ...(chance(0.1) ? { locked: true } : {}),
      ...(chance(0.2) ? { opacity: pick([0, 0.5]) } : {}),
      ...(chance(0.3) ? { constraints: { horizontal: pick(PLACES), vertical: pick(PLACES) } } : {}),
    };
  };
  const fills = () =>
    Array.from({ length: pick([0, 1, 1, 2, 3]) }, () =>
      chance(0.15)
        ? paint(IMAGE)
        : paint(colour(), {
            visible: chance(0.9),
            blendMode: chance(0.8) ? 'normal' : 'multiply',
          }),
    );
  /** `closed`: a stroke may lie inside or outside the edge. */
  const strokes = (closed: boolean) => {
    const made = Array.from({ length: pick([0, 0, 1, 1, 2]) }, () =>
      line(colour(), {
        width: whole(1, 9),
        join: pick(['miter', 'round', 'bevel']),
        ...(closed && chance(0.4) ? { align: pick(['inside', 'outside']) } : {}),
        ...(chance(0.2) ? { dash: { pattern: [6, 3], phase: 0 } } : {}),
      }),
    );
    const [first = null, ...more] = made;
    return { stroke: first, ...(more.length > 0 ? { moreStrokes: more } : {}) };
  };
  const effects = () =>
    chance(0.25)
      ? { effects: [shadow(chance(0.6) ? { spread: pick([-3, 4]) } : {})] }
      : { effects: [] };
  const radii = () => Array.from({ length: 4 }, () => pick([0, 0, 5, 30, 90]));
  const styled = (closed = true) => ({ fills: fills(), ...strokes(closed), ...effects() });

  const outline = (): Spec => {
    const more = { ...placed(), ...styled() };
    const kind = whole(0, 5);
    if (kind === 0) return { type: 'ellipse', ...more };
    if (kind === 1) return shaped(arc(whole(0, 359), whole(1, 360), pick([0, 0.4])), more);
    if (kind === 2) return shaped(polygon(whole(3, 9)), more);
    if (kind === 3) return pathSpec(more);
    if (kind === 4) return star(more);
    return { ...more, cornerRadii: radii() };
  };
  const maskSource = (): Spec => {
    const more = { ...placed(), ...styled() };
    return chance(0.5) ? pathSpec(more) : shaped(polygon(5), more);
  };
  const words = (): Spec => {
    const runs = Array.from({ length: whole(1, 3) }, (_, at) =>
      run(pick(['ab cd ', 'one two three ', 'x']), colour(), { size: 10 + at }),
    );
    return text(runs, {
      ...placed(0),
      ...(chance(0.3) ? { flipX: true } : {}),
      ...(chance(0.2) ? { flipY: true } : {}),
      ...(chance(0.25) ? { truncate: true, maxLines: 1 } : {}),
    });
  };
  const leaf = (): Spec => {
    if (chance(0.15)) return words();
    if (chance(0.1)) {
      return lineSpec({
        ...placed(),
        ...effects(),
        ...strokes(false),
        startArrow: pick(['none', 'line', 'triangle']),
        endArrow: pick(['none', 'line', 'triangle']),
        points: pick([
          [0, 0, 1, 1],
          [1, 0, 0, 1],
        ]),
      });
    }
    return outline();
  };
  const copy = (): Spec => {
    const { id: of, width, height } = pick(components);
    const size = chance(0.5) ? { width, height } : { width: whole(1, 150), height: whole(1, 150) };
    const at = placed(0);
    return instance(of, {
      ...at,
      frame: { ...at.frame, ...size },
      ...(chance(0.3) ? { flipX: true } : {}),
      ...(chance(0.2) ? { flipY: true } : {}),
    });
  };
  const children = (depth: number) => {
    const held: Record<string, Spec> = {};
    for (let count = whole(1, 5); count > 0 && left > 0; count -= 1) held[id()] = layer(depth + 1);
    return held;
  };
  const boxed = () => ({
    ...styled(),
    ...(chance(0.5) ? { cornerRadii: radii() } : {}),
    ...(chance(0.3) ? { clipContent: false } : {}),
  });
  function layer(depth: number): Spec {
    left -= 1;
    const kind = depth > 4 || left < 2 ? 1 : next();
    if (kind < 0.15) return frame(children(depth), { ...placed(), ...boxed() });
    if (kind < 0.25) return { type: 'group', ...placed(0), children: children(depth) };
    if (kind < 0.33) {
      left -= 1;
      return {
        type: 'maskGroup',
        ...placed(0),
        children: { [id()]: maskSource(), ...children(depth), [id()]: leaf() },
      };
    }
    if (kind < 0.42) {
      left -= 2;
      const inner = chance(0.3)
        ? bool({ [id()]: outline(), [id()]: outline() }, { ...placed(0), op: 'union' })
        : outline();
      return bool(
        { [id()]: outline(), [id()]: inner },
        { ...placed(0), ...styled(), op: pick(['union', 'subtract', 'intersect', 'exclude']) },
      );
    }
    if (kind < 0.55 && components.length > 0) return copy();
    return leaf();
  }

  const page: Record<string, Spec> = {};
  const component = (more: object = {}): [string, Spec] => {
    const name = id();
    const [width, height] = [whole(20, 150), whole(20, 150)];
    const { rotation, visible } = placed(0) as { rotation?: number; visible?: false };
    const made = symbol(children(2), {
      ...box(whole(-200, 200), whole(-200, 200), width, height),
      ...(rotation === undefined ? {} : { rotation }),
      ...(visible === undefined ? {} : { visible }),
      ...boxed(),
      ...more,
    });
    components.push({ id: name, width, height });
    return [name, made];
  };
  for (let count = pick([0, 1, 2, 3]); count > 0 && left > 4; count -= 1) {
    if (chance(0.3)) {
      const variants = ['S', 'L'].map((Size) => component({ variant: { Size } }));
      page[id()] = {
        ...{ type: 'symbolSet', ...placed(), ...styled() },
        children: Object.fromEntries(variants),
      };
    } else {
      const [name, made] = component();
      page[name] = made;
    }
  }
  while (left > 0) page[id()] = layer(0);
  if (hidden) for (const name of Object.keys(page)) page[name] = { ...page[name], visible: false };
  return documentWith(page);
}
