import {
  shownArc,
  withShownArc,
  type ArcRecipe,
  type ArcValues,
  type Command,
  type NodeV8,
  type ShapeRecipe,
} from '@vector-studio/react';
import { parseNumber } from './appearance-model.js';
import type { MessageKey } from './messages.js';
import { NUMBERS, type NumberRule } from './number-input.js';

// V-131 contract (docs/plans/viz-v131-editable-polygons-arcs-contract.md), L1: the fields of a
// polygon's sides and of an ellipse's arc in the property panel; V-170, C2: a polygon's corner radius.

type PolygonRecipe = Extract<ShapeRecipe, { kind: 'polygon' }>;

/** The one selected layer whose shape the panel edits. */
export type ShapeTarget =
  | Readonly<{ kind: 'polygon'; id: string; shape: PolygonRecipe }>
  | Readonly<{ kind: 'arc'; id: string; shape: ArcRecipe; shown: ArcValues }>;

/** What an `ellipse` node draws, as a recipe. */
const WHOLE: ArcRecipe = { kind: 'arc', start: 0, sweep: 360, ratio: 0 };

/** The target of a selection of one polygon, ellipse or arc; null for any other. */
export function shapeTarget(nodes: readonly NodeV8[]): ShapeTarget | null {
  const node = nodes.length === 1 ? nodes[0]! : null;
  if (node === null) return null;
  const shape = node.type === 'ellipse' ? WHOLE : node.type === 'path' ? node.shape : undefined;
  if (shape === undefined) return null;
  return shape.kind === 'polygon'
    ? { kind: 'polygon', id: node.id, shape }
    : { kind: 'arc', id: node.id, shape, shown: shownArc(shape) };
}

export type ArcField = keyof ArcValues;

/** The fields of an arc: the keys of their names, and their units. The ratio is in percent, as the star's (V-114). */
export const ARC_FIELDS = [
  { field: 'start', label: 'arc.start', suffix: '°' },
  { field: 'sweep', label: 'arc.sweep', suffix: '°' },
  { field: 'ratio', label: 'arc.ratio', suffix: '%' },
] as const satisfies readonly Readonly<{ field: ArcField; label: MessageKey; suffix: string }>[];

/** Without the noise of binary fractions: 12 significant digits. */
const rounded = (value: number): number => Number(value.toPrecision(12)) + 0;

/**
 * The number a field shows. A start that a flip computes can miss a round angle by the noise of its
 * subtraction, also just below 360, so it is shown to 10 decimals and around the circle.
 */
function shownNumber(shown: ArcValues, field: ArcField): number {
  if (field === 'ratio') return rounded(shown.ratio * 100);
  if (field === 'sweep') return rounded(shown.sweep);
  const start = rounded(Math.round(shown.start * 1e10) / 1e10);
  return start === 360 ? 0 : start;
}

/** The text of an arc's field. */
export const arcFieldText = (shown: ArcValues, field: ArcField): string =>
  String(shownNumber(shown, field));

const ARC_RULES: Readonly<Record<ArcField, NumberRule>> = {
  start: { percent: 'value', step: 1, shiftSteps: 15, min: 0, max: 359 },
  sweep: { percent: 'value', step: 1, shiftSteps: 15, min: 1, max: 360 },
  ratio: { percent: 'percent', step: 1, min: 0, max: 99 },
};

/**
 * How an arc's field reads and steps its number. A value that lies past where the arrow keys stop
 * (a start of 359.5) is its own limit, so that no press on it moves it against the arrow; a typed
 * text that is not committed yet still stops at the limits.
 */
export function arcFieldRule(shown: ArcValues, field: ArcField): NumberRule {
  const rule = ARC_RULES[field];
  const value = shownNumber(shown, field);
  return { ...rule, min: Math.min(rule.min, value), max: Math.max(rule.max, value) };
}

/** Shown values closer than this are the same (S5). */
const SAME = 1e-9;

/**
 * The command of a committed field: null for a text that is no value of the field, and
 * `unchanged` when the shape shows that value already.
 */
export function shapeEdit(
  target: ShapeTarget,
  field: 'sides' | 'radius' | ArcField,
  text: string,
): Command | 'unchanged' | null {
  const value = parseNumber(text);
  if (value === null) return null;
  if (target.kind === 'polygon') {
    if (field === 'radius') {
      if (value < 0) return null;
      if (value === (target.shape.radius ?? 0)) return 'unchanged';
      // V170-P1: a radius of 0 makes the recipe one without the key.
      return { type: 'setNodeShape', id: target.id, shape: { ...target.shape, radius: value } };
    }
    const { min, max } = NUMBERS.polygonSides;
    if (!Number.isInteger(value) || value < min || value > max) return null;
    if (value === target.shape.sides) return 'unchanged';
    return { type: 'setNodeShape', id: target.id, shape: { ...target.shape, sides: value } };
  }
  const typed = field === 'ratio' ? rounded(value / 100) : value;
  if (field === 'sweep' && !(typed > 0 && typed <= 360)) return null;
  if (field === 'ratio' && !(typed >= 0 && typed < 1)) return null;
  const shape = withShownArc(target.shape, { ...target.shown, [field]: typed });
  const next = shownArc(shape);
  const turned = Math.abs(next.start - target.shown.start);
  const same =
    Math.min(turned, 360 - turned) <= SAME &&
    Math.abs(next.sweep - target.shown.sweep) <= SAME &&
    Math.abs(next.ratio - target.shown.ratio) <= SAME;
  return same ? 'unchanged' : { type: 'setNodeShape', id: target.id, shape };
}
