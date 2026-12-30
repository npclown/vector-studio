import { random } from './packing-primitives.js';
import { box, frameOf, layout, rectangle, sizing, stroke, type Nodes } from './v160-layers.js';

// V-169 contract (docs/plans/viz-v169-layout-baseline-strokes-stacking-contract.md), V169-A08:
// seeded holders without text for the comparison of copied CSS with the editor's own layout.

export type Holder = Readonly<{ root: string; nodes: Nodes }>;

/** Holder `seed`: boxes, and holders up to two levels down, with the three settings at random. */
export function randomHolder(seed: number): Holder {
  const next = random(seed);
  const whole = (least: number, most: number) => least + Math.floor(next() * (most - least + 1));
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
  const nodes: Record<string, Nodes[string]> = {};
  const name = `h${seed}`;
  let count = 0;

  const holder = (id: string, deep: number, frame: object, more: object): void => {
    const row = next() < 0.75;
    const wrap = row && next() < 0.35;
    const hugs = next() < 0.4;
    const strokes = next() < 0.4;
    // A border moves absolute children and a page has no room for a centred one (C3).
    const sided = strokes && next() < 0.5;
    const sides = { top: whole(0, 9), right: whole(0, 9), bottom: whole(0, 9), left: whole(0, 9) };
    const children = Array.from({ length: whole(deep === 2 ? 2 : 0, 4) }, () => {
      const child = `${name}_${(count += 1)}`;
      // No box is smaller than its paddings, which a page would make larger.
      if (deep > 0 && next() < 0.35) {
        holder(child, deep - 1, box(0, 0, whole(40, 110), whole(40, 70)), {});
        return child;
      }
      const fills = !hugs && !wrap && next() < 0.15;
      const high = row && next() < 0.15;
      const absolute = !sided && next() < 0.12;
      const place = box(whole(0, 30), whole(0, 30), whole(6, 50), whole(6, 50));
      nodes[child] = rectangle(place, {
        ...sizing(!absolute && fills ? 'fill' : 'fixed', !absolute && high ? 'fill' : 'fixed'),
        ...(absolute ? { layoutPosition: 'absolute' } : {}),
        ...(next() < 0.08 ? { visible: false } : {}),
      });
      return child;
    });
    nodes[id] = frameOf(frame, children, {
      ...layout({
        direction: row ? 'horizontal' : 'vertical',
        gap: whole(0, 12),
        padding: [whole(0, 9), whole(0, 9), whole(0, 9), whole(0, 9)],
        primaryAlign: pick(['start', 'center', 'end', 'spaceBetween']),
        counterAlign: row && next() < 0.55 ? 'baseline' : pick(['start', 'center', 'end']),
        ...(wrap ? { wrap: true, counterGap: whole(0, 9) } : {}),
        ...(strokes ? { strokesInLayout: true } : {}),
        ...(next() < 0.4 ? { firstOnTop: true } : {}),
      }),
      ...sizing(hugs ? 'hug' : 'fixed', next() < 0.4 ? 'hug' : 'fixed'),
      ...(strokes
        ? { stroke: stroke(whole(1, 9), { align: 'inside', ...(sided ? { sides } : {}) }) }
        : {}),
      blendMode: 'normal',
      ...more,
    });
  };
  const [x, y] = [(seed % 20) * 400, Math.floor(seed / 20) * 400];
  holder(name, 2, box(x, y, whole(120, 260), whole(60, 180)), {});
  return { root: name, nodes };
}
