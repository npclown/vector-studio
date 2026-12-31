import {
  serializeDocument,
  validateDocument,
  type DocumentV8,
  type NodeV8,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import type { Editor } from '../../packages/editor-core/src/index.js';
import { documentOf } from '../support/v122-nested.js';
import { box, fill, stroke, valid } from '../support/v129-documents.js';
import { runSequences, start, STEPS } from '../support/v131-random.js';
import { polygon, randomRecipe } from '../support/v131-shapes.js';
import { expectOracle, sectionsOf } from '../support/v174-sections.js';

// V-174 contract (docs/plans/viz-v174-sections-contract.md), unit U1, V174-K2 and criterion A09:
// after every command of a random sequence of the document commands on a document with nested
// sections, the document is one that a reader takes, and what it draws is the oracle.

const PARTS = 2;

/** `start` with some layers of its page in sections, three deep. */
function sectioned(): DocumentV8 {
  const document = start((sides) => polygon(sides));
  const nodes: Record<string, NodeV8> = { ...document.nodes };
  const page = document.pages[0]!;
  const add = (id: string, parent: string, x: number, children: readonly string[]) => {
    nodes[id] = {
      ...{ id, name: 'Section', parent, type: 'section', children, ...box(x, x, 300, 200) },
      ...{ rotation: 0, constraints: { horizontal: 'start', vertical: 'start' }, opacity: 1 },
      ...{ visible: true, fills: [fill(0.8)], stroke: stroke(2), effects: [] },
      blendMode: 'passThrough',
    } as unknown as NodeV8;
    for (const child of children) nodes[child] = { ...nodes[child]!, parent: id };
  };
  add('third', 'second', 10, ['same', 'words']);
  add('second', 'first', 20, ['frame', 'rect', 'third']);
  add('first', page.id, 30, ['group', 'second', 'union']);
  const held = new Set(['same', 'words', 'frame', 'rect', 'group', 'union']);
  const children = [...page.children.filter((id) => !held.has(id)), 'first'];
  return valid({
    ...{ ...document, nodes },
    pages: [{ ...page, children }, ...document.pages.slice(1)],
  });
}

describe('V174-A09 random sequences of every document command (K2)', () => {
  it.each(Array.from({ length: PARTS }, (_, part) => part + 1))(
    `keep the document and its drawing right, part %i of ${PARTS}`,
    { timeout: 120_000 },
    (part) => {
      let [steps, sections, moved] = [0, 0, 0];
      let last: DocumentV8 | null = null;
      const check = (editor: Editor, at: string) => {
        const document = documentOf(editor);
        steps += 1;
        // A refused command changes nothing, so the last answer stands.
        if (document === last) return;
        last = document;
        const read = validateDocument(JSON.parse(serializeDocument(document)));
        expect(read.ok ? null : `${read.code} ${read.path}`, at).toBeNull();
        const held = sectionsOf(document);
        sections += held.length;
        moved += held.filter(({ children }) => children.some((id) => id.startsWith('n'))).length;
        expectOracle(document, at);
      };
      runSequences(sectioned(), 1740 + part, randomRecipe, check);
      expect(steps).toBe(STEPS);
      // Most sections last, and layers that the commands made come to lie in them. How
      // many follows from the seed, and changes with every command that joins the sequences.
      expect(sections).toBeGreaterThan(STEPS);
      expect(moved).toBeGreaterThan(25);
    },
  );
});
