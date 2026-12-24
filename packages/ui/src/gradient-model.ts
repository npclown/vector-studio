import type {
  DocumentV8,
  FillPaint,
  GradientEditState,
  GradientSlot,
  NodeV8,
} from '@vector-studio/react';
import { drawnUnlocked, isGradient } from './appearance-model.js';
import { runsIn } from './property-model.js';
import { strokesOf } from './stroke-model.js';

// V-91 contract (docs/plans/viz-v91-gradient-handles-contract.md), V91-U2: when the panel offers a
// gradient's handles on the canvas.

/** The paints `slot` names in `node`: none, one, or one per run. */
function paintsAt(node: NodeV8, slot: GradientSlot): readonly (FillPaint | null)[] {
  if (slot.kind === 'text') {
    return node.type === 'text' ? runsIn(node, slot.start, slot.end).map((run) => run.color) : [];
  }
  if (slot.kind === 'stroke') return [strokesOf(node)[slot.index]?.color ?? null];
  const fill = 'fills' in node ? node.fills[slot.index] : undefined;
  return [fill?.visible === true ? fill.paint : null];
}

/**
 * V91-U2: the gradient `slot` of `node` as the target of `enterGradientEdit`, or null where the
 * command would refuse it (V91-E1).
 */
export function gradientEditTarget(
  document: DocumentV8,
  node: NodeV8,
  slot: GradientSlot,
): GradientEditState | null {
  const paints = paintsAt(node, slot);
  const lead = paints[0] ?? null;
  const text = JSON.stringify(lead);
  if (!isGradient(lead) || !paints.every((paint) => JSON.stringify(paint) === text)) return null;
  return drawnUnlocked(document, node) ? { id: node.id, paint: slot } : null;
}

/** Whether `state` is the mode on `target` (V91-U2). */
export function editsGradient(state: GradientEditState | null, target: GradientEditState): boolean {
  if (state?.id !== target.id || state.paint.kind !== target.paint.kind) return false;
  const [a, b] = [state.paint, target.paint];
  if (a.kind === 'text') return b.kind === 'text' && a.start === b.start && a.end === b.end;
  return b.kind !== 'text' && a.index === b.index;
}
