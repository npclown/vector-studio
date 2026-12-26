import type { FrameNodeV8, NodeV8 } from '@vector-studio/model';
import { describe, expect, it, vi } from 'vitest';
import { ExpansionCache } from '../../packages/editor-core/src/expansion.js';
import { InstanceSizes } from '../../packages/editor-core/src/instance-sizes.js';
import { TextLayoutCache } from '../../packages/editor-core/src/text.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { expansionOf, loaded, withNodes } from '../support/v124-layout.js';
import { open } from '../support/v125-detach.js';
import { SOURCES, boxed, relaid, write } from '../support/v125-layout.js';
import { hugging, row } from '../support/v125-stored.js';

// V125-A06 and A14, the timings of section 10 (docs/plans/viz-v125-layout-components-contract.md).
// They run only with V125_COST=1, by the command in docs/evidence/v125: beside other work they
// measure that work. Rerun them when `expansion.ts`,
// `auto-layout.ts`, `instance-sizes.ts` or the layout pass of `draft.ts` changes.

/** The cache with V-34's fake layouter, none of whose layouts is kept from another pass. */
function newCache(): ExpansionCache {
  const port = createFakeTextLayout();
  const layouts = new TextLayoutCache(port);
  return new ExpansionCache(undefined, {
    layout: (node) => layouts.layout(node),
    generation: () => port.generation,
  });
}

const median = (times: readonly number[]) => [...times].sort((a, b) => a - b)[2]!;

/** V34-Q8: 30 untimed passes, then the lowest of five medians of five. */
function timed(pass: (round: number) => number): number {
  for (let round = 0; round < 30; round += 1) pass(round);
  const medians = Array.from({ length: 5 }, (_, i) =>
    median(Array.from({ length: 5 }, (_value, j) => pass(30 + i * 5 + j))),
  );
  return Math.min(...medians);
}

/** An instance of the button, a hug row of an icon and a label, with `text` at `width`. */
const button = (id: string, text: string, width: number): NodeV8 => ({
  ...boxed(SOURCES, 'bS', [{ at: ['SLabel'], text }], { width }),
  id,
});

describe.runIf(process.env.V125_COST === '1')('V125-A06, A14 cost', () => {
  it('T1: one label in a button of a width set by hand', () => {
    const cache = newCache();
    const time = timed((round) => {
      const document = withNodes(SOURCES, { probe: button('probe', `Go ${round}`, 240) });
      const { roots, measures } = cache;
      const start = performance.now();
      expansionOf(document, cache);
      const spent = performance.now() - start;
      expect([cache.roots - roots, cache.measures - measures]).toEqual([1, 1]);
      return spent;
    });
    console.log(`V125-A06 T1: ${time.toFixed(3)} ms`);
    expect(time).toBeLessThanOrEqual(1);
  });

  it('T2: 1,000 buttons as wide as their own labels, on a new cache', () => {
    const buttons = Object.fromEntries(
      Array.from({ length: 1000 }, (_, i) => {
        const text = `Button number ${i}`;
        // 8 + 12 + 6 before the label, 8 after it, 10 a character and 5 a space.
        const width = 34 + 10 * (text.length - 2) + 5 * 2;
        return [`button${i}`, button(`button${i}`, text, width)];
      }),
    );
    const document = loaded(withNodes(SOURCES, buttons));
    const ids = Object.keys(buttons);
    const last = expansionOf(document, newCache(), 'button999').nodes.get('SLabel')!.frame;
    expect(last.x + last.width + 8).toBe(document.nodes.button999!.frame.width);
    const time = timed(() => {
      const cache = newCache();
      const start = performance.now();
      for (const id of ids) cache.expand(document, id);
      const spent = performance.now() - start;
      expect([cache.roots, cache.measures, cache.fallbacks]).toEqual([1000, 1000, 0]);
      return spent;
    });
    console.log(`V125-A06 T2: ${time.toFixed(1)} ms`);
    expect(time).toBeLessThanOrEqual(150);
  }, 60_000);

  /**
   * One command that changes the label of the button while `count` instances that hug, with their
   * own labels when `own` is true, sit in rows of ten.
   */
  const inRows = (count: number, own: boolean): number => {
    const nodes: Record<string, NodeV8> = {};
    const rows: Record<string, { autoLayout: object }> = {};
    for (let at = 0; at < count / 10; at += 1) {
      const id = `row${at}`;
      const ids = Array.from({ length: 10 }, (_, i) => `button${at * 10 + i}`);
      nodes[id] = row(id, 'page-1', ids);
      rows[id] = { autoLayout: { ...(nodes[id] as FrameNodeV8).autoLayout, gap: 10 } };
      for (const button of ids) {
        const changes = own ? [write(`Number ${button.slice(6)}`, 'SLabel')] : [];
        nodes[button] = hugging(SOURCES, button, id, 'bS', changes);
      }
    }
    const [page] = SOURCES.pages;
    const pages = [{ ...page!, children: [...page!.children, ...Object.keys(rows)] }];
    const document = loaded({ ...SOURCES, pages, nodes: { ...SOURCES.nodes, ...nodes } });
    const editor = open(relaid(document, rows));
    const rounds = vi.spyOn(InstanceSizes.prototype, 'measure');
    let length = 2;
    let last = 0;
    const time = timed((round) => {
      // Another width each time.
      const text = `${round % 2 === 0 ? 'Go' : 'Going'} ${round}`;
      rounds.mockClear();
      const start = performance.now();
      const result = editor.execute({ type: 'setText', id: 'SLabel', start: 0, end: length, text });
      const spent = performance.now() - start;
      expect(result.ok).toBe(true);
      ({ length } = text);
      const now = editor.getSnapshot().document.nodes.button0!.frame.width;
      expect(now === last).toBe(own && round > 0);
      last = now;
      // Every instance once.
      expect(rounds.mock.calls.map(([ids]) => ids.length)).toEqual([count]);
      return spent;
    });
    const { nodes: after } = editor.getSnapshot().document;
    const { width } = after[`button${count - 1}`]!.frame;
    const { width: component } = after.bS!.frame;
    expect(width === component).toBe(!own);
    rounds.mockRestore();
    return time;
  };

  it('T3: the label of a button whose 1,000 instances have their own, in 100 rows', () => {
    const many = inRows(1000, true);
    const few = inRows(100, true);
    console.log(`V125-A14 T3: ${many.toFixed(1)} ms, with 100 instances ${few.toFixed(1)} ms`);
    expect(many).toBeLessThanOrEqual(300);
    expect(few).toBeLessThanOrEqual(30);
  }, 120_000);

  it('T4: the same with 1,000 instances without changes', () => {
    const time = inRows(1000, false);
    console.log(`V125-A14 T4: ${time.toFixed(1)} ms`);
    expect(time).toBeLessThanOrEqual(60);
  }, 120_000);
});
