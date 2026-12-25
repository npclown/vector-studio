import type { NodeV8 } from '@vector-studio/model';

type NodeRecord = Readonly<Record<string, NodeV8>>;

/**
 * A draft's nodes as a document's node record plus the changes made to it (V-116), so starting
 * an edit copies nothing and only `toRecord` costs one copy of the record. It reads and
 * iterates as `new Map(Object.entries(base))` with the same writes does: a replaced node keeps
 * its place, and a new node, or a removed one that is set again, goes to the end.
 */
export class NodeTable {
  /** Replacements of nodes of `base` that were never removed. */
  private readonly changed = new Map<string, NodeV8>();
  /** Keys of `base` removed at some point; one set again is in `added`. */
  private readonly removed = new Set<string>();
  /** Nodes after those of `base`, in the order they were set. */
  private readonly added = new Map<string, NodeV8>();
  /**
   * Nodes of `base` already read. A record of many nodes that the engine keeps in its compact
   * form answers a lookup by a varying key about ten times slower than a `Map` does
   * (docs/evidence/v34/a08-layout-cost.md), and an edit reads the same nodes again and again. `base` must not change while the table lives,
   * as the `Map` copy this class replaced assumed too.
   */
  private readonly read = new Map<string, NodeV8>();

  constructor(private readonly base: NodeRecord) {}

  /** Whether `id` still stands at its place in `base`. */
  private inBase(id: string): boolean {
    if (this.removed.size > 0 && this.removed.has(id)) return false;
    return this.read.has(id) || Object.hasOwn(this.base, id);
  }

  get(id: string): NodeV8 | undefined {
    if (this.added.size > 0) {
      const added = this.added.get(id);
      if (added !== undefined) return added;
    }
    // `changed` holds only nodes that stand in `base`, so a hit needs no further check.
    const changed = this.changed.get(id);
    if (changed !== undefined) return changed;
    if (this.removed.size > 0 && this.removed.has(id)) return undefined;
    const seen = this.read.get(id);
    if (seen !== undefined) return seen;
    if (!Object.hasOwn(this.base, id)) return undefined;
    const node = this.base[id];
    if (node !== undefined) this.read.set(id, node);
    return node;
  }

  has(id: string): boolean {
    return this.added.has(id) || this.inBase(id);
  }

  set(id: string, node: NodeV8): void {
    if (!this.added.has(id) && (this.changed.has(id) || this.inBase(id)))
      this.changed.set(id, node);
    else this.added.set(id, node);
  }

  delete(id: string): void {
    if (this.added.delete(id) || !this.inBase(id)) return;
    this.removed.add(id);
    this.changed.delete(id);
  }

  *[Symbol.iterator](): IterableIterator<[string, NodeV8]> {
    for (const id of Object.keys(this.base)) {
      // Read at the visit, so a write during the walk shows as it does in a Map.
      if (!this.removed.has(id)) yield [id, this.changed.get(id) ?? this.base[id]!];
    }
    yield* this.added;
  }

  *keys(): IterableIterator<string> {
    for (const [id] of this) yield id;
  }

  *values(): IterableIterator<NodeV8> {
    for (const [, node] of this) yield node;
  }

  /** The nodes written and still held: all that can differ from those of `base`. */
  *written(): IterableIterator<NodeV8> {
    yield* this.changed.values();
    yield* this.added.values();
  }

  /**
   * The nodes as a new record, with the keys in the order `Object.fromEntries` of the walk
   * gives. An own "__proto__" key stays data: the copy and `defineProperty` define own
   * properties, and a replacement assigns to one that exists.
   */
  toRecord(): Record<string, NodeV8> {
    const out: Record<string, NodeV8> = { ...this.base };
    for (const id of this.removed) delete out[id];
    for (const [id, node] of this.changed) out[id] = node;
    for (const [id, node] of this.added) {
      if (id === '__proto__') {
        Object.defineProperty(out, id, {
          value: node,
          writable: true,
          enumerable: true,
          configurable: true,
        });
      } else out[id] = node;
    }
    return out;
  }
}
