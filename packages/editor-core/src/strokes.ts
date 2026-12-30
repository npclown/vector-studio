import {
  plainStroke,
  sidedStroke,
  type NodeOverride,
  type NodeV8,
  type Stroke,
  type SymbolNodeV8,
} from '@vector-studio/model';

// V-86 contract (docs/plans/viz-v86-multiple-strokes-contract.md), section 2: helpers over a
// layer's strokes, stored as `stroke`, the bottom one, and `moreStrokes`, the ones over it.

/** The two fields that hold a layer's strokes. */
export type StrokeFields = Readonly<{ stroke: Stroke | null; moreStrokes?: readonly Stroke[] }>;

/** The strokes `value` holds, bottom first; `[]` without a stroke. */
export function nodeStrokes(value: NodeV8 | StrokeFields): readonly Stroke[] {
  if (!('stroke' in value) || value.stroke === null) return [];
  return [value.stroke, ...(value.moreStrokes ?? [])];
}

/**
 * V167-S3: `strokes` as a layer of `type` draws them. One with uneven sides of a box layer keeps
 * its `sides`; every other is its plain stroke, so in the result `sides` stands for a sided stroke.
 * An instance's strokes are its component's: `type` is then `symbol`.
 */
export function drawnStrokes(strokes: readonly Stroke[], type: NodeV8['type']): readonly Stroke[] {
  if (strokes.every((stroke) => stroke.sides === undefined)) return strokes;
  return strokes.map((stroke) => (sidedStroke(stroke, type) ? stroke : plainStroke(stroke, type)));
}

/** The strokes of `node` as it draws them, bottom first (`drawnStrokes`). */
export function layerStrokes(node: NodeV8): readonly Stroke[] {
  return drawnStrokes(nodeStrokes(node), node.type);
}

/** Whether a stroke of `drawnStrokes` draws at all: some side of it has a width (V167-S3). */
export function hasWidth({ width, sides }: Stroke): boolean {
  return sides !== undefined || width > 0;
}

/** V86-S1: the fields that hold `strokes`, `moreStrokes` only when there is one. */
export function strokeFields(strokes: readonly Stroke[]): StrokeFields {
  const [stroke = null, ...moreStrokes] = strokes;
  return moreStrokes.length === 0 ? { stroke } : { stroke, moreStrokes };
}

/** `node` with `strokes` in place of its own. */
export function withStrokes<T extends object>(
  node: T,
  strokes: readonly Stroke[],
): Omit<T, keyof StrokeFields> & StrokeFields {
  const { stroke: _stroke, moreStrokes: _more, ...rest } = node as T & Partial<StrokeFields>;
  void _stroke;
  void _more;
  return { ...rest, ...strokeFields(strokes) };
}

/** V86-S3: the strokes of `source` with those `override` replaces. */
export function overriddenStrokes(
  source: StrokeFields,
  override: Pick<NodeOverride, 'stroke' | 'moreStrokes'> | undefined,
): StrokeFields {
  const stroke = override?.stroke !== undefined ? override.stroke : source.stroke;
  const moreStrokes = override?.moreStrokes ?? source.moreStrokes ?? [];
  return stroke === null || moreStrokes.length === 0 ? { stroke } : { stroke, moreStrokes };
}

/**
 * V37-S3, V86-S3: the field a node needs for an override of `field` to apply to it, or null when
 * the override applies to every node below the source; `symbol` is an instance's own field
 * and `properties` one of instances only (V122-K2); `typography` needs a text (V172-S3).
 */
export function overrideNeeds(field: string): 'fills' | 'stroke' | 'symbol' | 'runs' | null {
  if (field === 'fills' || field === 'symbol') return field;
  if (field === 'properties') return 'symbol';
  if (field === 'typography') return 'runs';
  return field === 'stroke' || field === 'moreStrokes' ? 'stroke' : null;
}

/** The paints and strokes an instance takes from its source. */
export type RootAppearance = Readonly<Pick<SymbolNodeV8, 'fills'>> & StrokeFields;
