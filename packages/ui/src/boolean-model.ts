import { canCombine } from '@vector-studio/react';
import type {
  BooleanOp,
  BooleanState,
  Command,
  CommandResult,
  DocumentV8,
  KeyBinding,
} from '@vector-studio/react';
import { shortcutFor } from './editor-toolbar-model.js';
import { EN_MESSAGES, type MessageKey, type Messages } from './messages.js';

// The boolean actions of the toolbar, the menus and the property panel (E41 contract, section 6,
// and V-129 contract, section 10): make a boolean of the selected shapes, change the operation of
// one, flatten it, and the words for its refusals and for a boolean that draws nothing.

/** One boolean action: `op`, its label, test ID suffix and shortcut as a person reads it. */
export type BooleanAction = Readonly<{
  op: BooleanOp;
  label: string;
  shortcut: string | null;
  command: Command;
  /** The one selected boolean has this operation already. */
  current: boolean;
}>;

/** The operations with their names. */
export const booleanOps = (messages: Messages): readonly (readonly [BooleanOp, string])[] =>
  (['union', 'subtract', 'intersect', 'exclude'] as const).map((op) => [
    op,
    messages[`menu.${op}`],
  ]);

/** V175-N1: whether a boolean is among the ancestors of `id`, at any depth. */
export function inBoolean(document: DocumentV8, id: string): boolean {
  let node = document.nodes[id];
  while (node !== undefined) {
    node = document.nodes[node.parent];
    if (node?.type === 'boolean') return true;
  }
  return false;
}

/**
 * V175-L2: whether one of `ids` is in a boolean, where no frame, mask, component or auto layout can
 * be made and no instance detached.
 */
export const anyInBoolean = (document: DocumentV8, ids: readonly string[]): boolean =>
  ids.some((id) => inBoolean(document, id));

/** What the boolean buttons do for a selection (V129-L4). */
export type BooleanTarget = Readonly<
  { type: 'create' } | { type: 'change'; id: string; op: BooleanOp }
>;

/** The last answer for a document: a group is walked through once, not at every pan. */
const TARGETS = new WeakMap<
  DocumentV8,
  Readonly<{ selection: readonly string[]; target: BooleanTarget | null }>
>();

/**
 * V129-L4, V175-L1: `change` for exactly one boolean, `create` for a selection that `booleanNodes`
 * takes. Null for any other. A custom node without a path still reaches the command, which refuses
 * it with `editor.boolean-unsupported`.
 */
export function booleanTarget(
  document: DocumentV8,
  selection: readonly string[],
): BooleanTarget | null {
  if (selection.length === 1) {
    const only = document.nodes[selection[0]!];
    return only?.type === 'boolean' ? { type: 'change', id: only.id, op: only.op } : null;
  }
  const last = TARGETS.get(document);
  if (last?.selection === selection) return last.target;
  const target = canCombine(document, selection) ? ({ type: 'create' } as const) : null;
  TARGETS.set(document, { selection, target });
  return target;
}

/** The command of the button for `op`. */
export function booleanCommand(
  target: BooleanTarget,
  selection: readonly string[],
  op: BooleanOp,
): Command {
  return target.type === 'create'
    ? { type: 'booleanNodes', ids: selection, op }
    : { type: 'setNodeProps', id: target.id, props: { op } };
}

/** The four boolean actions for `selection`, or none when they do nothing for it. */
export function booleanActions(
  document: DocumentV8,
  selection: readonly string[],
  keymap: readonly KeyBinding[],
  messages: Messages = EN_MESSAGES,
): readonly BooleanAction[] {
  const target = booleanTarget(document, selection);
  if (target === null) return [];
  return booleanOps(messages).map(([op, label]) => ({
    op,
    label,
    shortcut: shortcutFor(keymap, 'boolean', { op }),
    command: booleanCommand(target, selection, op),
    current: target.type === 'change' && target.op === op,
  }));
}

/** V129-L4: Flatten for the selected booleans, the other layers left alone; null without one. */
export function flattenAction(
  document: DocumentV8,
  selection: readonly string[],
  keymap: readonly KeyBinding[],
): Readonly<{ shortcut: string | null; command: Command }> | null {
  const ids = selection.filter((id) => document.nodes[id]?.type === 'boolean');
  return ids.length === 0
    ? null
    : { shortcut: shortcutFor(keymap, 'flatten'), command: { type: 'flattenNodes', ids } };
}

const SIGNS: Readonly<Record<Exclude<BooleanState, 'ok'>, MessageKey>> = {
  empty: 'boolean.empty',
  failed: 'boolean.failed',
  'too-large': 'boolean.tooLarge',
};

/** V129-F2: why a boolean draws nothing, from the editor's `booleanState`; null when it draws. */
export function booleanSign(
  state: BooleanState | undefined,
  messages: Messages = EN_MESSAGES,
): string | null {
  return state === undefined || state === 'ok' ? null : messages[SIGNS[state]];
}

const NOTICES: Readonly<Record<string, MessageKey>> = {
  'editor.boolean-unsupported': 'refusal.booleanUnsupported',
  'editor.boolean-empty': 'refusal.booleanEmpty',
  'editor.boolean-too-large': 'refusal.booleanTooLarge',
  'editor.boolean-failed': 'refusal.booleanFailed',
};

/** The notice for a refused boolean, or null for any other result. */
export function booleanNotice(
  result: CommandResult | null,
  messages: Messages = EN_MESSAGES,
): string | null {
  const key = result === null || result.ok ? undefined : NOTICES[result.code];
  return key === undefined ? null : messages[key];
}
