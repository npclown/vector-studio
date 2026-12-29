import { resolvedVariableValue, type DocumentV8, type Variable } from '@vector-studio/model';
import { box } from './v129-documents.js';
import { BLUE, frame, GREEN, line, rect, RED, run, text, type Spec } from './v153-colours.js';
import { styled, type Page, type Tables } from './v157-styles.js';

// V-157 (V157-A07): random documents with one to three modes, variables with aliases, and layers
// bound to them, some in frames with a mode. Names, values and IDs come from small sets, so that
// two documents share some of each by chance.

type Set = NonNullable<Tables['variables']>;
type Pick = <T>(from: readonly T[]) => T;

/** Values that every bound property takes, by type; `characters` takes the strings. */
const VALUES = {
  color: [RED, BLUE],
  number: [0.5, 1],
  string: ['one', 'two words'],
  boolean: [true, false],
} as const;
const TYPES = ['color', 'color', 'color', 'number', 'number', 'string', 'boolean'] as const;

function randomSet(next: () => number, id: () => string): Set {
  const pick: Pick = (from) => from[Math.floor(next() * from.length)]!;
  for (;;) {
    const names = ['L', 'D', 'P'].sort(() => next() - 0.5).slice(0, 1 + Math.floor(next() * 3));
    if (names.length > 1 && next() < 0.1) names[1] = names[0]!;
    const modes = names.map((name) => ({ id: id(), name }));
    const drafts = Array.from({ length: 1 + Math.floor(next() * 7) }, () => ({
      ...{ id: id(), name: pick(['A', 'B']), type: pick(TYPES) },
    }));
    const items = drafts.map((draft) => {
      const others = drafts.filter((one) => one !== draft && one.type === draft.type);
      const own = pick(VALUES[draft.type] as readonly unknown[]);
      const values = modes.map(({ id: mode }) => {
        const alias = others.length > 0 && next() < 0.35;
        const value = next() < 0.6 ? own : pick(VALUES[draft.type] as readonly unknown[]);
        return [mode, alias ? { alias: pick(others).id } : value] as const;
      });
      return { ...draft, values: Object.fromEntries(values) } as unknown as Variable;
    });
    const set: Set = { modes, mode: pick(modes).id, items };
    const whole = items.every((item) =>
      modes.every(
        (mode) => resolvedVariableValue({ variables: set }, item.id, mode.id) !== undefined,
      ),
    );
    // Aliases that come back to themselves have no value: another try.
    if (whole) return set;
  }
}

/** A random document without instances, whose layers show the variables they are bound to. */
export function randomVariables(next: () => number): DocumentV8 {
  const pick: Pick = (from) => from[Math.floor(next() * from.length)]!;
  const chance = (of: number) => next() < of;
  const whole = (low: number, high: number) => low + Math.floor(next() * (high - low + 1));
  // One counter for variables and layers, as the studio's, so that IDs of two documents collide.
  let count = 0;
  const id = () => `n${(count += 1)}`;
  const variables = chance(0.1) ? undefined : randomSet(next, id);
  const placed = () => box(whole(-200, 200), whole(-200, 200), whole(1, 120), whole(1, 120));
  const look = (type: 'shape' | 'text' | 'frame', mode: string | undefined) => {
    const bindings: Record<string, { variable: string }> = {};
    const use = (kind: string, key: string, none: unknown): unknown => {
      const fitting = (variables?.items ?? []).filter((item) => item.type === kind);
      if (fitting.length === 0 || chance(0.4)) return none;
      const variable = pick(fitting);
      bindings[key] = { variable: variable.id };
      return resolvedVariableValue({ variables: variables! }, variable.id, mode!)!;
    };
    const fields: Record<string, unknown> = { opacity: use('number', 'opacity', 0.75) };
    fields.visible = use('boolean', 'visible', true);
    if (type === 'text') {
      const color = use('color', 'text', GREEN);
      fields.runs = [run(use('string', 'characters', 'three') as string, color)];
    } else {
      const { fills } = rect(GREEN) as { fills: object[] };
      fields.fills = [{ ...fills[0], paint: use('color', 'fill', GREEN) }];
      fields.stroke = line(use('color', 'stroke', GREEN));
    }
    return { ...fields, ...(Object.keys(bindings).length === 0 ? {} : { bindings }) };
  };
  let left = whole(2, 12);
  const layers = (depth: number, mode: string | undefined): Page => {
    const page: Page = {};
    for (let n = whole(1, 4); n > 0 && left > 0; n -= 1) page[id()] = layer(depth, mode);
    return page;
  };
  const layer = (depth: number, mode: string | undefined): Spec => {
    left -= 1;
    const kind = next();
    if (kind < 0.25) {
      const { runs, ...rest } = look('text', mode) as { runs: object[] };
      return text(runs, { ...placed(), ...rest });
    }
    if (kind < 0.6 && depth < 4) {
      const own = variables !== undefined && chance(0.5) ? pick(variables.modes).id : undefined;
      const more = own === undefined ? {} : { variableMode: own };
      const inner = own ?? mode;
      return frame(layers(depth + 1, inner), { ...placed(), ...look('frame', inner), ...more });
    }
    return rect(RED, { ...placed(), ...look('shape', mode) });
  };
  const page: Page = {};
  while (left > 0) Object.assign(page, layers(0, variables?.mode));
  return styled(variables === undefined ? {} : { variables }, page);
}
