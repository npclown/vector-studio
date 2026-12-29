import type {
  Command,
  CommandResult,
  DocumentV8,
  EditorErrorCode,
  NodeV8,
  SymbolNodeV8,
} from '@vector-studio/react';
import { EN_MESSAGES, type MessageKey, type Messages } from './messages.js';

// V-101 contract, sections 3 and 4: the pure side of the component list and of the Instance
// section's Component menu. A component is a symbol outside a set, or a set.

/** One component of the document. */
export type ComponentRow = Readonly<{
  /** The symbol's ID, or the set's. */
  id: string;
  name: string;
  /** The name as shown: with ` (<page name>)` for a component of another page than the active. */
  label: string;
  /** The ID of the component's page. */
  page: string;
}>;

const nodeAt = (document: DocumentV8, id: string): NodeV8 | undefined =>
  Object.hasOwn(document.nodes, id) ? document.nodes[id] : undefined;

/**
 * V101-L1: the document's components in `pages` order, then front first in each page's tree (a
 * container before its content), as the layer list.
 */
export function componentRows(document: DocumentV8, activePage: string): readonly ComponentRow[] {
  const rows: ComponentRow[] = [];
  for (const page of document.pages) {
    const visit = (ids: readonly string[]) => {
      for (const id of [...ids].reverse()) {
        const node = nodeAt(document, id);
        if (node === undefined) continue;
        if (node.type === 'symbol' || node.type === 'symbolSet') {
          rows.push({
            id,
            name: node.name,
            label: page.id === activePage ? node.name : `${node.name} (${page.name})`,
            page: page.id,
          });
        } else if ('children' in node) {
          visit(node.children);
        }
      }
    };
    visit(page.children);
  }
  return rows;
}

/** The source a component places: the symbol itself, or a set's default variant, its first. */
function sourceOfComponent(document: DocumentV8, id: string): SymbolNodeV8 | null {
  let node = nodeAt(document, id);
  if (node?.type === 'symbolSet') node = nodeAt(document, node.children[0] ?? '');
  return node?.type === 'symbol' ? node : null;
}

/** The part of the editor's snapshot the placement reads. */
export type ComponentView = Readonly<{
  scope?: string | null;
  viewport: Readonly<{ position: Readonly<{ x: number; y: number }>; zoom: number }>;
  viewportSize: Readonly<{ width: number; height: number }> | null;
}>;

/**
 * V101-L2: `createInstance` of component `id` with the source's size, centred on the viewport's
 * centre in whole units; without a viewport size, or for an ID that names no component, no
 * `frame` (the editor's default place, or its refusal). V122-U1: while a component is the scope, it
 * is the instance's `parent`; the place stays the view's centre.
 */
export function insertComponentCommand(
  document: DocumentV8,
  id: string,
  view: ComponentView,
): Command {
  const source = sourceOfComponent(document, id);
  const size = view.viewportSize;
  const scope = view.scope ?? null;
  const into =
    scope !== null && nodeAt(document, scope)?.type === 'symbol' ? { parent: scope } : {};
  if (source === null || size === null) return { type: 'createInstance', symbol: id, ...into };
  const { width, height } = source.frame;
  const { position, zoom } = view.viewport;
  return {
    type: 'createInstance',
    symbol: id,
    frame: {
      x: Math.round(position.x + size.width / (2 * zoom) - width / 2),
      y: Math.round(position.y + size.height / (2 * zoom) - height / 2),
      width,
      height,
    },
    ...into,
  };
}

const REFUSALS: Readonly<Partial<Record<EditorErrorCode, MessageKey>>> = {
  'editor.symbol-cycle': 'refusal.componentInItself',
  'document.symbol-cycle': 'refusal.componentInItself',
  'editor.nested-symbol': 'refusal.componentNested',
  'editor.not-a-symbol': 'refusal.componentNeeded',
  'document.invalid-symbol': 'refusal.componentInvalid',
};

/** V122-U1, V145-W3: the words of a refusal whose code names a symbol, else null. */
export function componentNotice(
  result: CommandResult | null,
  messages: Messages = EN_MESSAGES,
): string | null {
  const key = result === null || result.ok ? undefined : REFUSALS[result.code];
  return key === undefined ? null : messages[key];
}

/** V101-S1: the component of instance `id`: its source's set, else its source; null for none. */
export function componentOfInstance(document: DocumentV8, id: string): string | null {
  const instance = nodeAt(document, id);
  return instance?.type === 'instance' ? componentOfSource(document, instance.symbol) : null;
}

/** The component that symbol `id` belongs to: its set, else itself; null for none. */
export function componentOfSource(document: DocumentV8, id: string): string | null {
  const source = nodeAt(document, id);
  if (source?.type !== 'symbol') return null;
  return nodeAt(document, source.parent)?.type === 'symbolSet' ? source.parent : source.id;
}

/** Choosing component `symbol` for instance `id`: `swapInstance`. */
export const swapInstanceCommand = (id: string, symbol: string): Command => ({
  type: 'swapInstance',
  id,
  symbol,
});
