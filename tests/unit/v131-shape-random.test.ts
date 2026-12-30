import { describe, expect, it } from 'vitest';
import { documentOf } from '../support/v122-nested.js';
import { runSequences, start, STEPS } from '../support/v131-random.js';
import { expectInStep, polygon, randomRecipe } from '../support/v131-shapes.js';

// V-131 unit U1 (docs/plans/viz-v131-editable-polygons-arcs-contract.md), criterion V131-A07:
// after every command of a random sequence of all document commands, each recipe path of the
// document and of its instances is in step. The commands are in `tests/support/v131-random.ts`.

const PARTS = 4;

describe('V131-A07 random sequences of every document command (S3)', () => {
  const document = start((sides) => polygon(sides));

  it.each(Array.from({ length: PARTS }, (_, part) => part + 1))(
    `leave each recipe path in step, part %i of ${PARTS}`,
    { timeout: 60_000 },
    (part) => {
      let seen = 0;
      runSequences(document, 1310 + part, randomRecipe, (editor, at) => {
        seen += expectInStep(documentOf(editor), at);
      });
      // Most recipes last through a sequence.
      expect(seen).toBeGreaterThan(STEPS * 10);
    },
  );
});
