import type { DocumentV8, NodeV8 } from '@vector-studio/model';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
} from '../../packages/editor-core/src/index.js';
import type { Expansion } from '../../packages/editor-core/src/expansion.js';
import { createFakeTextLayout } from './fake-text-layout.js';
import { expansionOf, loaded } from './v124-layout.js';

// V-125: an instance `probe` detached in each of the ways there are, and the picture before and
// after.

export type Layer = readonly [name: string, look: unknown];
// The first layout of the frame can change the last bit beside a rotated layer.
export const look = ({ frame, visible, rotation }: NodeV8) => ({
  frame: Object.values(frame).map((at) => Number(at.toFixed(9))),
  visible,
  rotation,
});
/** The layers an expansion shows, in paint order. */
export const content = (document: DocumentV8, { nodes, nested }: Expansion): Layer[] =>
  [...nodes.values()].flatMap((node): Layer[] => {
    const inner = nested.get(node.id);
    return [[node.name, look(node)], ...(inner === undefined ? [] : content(document, inner))];
  });
/** The same of the layers below `id`, of which some instances may be frames now. */
export const below = (document: DocumentV8, id: string): Layer[] => {
  const node = document.nodes[id]!;
  if (!('children' in node)) return [];
  return node.children.flatMap((child): Layer[] => {
    const layer = document.nodes[child]!;
    const inside =
      layer.type === 'instance'
        ? content(document, expansionOf(document, undefined, child))
        : below(document, child);
    return [[layer.name, look(layer)], ...inside];
  });
};
export const open = (document: DocumentV8): Editor =>
  createEditor({
    document,
    ids: createCounterIdSource('n'),
    textLayout: createFakeTextLayout(),
  });
export const run = (editor: Editor, command: Command): DocumentV8 => {
  const result = editor.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return editor.getSnapshot().document;
};
const EMPTY = loaded({
  schemaVersion: 8,
  id: 'other',
  pages: [{ id: 'page-1', name: 'Page 1', children: [] }],
  nodes: {},
});
/** `probe` detached by the command, by deleting its component and by a paste elsewhere. */
export const detaches = (
  document: DocumentV8,
  source: string,
): (readonly [DocumentV8, string])[] => {
  const from = open(document);
  run(from, { type: 'copy', ids: ['probe'] });
  const text = from.query({ type: 'clipboard' }) as string;
  const pasted = run(open(EMPTY), { type: 'paste', text });
  return [
    [run(open(document), { type: 'detachInstances', ids: ['probe'] }), 'probe'],
    [run(open(document), { type: 'deleteNodes', ids: [source] }), 'probe'],
    [pasted, pasted.pages[0]!.children[0]!],
  ];
};
