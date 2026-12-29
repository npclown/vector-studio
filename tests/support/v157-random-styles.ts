import type { DocumentV8 } from '@vector-studio/model';
import { box, shadow } from './v129-documents.js';
import { BLUE, frame, GREEN, line, rect, RED, run, text, type Spec } from './v153-colours.js';
import { COLUMNS, styled, TYPE, type Page, type Tables } from './v157-styles.js';

// V-157 (V157-A04): random documents with random style tables and layers bound to them. Names,
// values and IDs come from small sets, so that two documents share some of each by chance.

const NAMES = ['A', 'B', 'C'];
const PAINTS = [RED, BLUE, GREEN];

/** A random document without instances; `ids` starts the IDs of its styles and layers. */
export function randomStyled(next: () => number): DocumentV8 {
  const pick = <T>(from: readonly T[]): T => from[Math.floor(next() * from.length)]!;
  const chance = (of: number) => next() < of;
  const whole = (low: number, high: number) => low + Math.floor(next() * (high - low + 1));
  // One counter for styles and layers, as the studio's, so that IDs of two documents collide.
  let count = 0;
  const id = () => `n${(count += 1)}`;
  const table = <T extends object>(value: () => T) => {
    const styles = Array.from({ length: whole(0, 4) }, () => {
      if (chance(0.3)) id();
      return { id: id(), name: pick(NAMES), ...value() };
    });
    return styles;
  };
  const colorStyles = table(() => ({ paint: pick(PAINTS) }));
  const textStyles = table(() => ({ ...TYPE, size: pick([12, 20]) }));
  const effectStyles = table(() => ({ effects: [shadow({ radius: pick([4, 9]) }) as never] }));
  const gridStyles = table(() => ({ grids: [{ ...COLUMNS, count: pick([4, 6]) }] }));

  const placed = () => ({
    ...box(whole(-200, 200), whole(-200, 200), whole(1, 120), whole(1, 120)),
    ...(chance(0.3) ? { rotation: next() } : {}),
  });
  /** The fields and the binding of each style a layer takes, by chance. */
  const look = (type: 'shape' | 'text' | 'frame') => {
    const fields: Record<string, unknown> = {};
    const bindings: Record<string, { style: string }> = {};
    const use = <T extends { id: string }>(
      styles: readonly T[],
      key: string,
      give: (style: T) => void,
    ) => {
      if (styles.length === 0 || chance(0.4)) return;
      const style = pick(styles);
      give(style);
      bindings[key] = { style: style.id };
    };
    use(effectStyles, 'effectStyle', ({ effects }) => (fields.effects = effects));
    if (type === 'text') {
      let color: unknown = pick(PAINTS);
      let size = 16;
      use(colorStyles, 'text', ({ paint }) => (color = paint));
      use(textStyles, 'textStyle', (style) => (size = style.size));
      fields.runs = [run(pick(['one', 'two words']), color, { size })];
    } else {
      const { fills } = rect(pick(PAINTS)) as { fills: object[] };
      fields.fills = fills;
      use(colorStyles, 'fill', ({ paint }) => (fields.fills = [{ ...fills[0], paint }]));
      use(colorStyles, 'stroke', ({ paint }) => (fields.stroke = line(paint)));
    }
    if (type === 'frame') use(gridStyles, 'gridStyle', ({ grids }) => (fields.layoutGrids = grids));
    return { ...fields, ...(Object.keys(bindings).length === 0 ? {} : { bindings }) };
  };
  let left = whole(2, 14);
  const layers = (depth: number): Page => {
    const page: Page = {};
    for (let n = whole(1, 5); n > 0 && left > 0; n -= 1) page[id()] = layer(depth);
    return page;
  };
  const layer = (depth: number): Spec => {
    left -= 1;
    const kind = next();
    if (kind < 0.3) {
      const { runs, ...rest } = look('text') as { runs: object[] };
      return text(runs, { ...placed(), ...rest });
    }
    if (kind < 0.55 && depth < 4) {
      return frame(layers(depth + 1), { ...placed(), ...look('frame') });
    }
    if (kind < 0.65 && depth < 4 && left > 0) {
      // A group fits its content, so a paste has no reason to refit it.
      const child = layer(depth + 1) as Spec & ReturnType<typeof box>;
      const { width, height } = child.frame;
      const at = placed();
      const held = { ...child, ...box(0, 0, width, height), rotation: 0 };
      return {
        ...{ type: 'group', ...at, children: { [id()]: held } },
        ...box(at.frame.x, at.frame.y, width, height),
      };
    }
    return rect(RED, { ...placed(), ...look('shape') });
  };
  const page: Page = {};
  while (left > 0) Object.assign(page, layers(0));
  const tables = Object.fromEntries(
    Object.entries({ colorStyles, textStyles, effectStyles, gridStyles }).filter(
      ([, styles]) => styles.length > 0,
    ),
  ) as Tables;
  return styled(tables, page);
}
