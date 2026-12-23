import type { Command, DocumentV8, KeyBinding } from '@vector-studio/react';
import { shortcutFor } from './editor-toolbar-model.js';

// V-53 contract, section 4: the flip actions of the property panel and the context menu.

export type FlipAction = Readonly<{
  /** The test ID and the icon's name. */
  id: 'flip-horizontal' | 'flip-vertical';
  label: string;
  shortcut: string | null;
  command: Command;
}>;

/** Flip horizontal and flip vertical over the whole `selection`. */
export function flipActions(
  selection: readonly string[],
  keymap: readonly KeyBinding[],
): readonly FlipAction[] {
  return (['horizontal', 'vertical'] as const).map((axis) => ({
    id: `flip-${axis}`,
    label: `Flip ${axis}`,
    shortcut: shortcutFor(keymap, 'flip', { axis }),
    command: { type: 'flipNodes', ids: selection, axis },
  }));
}

/** Shown after a flip of content the document cannot mirror (V53-U2). */
export const FLIP_NOTE = 'Images, text, instances and custom shapes keep their direction.';

/** Whether a flip of `ids` leaves some content, at any depth, unmirrored (V53-E4). */
export function keepsDirection(document: DocumentV8, ids: readonly string[]): boolean {
  return ids.some((id) => {
    const node = document.nodes[id];
    if (node === undefined) return false;
    if (node.type === 'text' || node.type === 'instance' || node.type === 'custom') return true;
    if (
      'fills' in node &&
      node.fills.some(({ paint }) => 'kind' in paint && paint.kind === 'image')
    ) {
      return true;
    }
    return 'children' in node && keepsDirection(document, node.children);
  });
}
