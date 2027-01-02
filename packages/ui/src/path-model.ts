import type { Command, CommandResult, DocumentV8, KeyBinding } from '@vector-studio/react';
import { inBoolean } from './boolean-model.js';
import { shortcutFor } from './editor-toolbar-model.js';
import { EN_MESSAGES, type MessageKey, type Messages } from './messages.js';
import { strokeHasWidth, strokesOf } from './stroke-model.js';

// V-75 contract (docs/plans/viz-v75-outline-simplify-contract.md), section 4: "Outline stroke" and
// "Simplify path" of the context menu and of the property panel's "Path" section.

export type PathActions = Readonly<{
  /** The points of the paths that Simplify takes, or null without one (V75-U2). */
  points: number | null;
  /** Null when the selection holds no stroke to outline (V75-U1). */
  outline: Readonly<{ shortcut: string | null; command: Command }> | null;
  simplify: Readonly<{ shortcut: string | null; command: Command }> | null;
}>;

/** V75-U2: shown after a Simplify that changed nothing; in English, for the tests. */
export const SIMPLIFY_NOTE = EN_MESSAGES['path.simplifyNote'];

const STROKED: ReadonlySet<string> = new Set(['rectangle', 'ellipse', 'line', 'path', 'custom']);

/** The points of a path as path editing shows them: a closing point counts once (M3-P1). */
function pointCount({
  verbs,
  points,
}: Readonly<{ verbs: readonly string[]; points: readonly number[] }>) {
  let count = 0;
  let start = 0;
  let next = 0;
  for (const [i, verb] of verbs.entries()) {
    if (verb === 'move') start = next;
    if (verb !== 'close') {
      count += 1;
      next += verb === 'cubic' ? 6 : 2;
    } else if (
      verbs[i - 1] !== 'move' &&
      points[next - 2] === points[start] &&
      points[next - 1] === points[start + 1]
    ) {
      count -= 1;
    }
  }
  return count;
}

/**
 * What the two commands find in `selection`, at any depth (V75-O1, S1). A boolean and what lies in
 * it, at any depth, are left out, but for a path in one that is selected itself, which Simplify
 * takes (V129-E6, V175-N1).
 */
export function pathActions(
  document: DocumentV8,
  selection: readonly string[],
  keymap: readonly KeyBinding[],
  zoom: number,
): PathActions {
  let strokes = false;
  let points: number | null = null;
  const seen = new Set<string>();
  const listed = new Set(selection);
  const stack = [...selection];
  while (stack.length > 0) {
    const id = stack.pop()!;
    const node = document.nodes[id];
    if (node === undefined || seen.has(id)) continue;
    seen.add(id);
    const source = inBoolean(document, id);
    if (node.type === 'path' && (!source || listed.has(id)))
      points = (points ?? 0) + pointCount(node.path);
    if (STROKED.has(node.type) && strokesOf(node).some((stroke) => strokeHasWidth(node, stroke))) {
      const parent = document.nodes[node.parent];
      strokes ||= !source && !(parent?.type === 'maskGroup' && parent.children[0] === id);
    }
    if ('children' in node && node.type !== 'boolean') stack.push(...node.children);
  }
  return {
    points,
    outline: strokes
      ? {
          shortcut: shortcutFor(keymap, 'outlineStroke'),
          command: { type: 'outlineStrokes', ids: selection },
        }
      : null,
    simplify:
      points === null
        ? null
        : {
            shortcut: shortcutFor(keymap, 'simplify'),
            // V75-K1: one screen pixel, as the `simplify` action.
            command: { type: 'simplifyPaths', ids: selection, tolerance: 1 / zoom },
          },
  };
}

const NOTICES: Readonly<Record<string, MessageKey>> = {
  'editor.no-stroke': 'refusal.outlineNoStroke',
  'editor.outline-too-large': 'refusal.outlineTooLarge',
  'editor.outline-failed': 'refusal.outlineFailed',
};

/** The sentence for a refused outline, or null for any other result. */
export function outlineNotice(
  result: CommandResult,
  messages: Messages = EN_MESSAGES,
): string | null {
  const key = result.ok ? undefined : NOTICES[result.code];
  return key === undefined ? null : messages[key];
}
