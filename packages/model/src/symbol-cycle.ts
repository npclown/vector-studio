import type { InstanceNodeV8, PropertyValues } from './types.js';

// Reference cycles between components (V-122 contract, V122-S2): shared by the document reader,
// the clipboard and the commands of `editor-core`.

/** A stored reference: the source it sits in, the source it names. */
export type SourceReference = Readonly<{ holder: string; target: string }>;

/** One component an instance names, and the field that names it, relative to the node. */
export type StoredReference = Readonly<{ target: string; field: readonly string[] }>;

/** The components that instance swap values name, in key order (V122-P3). */
function valueReferences(
  values: PropertyValues | undefined,
  at: readonly string[],
): readonly StoredReference[] {
  if (values === undefined) return [];
  return Object.keys(values)
    .sort()
    .flatMap((key) => {
      const value = values[key]!;
      if (typeof value !== 'object') return [];
      return [{ target: value.symbol, field: [...at, 'properties', key] }];
    });
}

/**
 * V122-S2: what an instance names: its `symbol`, then in key order each override's `symbol` and
 * property values, then its own property values.
 */
export function storedReferences({
  symbol,
  overrides,
  properties,
}: Pick<InstanceNodeV8, 'symbol' | 'overrides' | 'properties'>): readonly StoredReference[] {
  const own = { target: symbol, field: ['symbol'] };
  if (overrides === undefined && properties === undefined) return [own];
  const shown = Object.keys(overrides ?? {})
    .sort()
    .flatMap((key) => {
      const { symbol: target, properties: values } = overrides![key]!;
      const at = ['overrides', key];
      return [
        ...(target === undefined ? [] : [{ target, field: [...at, 'symbol'] }]),
        ...valueReferences(values, at),
      ];
    });
  return [own, ...shown, ...valueReferences(properties, [])];
}

/**
 * The first of `wanted` (all of `references` by default) that is part of a cycle, or null. A
 * reference is on a cycle when both its ends lie in one strongly connected component of the graph
 * that `references` make; every reference of `wanted` is one of `references`.
 */
export function cyclicReference<T extends SourceReference>(
  references: readonly T[],
  wanted: readonly T[] = references,
): T | null {
  if (wanted.length === 0) return null;
  const targets = new Map<string, Set<string>>();
  for (const { holder, target } of references) {
    const known = targets.get(holder);
    if (known === undefined) targets.set(holder, new Set([target]));
    else known.add(target);
  }
  const component = components(targets);
  return (
    wanted.find(({ holder, target }) => component.get(holder) === component.get(target)) ?? null
  );
}

/** The strongly connected component of each node of a graph (Tarjan's algorithm, iterative). */
function components(targets: ReadonlyMap<string, ReadonlySet<string>>): Map<string, number> {
  const component = new Map<string, number>();
  const order = new Map<string, number>();
  const low = new Map<string, number>();
  const open: string[] = [];
  const walk: { id: string; rest: Iterator<string> }[] = [];
  const enter = (id: string) => {
    order.set(id, order.size);
    low.set(id, order.get(id)!);
    open.push(id);
    walk.push({ id, rest: (targets.get(id) ?? new Set<string>()).values() });
  };
  for (const start of targets.keys()) {
    if (order.has(start)) continue;
    enter(start);
    while (walk.length > 0) {
      const { id, rest } = walk[walk.length - 1]!;
      const next = rest.next();
      if (next.done !== true) {
        if (!order.has(next.value)) enter(next.value);
        else if (!component.has(next.value)) {
          low.set(id, Math.min(low.get(id)!, order.get(next.value)!));
        }
        continue;
      }
      walk.pop();
      const above = walk[walk.length - 1];
      if (above !== undefined) low.set(above.id, Math.min(low.get(above.id)!, low.get(id)!));
      if (low.get(id) !== order.get(id)) continue;
      let member: string;
      do {
        member = open.pop()!;
        component.set(member, order.get(id)!);
      } while (member !== id);
    }
  }
  return component;
}
