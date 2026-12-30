import type {
  AlignEdge,
  Command,
  DistributeAxis,
  DocumentV8,
  KeyBinding,
  NodeV8,
} from '@vector-studio/react';
import { parseNumber } from './appearance-model.js';
import { shortcutFor, withShortcut } from './editor-toolbar-model.js';
import { inAutoLayout, isAbsoluteChild, isGroupLike } from './layout-model.js';
import { EN_MESSAGES, type Messages } from './messages.js';

// V-42 contract, section 2: the property panel's align and distribute buttons as a pure model.
// Each button runs one existing arrange command (M2 contract, section 4.3) on the selection. V-151's
// second line adds "Tidy up" and the fields of the space between the columns and between the rows.

/** One button: its test ID (also its icon's name), accessible name, tooltip and command. */
export type AlignButton = Readonly<{
  testId: string;
  label: string;
  title: string;
  /** Null when the button is disabled (V42-U3). */
  command: Command | null;
}>;

const ALIGNS = [
  'left',
  'hcenter',
  'right',
  'top',
  'vcenter',
  'bottom',
] as const satisfies readonly AlignEdge[];

const DISTRIBUTES = [
  ['horizontal', 'align.distributeHorizontal'],
  ['vertical', 'align.distributeVertical'],
] as const satisfies readonly (readonly [DistributeAxis, string])[];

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
  return isGroupLike(parent) && laidOut(document, parent);
}

/** Which buttons apply to `selection` (V42-U3); `tidy` is V-151's second line (V151-R3). */
export function alignEnabled(
  document: DocumentV8,
  selection: readonly string[],
): Readonly<{ align: boolean; distribute: boolean; tidy: boolean }> {
  const none = { align: false, distribute: false, tidy: false };
  const listed = new Set(selection);
  const roots = selection.flatMap((id) => {
    const node = document.nodes[id];
    return node === undefined || ancestorsOf(document, node).some((entry) => listed.has(entry.id))
      ? []
      : [node];
  });
  const first = roots[0];
  if (first === undefined) return none;
  // Layers of one group line up with each other, wherever a layout then puts the group.
  const inOneGroup =
    roots.length > 1 &&
    !inAutoLayout(document, first) &&
    roots.every((node) => node.parent === first.parent);
  if (!inOneGroup && roots.some((node) => laidOut(document, node))) return none;
  const inFrame = ancestorsOf(document, first).some(
    ({ type }) => type === 'frame' || type === 'symbol' || type === 'symbolSet',
  );
  return {
    align: roots.length > 1 || inFrame,
    distribute: roots.length > 2,
    tidy: roots.length > 1,
  };
}

/** The six align and the two distribute buttons for `selection`, and "Tidy up" where it applies. */
export function alignButtons(
  document: DocumentV8,
  selection: readonly string[],
  keymap: readonly KeyBinding[],
  messages: Messages = EN_MESSAGES,
): Readonly<{
  align: readonly AlignButton[];
  distribute: readonly AlignButton[];
  tidy: AlignButton | null;
}> {
  const enabled = alignEnabled(document, selection);
  const names = (label: string, shortcut: string | null) => ({
    label,
    title: withShortcut(label, shortcut),
  });
  return {
    align: ALIGNS.map((edge) => ({
      testId: `align-${edge}`,
      ...names(messages[`align.${edge}`], shortcutFor(keymap, 'align', { edge })),
      command: enabled.align ? { type: 'alignNodes', ids: selection, edge } : null,
    })),
    distribute: DISTRIBUTES.map(([axis, key]) => ({
      testId: `distribute-${axis}`,
      ...names(messages[key], shortcutFor(keymap, 'distribute', { axis })),
      command: enabled.distribute ? { type: 'distributeNodes', ids: selection, axis } : null,
    })),
    tidy: enabled.tidy
      ? {
          testId: 'tidy-up',
          ...names(messages['align.tidy'], shortcutFor(keymap, 'tidy')),
          command: { type: 'tidyNodes', ids: selection },
        }
      : null,
  };
}

/** V151-P2: a spacing field's text as its command, or null when it is no number. */
export function spacingCommand(
  selection: readonly string[],
  axis: DistributeAxis,
  text: string,
): Command | null {
  const spacing = parseNumber(text);
  return spacing === null ? null : { type: 'spaceNodes', ids: selection, axis, spacing };
}
