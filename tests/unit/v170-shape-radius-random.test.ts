import type { DocumentV8, ShapeRecipe } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { documentOf } from '../support/v122-nested.js';
import { runSequences, start, STEPS } from '../support/v131-random.js';
import { expectInStep, polygon, randomRecipe } from '../support/v131-shapes.js';

// V-170 unit U2 (docs/plans/viz-v170-corner-smoothing-rounded-polygons-contract.md), criterion
// V170-A12: after every command of a random sequence of all document commands, and its undo and
// redo, each rounded polygon of the document and of its instances has G's points for its frame.

const PARTS = 4;

/** Half the recipes are polygons with a radius, a few of them too large for the shape. */
function recipe(next: () => number): ShapeRecipe {
  const other = randomRecipe(next);
  if (next() < 0.5) return other;
  const { flipX, flipY } = other;
  const flips = { ...(flipX && { flipX }), ...(flipY && { flipY }) };
  return polygon(3 + Math.floor(next() * 12), { radius: 10 ** (next() * 3 - 1), ...flips });
}

const rounded = (document: DocumentV8): number =>
  Object.values(document.nodes).filter(
    (node) => node.type === 'path' && node.shape?.kind === 'polygon' && !!node.shape.radius,
  ).length;

describe('V170-A12 random sequences of every document command (P4)', () => {
  const document = start((sides) => polygon(sides, { radius: sides }));

  it.each(Array.from({ length: PARTS }, (_, part) => part + 1))(
    `leave each rounded polygon in step with its frame, part %i of ${PARTS}`,
    { timeout: 120_000 },
    (part) => {
      let seen = 0;
      runSequences(document, 1700 + part, recipe, (editor, at) => {
        const after = documentOf(editor);
        expectInStep(after, at);
        seen += rounded(after);
        if (editor.getSnapshot().history.undoDepth === 0) return;
        for (const type of ['undo', 'redo'] as const) {
          expect(editor.execute({ type }).ok).toBe(true);
          expectInStep(documentOf(editor), `${at} ${type}`);
        }
        expect(documentOf(editor)).toEqual(after);
      });
      expect(seen).toBeGreaterThan(STEPS * 5);
    },
  );
});
