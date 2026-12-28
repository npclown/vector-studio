import type {
  Editor,
  Modifiers,
  PagePoint,
  SpacingHandles,
} from '../../packages/editor-core/src/index.js';
import { autoLayout, box, frame, rect, sizing, type Loose } from './v78-layout-documents.js';
import { doc, editorOf, nodeOf, ok } from './v147-numbers.js';

// Documents and helpers for the V-148 tests (docs/plans/viz-v148-spacing-handles-contract.md).

type Patch = Parameters<typeof autoLayout>[0];
type Extra = Record<string, unknown>;

export const none: Modifiers = { shift: false, alt: false, meta: false, ctrl: false };
export const alt: Modifiers = { ...none, alt: true };
export const shift: Modifiers = { ...none, shift: true };
export const both: Modifiers = { ...none, alt: true, shift: true };
export const ctrl: Modifiers = { ...none, ctrl: true };
export const at = (x: number, y: number): PagePoint => ({ x, y });
export const plus = (p: PagePoint, x: number, y: number) => at(p.x + x, p.y + y);

/** The children `a` to `e`, then `g` and `h`, of frame `f`, of the given sizes. */
export const parts = (
  sizes: readonly (readonly [number, number])[],
  extra: Record<string, Extra> = {},
): Loose[] =>
  sizes.map(([width, height], i) => {
    const id = 'abcdegh'[i]!;
    return rect(id, 'f', box(0, 0, width, height), extra[id]);
  });

/** Auto-layout frame `f` at (100, 100) with these children. */
export const stack = (
  width: number,
  height: number,
  layout: Patch,
  children: readonly Loose[],
  extra: Extra = {},
): Loose[] => [
  frame(
    'f',
    'p1',
    box(100, 100, width, height),
    children.map(({ id }) => id),
    {
      autoLayout: autoLayout(layout),
      ...extra,
    },
  ),
  ...children,
];

/** `f` 300 × 200 with paddings 20, 30, 40, 50, gap 40 and two children, at (50, 20) and (130, 20). */
export const row = (layout: Patch = {}, extra: Extra = {}): Loose[] =>
  stack(
    300,
    200,
    { gap: 40, padding: [20, 30, 40, 50], ...layout },
    parts([
      [40, 60],
      [50, 30],
    ]),
    extra,
  );

export const hug = { layoutSizing: sizing('hug', 'hug') };
export const fillX = { layoutSizing: sizing('fill', 'fixed') };

/** An editor of `nodes` as laid out, with an empty history and `f` selected. */
export function laid(
  nodes: readonly Loose[],
  tables: object | null = null,
  measured = true,
): Editor {
  const first = editorOf(nodes, tables);
  for (const node of nodes) {
    const layout = node.autoLayout as { gap: number; direction: string } | undefined;
    if (layout === undefined) continue;
    // Any change lays the frame out; the second one restores the direction.
    const other = layout.direction === 'horizontal' ? 'vertical' : 'horizontal';
    const { width, height } = nodeOf(first, node.id).frame;
    ok(first, { type: 'setLayout', ids: [node.id], autoLayout: { direction: other } });
    ok(first, { type: 'setLayout', ids: [node.id], autoLayout: { direction: layout.direction } });
    const { frame: now } = nodeOf(first, node.id);
    const sized = node.layoutSizing as { horizontal: string } | undefined;
    if (sized === undefined && (now.width !== width || now.height !== height)) {
      throw new Error('the fixture frame changed its size');
    }
  }
  const nodesNow = Object.values(doc(first).nodes) as unknown as Loose[];
  const target = editorOf(
    nodes.map(({ id }) => nodesNow.find((node) => node.id === id)!),
    tables,
    { measured },
  );
  ok(target, { type: 'setViewportSize', width: 1200, height: 800 });
  ok(target, { type: 'setSnapping', enabled: false });
  ok(target, { type: 'setSelection', ids: ['f'] });
  return target;
}

type Kind = 'pointerdown' | 'pointermove' | 'pointerup';
export function send(target: Editor, kind: Kind, point: PagePoint, modifiers = none): void {
  const result = target.execute({ type: 'input', event: { kind, point, modifiers } });
  if (!result.ok) throw new Error(result.code);
}
/** A press at the first point, a move to each later one, a release at the last. */
export function drag(target: Editor, points: readonly PagePoint[], modifiers = none): void {
  send(target, 'pointerdown', points[0]!, modifiers);
  points.slice(1).forEach((point) => send(target, 'pointermove', point, modifiers));
  send(target, 'pointerup', points.at(-1)!, modifiers);
}
export const key = (
  target: Editor,
  kind: 'keydown' | 'keyup',
  name: string,
  modifiers: Modifiers = none,
) => target.execute({ type: 'input', event: { kind, key: name, modifiers } });

export const spacing = (target: Editor): SpacingHandles | null =>
  target.query({ type: 'spacingHandles' });
export const layoutOf = (target: Editor, id = 'f') => nodeOf(target, id).autoLayout!;
export const gapOf = (target: Editor) => layoutOf(target).gap;
export const paddingOf = (target: Editor) => layoutOf(target).padding;
export const zoomTo = (target: Editor, zoom: number) =>
  ok(target, { type: 'setViewport', camera: { position: at(0, 0), zoom } });
export const gapPoint = (target: Editor, index: number) =>
  spacing(target)!.gaps.find((gap) => gap.index === index)!.point;
