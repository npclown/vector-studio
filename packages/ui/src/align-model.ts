import type {
  AlignEdge,
  Command,
  DistributeAxis,
  DocumentV8,
  KeyBinding,
  NodeV8,
} from '@vector-studio/react';
import { shortcutFor, withShortcut } from './editor-toolbar-model.js';
import { inAutoLayout, isAbsoluteChild } from './layout-model.js';

// V-42 contract, section 2: the property panel's align and distribute buttons as a pure model.
// Each button runs one existing arrange command (M2 contract, section 4.3) on the selection.

/** One button: its test ID (also its icon's name), accessible name, tooltip and command. */
export type AlignButton = Readonly<{
  testId: string;
  label: string;
  title: string;
  /** Null when the button is disabled (V42-U3). */
  command: Command | null;
}>;

const ALIGNS: readonly (readonly [AlignEdge, string])[] = [
  ['left', 'Align left'],
  ['hcenter', 'Align horizontal centres'],
  ['right', 'Align right'],
  ['top', 'Align top'],
  ['vcenter', 'Align vertical centres'],
  ['bottom', 'Align bottom'],
];

const DISTRIBUTES: readonly (readonly [DistributeAxis, string])[] = [
  ['horizontal', 'Distribute horizontal spacing'],
  ['vertical', 'Distribute vertical spacing'],
];

/** The containers above `node`, nearest first. */
function ancestorsOf(document: DocumentV8, node: NodeV8): NodeV8[] {
  const out: NodeV8[] = [];
  let parent = document.nodes[node.parent];
  while (parent !== undefined) {
    out.push(parent);
    parent = document.nodes[parent.parent];
  }
  return out;
}

/**
 * Whether auto layout places `node`: directly, or through groups and mask groups only, none of
 * them absolute (V78-E1).
 */
function laidOut(document: DocumentV8, node: NodeV8): boolean {
  if (inAutoLayout(document, node)) return true;
  if (isAbsoluteChild(document, node)) return false;
  const parent = document.nodes[node.parent];
  return (parent?.type === 'group' || parent?.type === 'maskGroup') && laidOut(document, parent);
}

/** Which buttons apply to `selection` (V42-U3). */
export function alignEnabled(
  document: DocumentV8,
  selection: readonly string[],
): Readonly<{ align: boolean; distribute: boolean }> {
  const listed = new Set(selection);
  const roots = selection.flatMap((id) => {
    const node = document.nodes[id];
    return node === undefined || ancestorsOf(document, node).some((entry) => listed.has(entry.id))
      ? []
      : [node];
  });
  const first = roots[0];
  if (first === undefined) return { align: false, distribute: false };
  // Layers of one group line up with each other, wherever a layout then puts the group.
  const inOneGroup =
    roots.length > 1 &&
    !inAutoLayout(document, first) &&
    roots.every((node) => node.parent === first.parent);
  if (!inOneGroup && roots.some((node) => laidOut(document, node))) {
    return { align: false, distribute: false };
  }
  const inFrame = ancestorsOf(document, first).some(
    ({ type }) => type === 'frame' || type === 'symbol' || type === 'symbolSet',
  );
  return { align: roots.length > 1 || inFrame, distribute: roots.length > 2 };
}

/** The six align and the two distribute buttons for `selection`. */
export function alignButtons(
  document: DocumentV8,
  selection: readonly string[],
  keymap: readonly KeyBinding[],
): Readonly<{ align: readonly AlignButton[]; distribute: readonly AlignButton[] }> {
  const enabled = alignEnabled(document, selection);
  return {
    align: ALIGNS.map(([edge, label]) => ({
      testId: `align-${edge}`,
      label,
      title: withShortcut(label, shortcutFor(keymap, 'align', { edge })),
      command: enabled.align ? { type: 'alignNodes', ids: selection, edge } : null,
    })),
    distribute: DISTRIBUTES.map(([axis, label]) => ({
      testId: `distribute-${axis}`,
      label,
      title: withShortcut(label, shortcutFor(keymap, 'distribute', { axis })),
      command: enabled.distribute ? { type: 'distributeNodes', ids: selection, axis } : null,
    })),
  };
}
