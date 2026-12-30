import {
  plainStroke,
  sidedStroke,
  strokeSideWidths,
  type DocumentV8,
  type NodeV8,
} from '@vector-studio/react';
import { strokeOf } from './appearance-model.js';
import { EN_MESSAGES, type Messages } from './messages.js';

// V-102 contract (docs/plans/viz-v102-select-same-contract.md), sections 2 and 3: the pure side of
// the context menu's "Select same ..." items. It reads the document and names the layers to
// select; the menu sends them with the existing `setSelection`.

/** What two layers can share (V102-P1 to P6), in the menu's order. */
export type SameProperty = 'fill' | 'stroke' | 'effect' | 'font' | 'text' | 'component';

export const SAME_PROPERTIES: readonly SameProperty[] = [
  'fill',
  'stroke',
  'effect',
  'font',
  'text',
  'component',
];

/** One menu item: test ID `context-select-same-<property>`. */
export type SelectSameAction = Readonly<{
  property: SameProperty;
  label: string;
  /** The selected layer first, then the matching layers in the layer list's order; null when no other layer matches. */
  ids: readonly string[] | null;
}>;

/** A value as text that does not depend on the order of its keys. */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${stable(entry)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** V102-P1: the visible fills, bottom first; a text's one colour counts as one plain fill. */
function fillKey(node: NodeV8): string | null {
  if (node.type === 'text') {
    const colors = new Set(node.runs.map((run) => stable(run.color)));
    if (colors.size !== 1) return null;
    return stable([{ paint: node.runs[0]!.color, opacity: 1, blendMode: 'normal' }]);
  }
  if (!('fills' in node)) return null;
  const fills = node.fills
    .filter((fill) => fill.visible)
    .map(({ paint, opacity, blendMode }) => ({ paint, opacity, blendMode }));
  return fills.length === 0 ? null : stable(fills);
}

/** V102-P2: every stroke, bottom first, by paint, width or side widths, position and dashes. */
function strokeKey(node: NodeV8): string | null {
  const first = strokeOf(node);
  if (first === null) return null;
  const more = 'moreStrokes' in node ? (node.moreStrokes ?? []) : [];
  return stable(
    [first, ...more].map((stroke) => ({
      color: stroke.color,
      // V167-S3: sides that are all equal, or on a layer without sides, are one width.
      width: sidedStroke(stroke, node.type)
        ? strokeSideWidths(stroke)
        : plainStroke(stroke, node.type).width,
      align: stroke.align ?? 'center',
      dash: stroke.dash,
    })),
  );
}

/** V102-P3: the visible effects, in order. */
function effectKey(node: NodeV8): string | null {
  const effects = node.effects.filter((effect) => effect.visible);
  return effects.length === 0 ? null : stable(effects);
}

/** V102-P4: the fonts a text uses (family, weight, italic), whatever their order and sizes. */
function fontKey(node: NodeV8): string | null {
  if (node.type !== 'text') return null;
  const fonts = new Set(
    node.runs.map((run) => stable([run.family, run.weight ?? 400, run.italic === true])),
  );
  return [...fonts].sort().join('|');
}

/**
 * V102-P5: font, size, letter spacing and both line heights (V161-H6) of a text whose runs agree in them, each run's
 * letter spacing being its own or the text's (V161-R7).
 */
function textKey(node: NodeV8): string | null {
  if (node.type !== 'text') return null;
  const runs = new Set(
    node.runs.map((run) =>
      stable([
        run.family,
        run.size,
        run.weight ?? 400,
        run.italic === true,
        run.letterSpacing ?? node.letterSpacing,
      ]),
    ),
  );
  if (runs.size !== 1) return null;
  return stable([[...runs][0], node.lineHeight, node.lineHeightPx ?? null]);
}

/** V102-P6: the component of an instance. */
function componentKey(node: NodeV8): string | null {
  return node.type === 'instance' ? node.symbol : null;
}

const KEYS: Readonly<Record<SameProperty, (node: NodeV8) => string | null>> = {
  fill: fillKey,
  stroke: strokeKey,
  effect: effectKey,
  font: fontKey,
  text: textKey,
  component: componentKey,
};

/**
 * The key of `node` for `property`: two layers share the property when their keys are equal. Null
 * when the layer does not have it (no visible fill, no stroke, not a text, ...).
 */
export function sameKey(node: NodeV8, property: SameProperty): string | null {
  return KEYS[property](node);
}

/**
 * V102-S1: the layers of the active page that can be selected, at any depth, in the layer list's
 * order (front first, a container before its content). A hidden or locked layer is left out with
 * everything inside it, and so is what lies in a boolean, which is not drawn (V129-L5). Instance
 * content is no document node and is not listed.
 */
function candidates(document: DocumentV8, activePage: string): NodeV8[] {
  const page = document.pages.find((entry) => entry.id === activePage);
  const found: NodeV8[] = [];
  const visit = (ids: readonly string[]) => {
    for (let index = ids.length - 1; index >= 0; index -= 1) {
      const node = document.nodes[ids[index]!];
      if (node === undefined || !node.visible || node.locked === true) continue;
      found.push(node);
      if ('children' in node && node.type !== 'boolean') visit(node.children);
    }
  };
  visit(page?.children ?? []);
  return found;
}

/**
 * V102-M1: the "Select same ..." items for the selection. Empty unless exactly one layer is
 * selected. One item for each property that layer has; its `ids` are null when no other layer of
 * the page shares it.
 */
export function selectSameActions(
  document: DocumentV8,
  activePage: string,
  selection: readonly string[],
  messages: Messages = EN_MESSAGES,
): readonly SelectSameAction[] {
  if (selection.length !== 1) return [];
  const reference = document.nodes[selection[0]!];
  if (reference === undefined) return [];
  const inside = (node: NodeV8, containers: ReadonlySet<string>): boolean => {
    for (let up = document.nodes[node.parent]; up !== undefined; up = document.nodes[up.parent]) {
      if (containers.has(up.id)) return true;
    }
    return false;
  };
  // V102-S2: the selected layer stays selected, so the layers around it and inside it are out.
  const around = new Set<string>();
  for (let up = document.nodes[reference.parent]; up; up = document.nodes[up.parent]) {
    around.add(up.id);
  }
  const own = new Set([reference.id]);
  let others: NodeV8[] | null = null;
  const actions: SelectSameAction[] = [];
  for (const property of SAME_PROPERTIES) {
    const key = sameKey(reference, property);
    if (key === null) continue;
    others ??= candidates(document, activePage).filter(
      (node) => node.id !== reference.id && !around.has(node.id) && !inside(node, own),
    );
    // V102-S2: of two matches inside each other the outer one is taken (a container comes first).
    const taken = new Set<string>();
    for (const node of others) {
      if (sameKey(node, property) === key && !inside(node, taken)) taken.add(node.id);
    }
    actions.push({
      property,
      label: messages[`menu.selectSame.${property}`],
      ids: taken.size === 0 ? null : [reference.id, ...taken],
    });
  }
  return actions;
}
