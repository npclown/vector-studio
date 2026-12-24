import { describe, expect, it } from 'vitest';
import { createCounterIdSource, createEditor } from '../../packages/editor-core/src/index.js';
import {
  pageDropCommand,
  pageGapAt,
  pageKeyStep,
  pageStepCommand,
  type Span,
} from '../../packages/ui/src/page-drag.js';

// V-97 contract (docs/plans/viz-v97-page-reorder-contract.md), V97-A1: the model of reordering
// pages in `PageList`. The pointer and key handling is covered by tests/v97-page-reorder.

/** `count` entries 20 px long, 8 px apart, from 100. */
const spans = (count: number): Span[] =>
  Array.from({ length: count }, (_, index) => ({
    start: 100 + index * 28,
    end: 120 + index * 28,
  }));
const pages = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `p${index}` }));
const key = (name: string, held: Partial<Record<'alt' | 'ctrl' | 'meta' | 'shift', boolean>>) => ({
  key: name,
  altKey: held.alt ?? false,
  ctrlKey: held.ctrl ?? false,
  metaKey: held.meta ?? false,
  shiftKey: held.shift ?? false,
});

describe('V97-A1 the gap under the pointer (V97-D1)', () => {
  it('is after every entry whose middle the pointer has passed', () => {
    const list = spans(4);
    // Dragging an entry that is beside none of the probed gaps would hide nothing: use -2.
    const gaps = [0, 105, 110, 115, 124, 138, 139, 166, 193, 194, 500].map((position) =>
      pageGapAt(list, -2, position),
    );
    expect(gaps).toEqual([0, 0, 1, 1, 1, 2, 2, 3, 3, 4, 4]);
  });

  it('is no target beside the dragged entry, and the nearest gap is not replaced', () => {
    for (let count = 1; count <= 4; count += 1) {
      for (let dragged = 0; dragged < count; dragged += 1) {
        const found = Array.from({ length: count + 1 }, (_, gap) =>
          // Just before the middle of entry `gap`, or past the last entry.
          pageGapAt(spans(count), dragged, 100 + gap * 28 + (gap === count ? 0 : 9)),
        );
        expect(found, `${count} entries, dragging ${dragged}`).toEqual(
          Array.from({ length: count + 1 }, (_, gap) =>
            gap === dragged || gap === dragged + 1 ? null : gap,
          ),
        );
      }
    }
    expect(pageGapAt([], 0, 10)).toBeNull();
  });
});

describe('V97-A1 the command of a drop and of a key (V97-D3, D4)', () => {
  it('gives every drop the order the gap shows, through the real command', () => {
    for (let count = 1; count <= 4; count += 1) {
      for (let from = 0; from < count; from += 1) {
        for (let gap = 0; gap <= count; gap += 1) {
          const target = createEditor({ ids: createCounterIdSource('n') });
          for (let added = 1; added < count; added += 1) target.execute({ type: 'addPage' });
          const ids = target.getSnapshot().document.pages.map((page) => page.id);
          const command = pageDropCommand(
            ids.map((id) => ({ id })),
            ids[from]!,
            gap,
          );
          const label = `${count} pages, ${from} to gap ${gap}`;
          if (gap === from || gap === from + 1) {
            expect(command, label).toBeNull();
            continue;
          }
          const depth = target.getSnapshot().history.undoDepth;
          expect(target.execute(command!).ok, label).toBe(true);
          // The entries before the gap stay before the page, the others after it.
          const expected = [
            ...ids.slice(0, gap).filter((id) => id !== ids[from]),
            ids[from]!,
            ...ids.slice(gap).filter((id) => id !== ids[from]),
          ];
          const after = target.getSnapshot();
          expect(
            after.document.pages.map((page) => page.id),
            label,
          ).toEqual(expected);
          expect(after.history.undoDepth, label).toBe(depth + 1);
          expect(after.activePage, label).toBe(ids[0]);
        }
      }
    }
  });

  it('refuses an unknown page and a gap outside the list', () => {
    expect(pageDropCommand(pages(3), 'zz', 0)).toBeNull();
    expect(pageDropCommand(pages(3), 'p0', 4)).toBeNull();
    expect(pageDropCommand(pages(3), 'p0', -1)).toBeNull();
    expect(pageDropCommand(pages(3), 'p0', 2.5)).toBeNull();
  });

  it('steps the first, a middle and the last page, and stops at the ends', () => {
    expect(pageStepCommand(pages(3), 'p0', -1)).toBeNull();
    expect(pageStepCommand(pages(3), 'p0', 1)).toEqual({ type: 'movePage', id: 'p0', index: 1 });
    expect(pageStepCommand(pages(3), 'p1', -1)).toEqual({ type: 'movePage', id: 'p1', index: 0 });
    expect(pageStepCommand(pages(3), 'p1', 1)).toEqual({ type: 'movePage', id: 'p1', index: 2 });
    expect(pageStepCommand(pages(3), 'p2', -1)).toEqual({ type: 'movePage', id: 'p2', index: 1 });
    expect(pageStepCommand(pages(3), 'p2', 1)).toBeNull();
    expect(pageStepCommand(pages(1), 'p0', 1)).toBeNull();
    expect(pageStepCommand(pages(3), 'zz', 1)).toBeNull();
  });

  it('reads Alt with an arrow as a step, and nothing else', () => {
    expect(pageKeyStep(key('ArrowUp', { alt: true }))).toBe(-1);
    expect(pageKeyStep(key('ArrowLeft', { alt: true }))).toBe(-1);
    expect(pageKeyStep(key('ArrowDown', { alt: true }))).toBe(1);
    expect(pageKeyStep(key('ArrowRight', { alt: true }))).toBe(1);
    expect(pageKeyStep(key('ArrowDown', {}))).toBe(0);
    expect(pageKeyStep(key('Enter', { alt: true }))).toBe(0);
    for (const second of ['ctrl', 'meta', 'shift'] as const) {
      expect(pageKeyStep(key('ArrowDown', { alt: true, [second]: true }))).toBe(0);
    }
  });
});
