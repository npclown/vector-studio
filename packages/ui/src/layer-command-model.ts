import type { EditorSnapshot } from '@vector-studio/react';

// V-156 contract, K3 and M1: when "Paste to replace", the quarter turns, "Resize to fit" and "Go to
// main component" do something, for the context menus and the command search.

type Document = EditorSnapshot['document'];

/** The editor state the rules read. */
export type LayerCommandInput = Pick<
  EditorSnapshot,
  'document' | 'selection' | 'pathEdit' | 'imageCrop' | 'gradientEdit'
>;

/** Whether the node `id` is locked, by itself or by an ancestor (V31-E2). */
export function lockedInTree(document: Document, id: string): boolean {
  for (let node = document.nodes[id]; node !== undefined; node = document.nodes[node.parent]) {
    if (node.locked === true) return true;
  }
  return false;
}

/** Whether a section may lie in `id`: a page or a section (V174-S2). */
export function isGround(document: Document, id: string): boolean {
  return document.pages.some((page) => page.id === id) || document.nodes[id]?.type === 'section';
}

/** Whether "Wrap in new section" takes `ids`: siblings on a page or in a section (V174-C2). */
export function wrapsInSection(document: Document, ids: readonly string[]): boolean {
  const parent = document.nodes[ids[0] ?? '']?.parent;
  return (
    parent !== undefined &&
    isGround(document, parent) &&
    ids.every((id) => document.nodes[id]?.parent === parent)
  );
}

/** Whether `id` is a frame, a component or a component set. */
export function isFrameNode(document: Document, id: string): boolean {
  const type = document.nodes[id]?.type;
  return type === 'frame' || type === 'symbol' || type === 'symbolSet';
}

/**
 * Whether `fitFrames` changes frames such as `id`: the rule of `isFittingFrame` in
 * `packages/editor-core/src/fit-command.ts` (V156-C4).
 */
export function isFittingFrame(document: Document, id: string): boolean {
  const node = document.nodes[id];
  if (node?.type !== 'frame' && node?.type !== 'symbol' && node?.type !== 'symbolSet') return false;
  if (node.children.length === 0 || ('autoLayout' in node && node.autoLayout !== undefined)) {
    return false;
  }
  const { layoutLimits, layoutPosition } = node as {
    layoutLimits?: unknown;
    layoutPosition?: string;
  };
  if (layoutLimits === undefined || layoutPosition === 'absolute') return true;
  const parent = document.nodes[node.parent];
  if (parent === undefined || !('autoLayout' in parent) || parent.autoLayout === undefined) {
    return true;
  }
  // Limits hold only while the frame's axes are its parent's.
  return node.rotation !== 0 && Math.abs(node.rotation) !== Math.PI;
}

/** Which of the commands do something with the selection (V156-K3). None turns a section (V174-E7). */
export function layerCommandsEnabled(
  input: LayerCommandInput,
): Readonly<{ replace: boolean; rotate: boolean; fit: boolean; goToMain: boolean }> {
  const { document, selection, pathEdit, imageCrop, gradientEdit } = input;
  if (pathEdit !== null || imageCrop !== null || gradientEdit !== null) {
    return { replace: false, rotate: false, fit: false, goToMain: false };
  }
  const free = selection.filter((id) => !lockedInTree(document, id));
  const only = selection.length === 1 ? document.nodes[selection[0]!] : undefined;
  return {
    // Whether anything was copied is not known here.
    replace: free.length > 0,
    rotate: free.some((id) => document.nodes[id]?.type !== 'section'),
    fit: free.some((id) => isFittingFrame(document, id)),
    goToMain: only?.type === 'instance' && document.nodes[only.symbol]?.type === 'symbol',
  };
}
