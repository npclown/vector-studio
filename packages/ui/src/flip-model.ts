import type { Command, DocumentV8, KeyBinding } from '@vector-studio/react';
import { shortcutFor } from './editor-toolbar-model.js';
import { EN_MESSAGES, type Messages } from './messages.js';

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
  messages: Messages = EN_MESSAGES,
): readonly FlipAction[] {
  return (['horizontal', 'vertical'] as const).map((axis) => ({
    id: `flip-${axis}`,
    label: messages[axis === 'horizontal' ? 'menu.flipHorizontal' : 'menu.flipVertical'],
    shortcut: shortcutFor(keymap, 'flip', { axis }),
    command: { type: 'flipNodes', ids: selection, axis },
  }));
}

/** Shown after a flip of content the document cannot mirror (V67-U1); in English, for the tests. */
export const FLIP_NOTE = EN_MESSAGES['transform.flipNote'];

/** Whether a flip of `ids` leaves a custom node, at any depth, unmirrored (V67-E5). */
export function keepsDirection(document: DocumentV8, ids: readonly string[]): boolean {
  return ids.some((id) => {
    const node = document.nodes[id];
    if (node === undefined) return false;
    if (node.type === 'instance') return keepsDirection(document, [node.symbol]);
    return (
      node.type === 'custom' || ('children' in node && keepsDirection(document, node.children))
    );
  });
}
