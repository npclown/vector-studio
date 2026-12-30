import {
  MAX_STROKES,
  validateNode,
  type DocumentV8,
  type NodeV8,
  STROKE_SIDES,
  strokeSideWidths,
  type Stroke,
} from '@vector-studio/model';
import { Draft, fail, type Failure } from './draft.js';
import {
  nodeOf,
  success,
  uniqueIds,
  type CustomRules,
  type EditContext,
  type EditResult,
} from './edit-support.js';
import { defaultStroke, isPlainRecord, pointerTo, STROKE_KEYS } from './edits.js';
import { deepFreeze } from './freeze.js';
import { nodeStrokes, withStrokes } from './strokes.js';
import { withoutStrokeBindings } from './table-commands.js';
import { documentTree, nodePath, pageOf } from './tree.js';
import type { DocumentCommand } from './types.js';

// V-86 contract (docs/plans/viz-v86-multiple-strokes-contract.md), V86-E1: the stroke commands.
// Indices count a layer's strokes from the bottom, `stroke` being 0. Each command is one
// transaction (one undo step); a change of no value records no step.

type Finish = (draft: Draft) => DocumentV8 | Failure;
type Stroked = Extract<NodeV8, { stroke: Stroke | null }>;

const isIndex = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

/** The listed nodes that take a stroke, all listed nodes on the active page, or a failure. */
export function strokeTargets(
  document: DocumentV8,
  ids: unknown,
  context: EditContext,
): readonly Stroked[] | Failure {
  const unique = uniqueIds(ids);
  if (unique === null || unique.length === 0) return fail('editor.invalid-command', '/ids');
  const tree = documentTree(document);
  if (
    unique.some(
      (id) => nodeOf(document, id) === undefined || pageOf(tree, id) !== context.activePage,
    )
  ) {
    return fail('editor.unknown-node');
  }
  const stroked = unique
    .map((id) => document.nodes[id]!)
    .filter((node): node is Stroked => 'stroke' in node);
  return stroked.length === 0 ? fail('editor.invalid-command', '/ids') : stroked;
}

/**
 * Commits `change` of the strokes of each node of `nodes` in one transaction. With `rebound` the
 * bindings of the bottom stroke go (V86-S4): another stroke became the bottom one.
 */
function commit(
  document: DocumentV8,
  nodes: readonly Stroked[],
  change: (strokes: readonly Stroke[], node: Stroked) => readonly Stroke[],
  rebound: boolean,
  custom: CustomRules,
  finish: Finish,
): EditResult {
  const draft = new Draft(document);
  for (const node of nodes) {
    const changed = withStrokes(node, change(nodeStrokes(node), node)) as NodeV8;
    const result = validateNode(rebound ? withoutStrokeBindings(changed) : changed);
    if (!result.ok) return fail(result.code, nodePath(node.id, result.path));
    const rejected = custom.check(deepFreeze(result.node));
    if (rejected !== null) return fail(rejected.code, nodePath(node.id, rejected.path));
    const next = result.node as Stroked;
    if (
      JSON.stringify([nodeStrokes(next), next.bindings]) ===
      JSON.stringify([nodeStrokes(node), node.bindings])
    ) {
      continue;
    }
    draft.setChecked(next, true);
  }
  if (draft.touched.size === 0) return { ok: true, document, touched: [], created: [] };
  return success(finish(draft), draft, []);
}

/** `addStroke`: past V86-S1's 16 strokes it refuses with `editor.stroke-limit` and no change. */
export function addStroke(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'addStroke' }>,
  context: EditContext,
  custom: CustomRules,
  finish: Finish,
): EditResult {
  const nodes = strokeTargets(document, command.ids, context);
  if ('ok' in nodes) return nodes;
  const full = nodes.find((node) => nodeStrokes(node).length >= MAX_STROKES);
  if (full !== undefined) return fail('editor.stroke-limit', nodePath(full.id, '/moreStrokes'));
  return commit(
    document,
    nodes,
    (strokes, node) => [...strokes, defaultStroke(node.type)],
    false,
    custom,
    finish,
  );
}

/**
 * V167-E1: the path in a stroke patch of a `sides` that is no plain object, `null` or `'own'`, or
 * of an unknown side in it; else null. A bad width is left to the model's check of the stroke.
 */
export function badSides(patch: Readonly<Record<string, unknown>>): string | null {
  if (!Object.hasOwn(patch, 'sides')) return null;
  const { sides } = patch;
  if (sides === null || sides === 'own') return null;
  const prototype: unknown = isPlainRecord(sides) ? Object.getPrototypeOf(sides) : undefined;
  if (!isPlainRecord(sides) || (prototype !== Object.prototype && prototype !== null)) {
    return '/sides';
  }
  const known: readonly string[] = STROKE_SIDES;
  const unknown = Object.keys(sides).find((key) => !known.includes(key));
  return unknown === undefined ? null : pointerTo('/sides', unknown);
}

/**
 * `stroke` with `patch`, whose `sides` passed `badSides` and is merged side by side (V167-E1): a
 * number sets a side's own width and `null` removes it; `null` removes every own width; `'own'`
 * gives each side without one the width it had before the patch.
 */
export function patchedStroke(stroke: Stroke, patch: Readonly<Record<string, unknown>>): Stroke {
  // The model's check of the node reads the values a caller wrote.
  if (!Object.hasOwn(patch, 'sides')) return { ...stroke, ...patch };
  const { sides: change, ...rest } = patch;
  const { sides: held, ...plain } = stroke;
  const sides: Record<string, unknown> =
    change === null
      ? {}
      : change === 'own'
        ? { ...strokeSideWidths(stroke) }
        : { ...held, ...(change as Record<string, unknown>) };
  for (const side of STROKE_SIDES) if (sides[side] === null) delete sides[side];
  return { ...plain, ...rest, ...(Object.keys(sides).length === 0 ? {} : { sides }) };
}

/**
 * `setStroke`: the patch applies to the stroke at `index` of each listed node that has one. An
 * unknown key, or no listed node with a stroke at `index`, is `editor.invalid-command`
 * (`/patch/<key>`, `/index`), as a `sides` the patch cannot take is (`badSides`); an invalid value
 * fails the model's check at the stroke.
 */
export function setStroke(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'setStroke' }>,
  context: EditContext,
  custom: CustomRules,
  finish: Finish,
): EditResult {
  const nodes = strokeTargets(document, command.ids, context);
  if ('ok' in nodes) return nodes;
  const { index } = command;
  if (!isIndex(index)) return fail('editor.invalid-command', '/index');
  const patch: unknown = command.patch;
  if (!isPlainRecord(patch) || Object.keys(patch).length === 0) {
    return fail('editor.invalid-command', '/patch');
  }
  for (const key of Object.keys(patch)) {
    if (!STROKE_KEYS.includes(key)) {
      return fail('editor.invalid-command', pointerTo('/patch', key));
    }
  }
  const bad = badSides(patch);
  if (bad !== null) return fail('editor.invalid-command', `/patch${bad}`);
  const holders = nodes.filter((node) => index < nodeStrokes(node).length);
  if (holders.length === 0) return fail('editor.invalid-command', '/index');
  return commit(
    document,
    holders,
    (strokes) => strokes.map((stroke, i) => (i === index ? patchedStroke(stroke, patch) : stroke)),
    false,
    custom,
    finish,
  );
}

/** `removeStroke`: removes the stroke at `index` of each listed node that has one. */
export function removeStroke(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'removeStroke' }>,
  context: EditContext,
  custom: CustomRules,
  finish: Finish,
): EditResult {
  const nodes = strokeTargets(document, command.ids, context);
  if ('ok' in nodes) return nodes;
  const { index } = command;
  if (!isIndex(index)) return fail('editor.invalid-command', '/index');
  const holders = nodes.filter((node) => index < nodeStrokes(node).length);
  if (holders.length === 0) return fail('editor.invalid-command', '/index');
  return commit(
    document,
    holders,
    (strokes) => strokes.filter((_, i) => i !== index),
    index === 0,
    custom,
    finish,
  );
}

/** `moveStroke`: moves the stroke at `from` to `to` on each listed node with both indices. */
export function moveStroke(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'moveStroke' }>,
  context: EditContext,
  custom: CustomRules,
  finish: Finish,
): EditResult {
  const nodes = strokeTargets(document, command.ids, context);
  if ('ok' in nodes) return nodes;
  const { from, to } = command;
  if (!isIndex(from)) return fail('editor.invalid-command', '/from');
  if (!isIndex(to)) return fail('editor.invalid-command', '/to');
  const holders = nodes.filter((node) => Math.max(from, to) < nodeStrokes(node).length);
  if (holders.length === 0) return fail('editor.invalid-command', '/from');
  return commit(
    document,
    holders,
    (strokes) => {
      const next = [...strokes];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved!);
      return next;
    },
    from !== to && Math.min(from, to) === 0,
    custom,
    finish,
  );
}
