import type { DocumentV8 } from '@vector-studio/model';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import type { DocumentCommand } from '../../packages/editor-core/src/index.js';
import { checkScopedProjectionForTesting } from '../../packages/editor-core/src/projector.js';
import { instance, symbol } from '../support/v122-nested.js';
import { bool, box, documentWith, fill } from '../support/v129-documents.js';
import { drawing, editorOn, equalOf } from '../support/v129-oracle.js';

// V129-A10, the timings T5 and T6 of C3 (docs/plans/viz-v129-editable-booleans-contract.md). They
// run only with V129_COST=1, by the command in docs/evidence/v129. Rerun them when the projector's
// boolean path, `boolean-path.ts`, `boolean-result.ts` or the engine under `boolean/` changes.

/** T1's boolean: the union of two ellipses. */
const pair = (id: string, x = 0, y = 0) =>
  bool(
    {
      [`${id}a`]: { type: 'ellipse', ...box(0, 0, 100, 80) },
      [`${id}b`]: { type: 'ellipse', ...box(30, 20, 90, 90) },
    },
    { ...box(x, y, 120, 110), op: 'union', fills: [fill(1)] },
  );

const middle = (times: readonly number[]) => [...times].sort((a, b) => a - b)[2]!;
const text = (times: readonly number[]) => times.map((time) => time.toFixed(2)).join(' ');
const timed = (act: () => void): number => {
  const start = performance.now();
  act();
  return performance.now() - start;
};

describe.runIf(process.env.V129_COST === '1')('V129-A10 cost of drawing', () => {
  // The unit tests' check projects the whole page again at every change.
  beforeAll(() => checkScopedProjectionForTesting(false));
  afterAll(() => checkScopedProjectionForTesting(true));

  it('T5: the first projection of 1,000 instances of their own sizes, within 2,000 ms', () => {
    const page = documentWith({
      s: symbol({ b: pair('b') }, box(0, 0, 120, 110)),
      ...Object.fromEntries(
        Array.from({ length: 1000 }, (_, i) => [
          `i${i}`,
          instance('s', box(200 * (i % 40), 200 + 200 * Math.floor(i / 40), 121 + i / 10, 111)),
        ]),
      ),
    });
    const equal = equalOf(page);
    // From a document to an attached renderer, with caches that hold nothing.
    const open = (document: DocumentV8, runs: number) => {
      let editor = null as ReturnType<typeof editorOn> | null;
      const spent = timed(() => drawing((editor = editorOn(document))));
      expect(internalsOf(editor!).booleans.runs).toBe(runs);
      return spent;
    };
    const pass = () => [open(page, 1001), open(equal, 0)] as const;
    const first = pass();
    const passes = Array.from({ length: 5 }, pass);
    const more = middle(passes.map(([own, other]) => own - other));
    console.log(
      `V129-A10 T5: ${more.toFixed(0)} ms above (${text(passes.map(([own]) => own))}; ` +
        `equal ${text(passes.map(([, other]) => other))}; first ${text(first)})`,
    );
    expect(more).toBeLessThanOrEqual(2000);
  }, 60_000);

  it('T6: a gesture update beside 200 other booleans, within 4 ms', () => {
    const page = documentWith(
      Object.fromEntries(
        Array.from({ length: 201 }, (_, i) => [
          `p${i}`,
          pair(`p${i}`, 200 * (i % 20), 200 * Math.floor(i / 20)),
        ]),
      ),
    );
    const dragging = (document: DocumentV8, id: string, runs: number) => {
      const editor = editorOn(document);
      drawing(editor);
      const { gesture, booleans } = internalsOf(editor);
      gesture.begin();
      let step = 0;
      return () => {
        step += 1;
        const move: DocumentCommand = { type: 'nudgeNodes', ids: [id], dx: step / 8, dy: 0 };
        const before = booleans.runs;
        const spent = timed(() => expect(gesture.replace([move]).ok).toBe(true));
        expect(booleans.runs - before).toBe(runs);
        return spent;
      };
    };
    const own = dragging(page, 'p0b', 1);
    const other = dragging(equalOf(page), 'p0', 0);
    const pass = () => [own(), other()] as const;
    const first = Array.from({ length: 5 }, pass);
    for (let round = 5; round < 30; round += 1) pass();
    const passes = Array.from({ length: 5 }, pass);
    const more = middle(passes.map(([mine, equal]) => mine - equal));
    console.log(
      `V129-A10 T6: ${more.toFixed(2)} ms above (${text(passes.map(([mine]) => mine))}; ` +
        `equal ${text(passes.map(([, equal]) => equal))}; ` +
        `first ${text(first.map(([mine]) => mine))}, equal ${text(first.map(([, equal]) => equal))})`,
    );
    expect(more).toBeLessThanOrEqual(4);
  });
});
