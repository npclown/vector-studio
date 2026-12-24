import type { DocumentV8, Editor } from '@vector-studio/editor-core';
import type { PersistenceEnvelope } from '@vector-studio/model';
import { loadEnvelope, type RestoreResult } from './m5-persistence';

// V-51 contract (docs/plans/viz-v51-new-document-contract.md): the studio's blank document, kept
// free of React and the DOM. The button and its question are in v51-new-file-button.tsx.

/** The document a new editor starts with (V51-H2). */
const BLANK: DocumentV8 = {
  schemaVersion: 8,
  id: 'node-1',
  pages: [{ id: 'node-2', name: 'Page 1', children: [] }],
  nodes: {},
};
export const BLANK_ENVELOPE: PersistenceEnvelope = {
  document: BLANK,
  lastOpenPageId: BLANK.pages[0]!.id,
};
/** The camera of a new document. */
export const ORIGIN_CAMERA = { position: { x: 0, y: 0 }, zoom: 1 };

const withoutIds = (document: DocumentV8): string =>
  JSON.stringify({
    ...document,
    id: '',
    pages: document.pages.map((page) => ({ ...page, id: '' })),
  });

/** V51-H2: whether `document` is the one the studio starts with, IDs aside. */
export function isBlankDocument(document: DocumentV8): boolean {
  return withoutIds(document) === withoutIds(BLANK);
}

/**
 * V51-H4: loads the blank document and returns the camera to the origin at 100%. A document that
 * is blank already stays, with its undo history (V51-H2). A refused load changes nothing.
 */
export function startNewDocument(editor: Editor): RestoreResult {
  if (!isBlankDocument(editor.getSnapshot().document)) {
    const loaded = loadEnvelope(editor, BLANK_ENVELOPE);
    if (!loaded.ok) return loaded;
  }
  const moved = editor.execute({ type: 'setViewport', camera: ORIGIN_CAMERA });
  return moved.ok ? moved : { ok: false, code: moved.code, path: moved.path ?? '' };
}
