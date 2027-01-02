import type { DocumentV8, TextNodeV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { layoutFrame } from '../../packages/editor-core/src/auto-layout.js';
import { Draft } from '../../packages/editor-core/src/draft.js';
import { TextLayoutCache } from '../../packages/editor-core/src/text.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import {
  BASELINE,
  box,
  docOf,
  ROOM,
  row,
  shape,
  sizing,
  stroke,
  words,
} from '../support/v169-layout.js';

// V-169 contract (docs/plans/viz-v169-layout-baseline-strokes-stacking-contract.md), V169-A09: the
// row of V78-A09 with every tenth participant a text, plain, with `baseline` and with
// `strokesInLayout`. The passes before WARM_UP run code the engine has not optimized yet, the
// `baseline` row's for longer (V169-Q11). The medians have little room, so only the recorded
// sequential command (docs/evidence/v169) sets V169_COST and checks the ratio; beside other work
// this logs.

const WARM_UP = 100;
const COUNTED = 100;

describe('V169-A09 cost', () => {
  it('lays out 1,000 participants on the baselines of 100 texts', () => {
    const page = (layout: object): DocumentV8 =>
      docOf({
        f: row(
          { gap: 2, wrap: true, ...layout },
          Object.fromEntries(
            Array.from({ length: 1000 }, (_, i) => [
              `r${i}`,
              i % 10 === 0 ? words('ab', 10 + (i % 7)) : shape(20, 20),
            ]),
          ),
          { frame: box(0, 0, 500, 50), stroke: stroke(4), ...sizing('fixed', 'hug') },
        ),
      });
    // The editor's own cache, warm as after a first layout.
    const layouts = new TextLayoutCache(createFakeTextLayout());
    const measure = (node: TextNodeV8) => layouts.layout(node);
    const documents = { plain: page({}), baseline: page(BASELINE), strokes: page(ROOM) };
    const times = { plain: [] as number[], baseline: [] as number[], strokes: [] as number[] };
    const names = ['plain', 'baseline', 'strokes'] as const;
    for (let pass = 0; pass < WARM_UP + COUNTED; pass += 1) {
      for (const name of names) {
        const draft = new Draft(documents[name]);
        const start = performance.now();
        layoutFrame({ tree: draft, measure }, 'f');
        if (pass >= WARM_UP) times[name].push(performance.now() - start);
      }
    }
    const [plain, baseline, strokes] = names.map(
      (name) => times[name].sort((a, b) => a - b)[times[name].length >> 1]!,
    ) as [number, number, number];
    console.log(
      `V169-A09 1000 participants, median of ${COUNTED}: plain ${plain.toFixed(3)} ms, baseline ${baseline.toFixed(3)} ms (${(baseline / plain).toFixed(2)}), strokes ${strokes.toFixed(3)} ms (${(strokes / plain).toFixed(2)})`,
    );
    if (process.env.V169_COST === '1') expect(baseline / plain).toBeLessThanOrEqual(1.5);
  }, 30_000);
});
