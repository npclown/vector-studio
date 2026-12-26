import {
  storedReferences,
  type DocumentV8,
  type InstanceNodeV8,
  type NodeV8,
} from '@vector-studio/model';
import { hugsInEffect, layoutSizingOf, NoTextLayoutError } from './auto-layout.js';
import type { ExpansionCache } from './expansion.js';
import { symbolCycle } from './symbol-cycle.js';
import {
  ancestors,
  documentTree,
  instanceTreeViolation,
  pageInstances,
  subtree,
  symbolChange,
  type TreeView,
} from './tree.js';

// The stored size of an instance that hugs its content (V-125 contract, section 6): what an edit
// measures, when, and in which order. The draft writes the sizes and lays out around them.

/** The draft as this module reads it. */
export type SizedDraft = TreeView &
  Readonly<{
    base: DocumentV8;
    touched: ReadonlySet<string>;
    /** Every node of the draft. */
    all: () => Iterable<NodeV8>;
    /**
     * The draft's state as a document, or null when a node in it does not pass the field rules, so
     * that the edit fails.
     */
    state: () => DocumentV8 | null;
  }>;

const fieldsOf = ({ textOverrides, overrides, properties, layoutSizing }: InstanceNodeV8) => [
  textOverrides,
  overrides,
  properties,
  layoutSizing,
];

/** Whether the content or the box of an instance differs from `before` (V125-H3 (a)). */
function resizes(before: NodeV8 | undefined, now: InstanceNodeV8): boolean {
  if (before?.type !== 'instance' || before.symbol !== now.symbol) return true;
  const { width, height } = before.frame;
  if (width !== now.frame.width || height !== now.frame.height) return true;
  const old = fieldsOf(before);
  return fieldsOf(now).some(
    (value, i) => value !== old[i] && JSON.stringify(value) !== JSON.stringify(old[i]),
  );
}

export class InstanceSizes {
  /** Instances measured inside a layout (H5), and in each of the two rounds (H4). */
  readonly counts = { inline: 0, rounds: [0, 0] as [number, number] };
  /** Nodes written and not yet looked at by `flush`. */
  private log: string[] = [];
  /** The draft's state that the measures read, made again once one reaches a changed component. */
  private view: Readonly<{ document: DocumentV8; at: number }> | null = null;
  /** Counts the views made. */
  private clock = 0;
  /** By component, the last view after which a node in it was written. */
  private readonly changed = new Map<string, number>();
  /** By instance, the view of its last measure in a round. */
  private readonly measuredAt = new Map<string, number>();
  /** Whether the checks before the first measure passed (H11); undefined before it. */
  private allowed: boolean | undefined;
  /** The instances inside each component; no layout moves a node to another parent. */
  private readonly held = new Map<string, readonly string[]>();

  constructor(
    private readonly draft: SizedDraft,
    private readonly cache: ExpansionCache,
  ) {}

  /** Records a write of node `id` by a layout. */
  wrote(id: string): void {
    this.log.push(id);
  }

  private hugs(node: InstanceNodeV8): boolean {
    const { horizontal, vertical } = layoutSizingOf(node);
    if (horizontal !== 'hug' && vertical !== 'hug') return false;
    const effect = hugsInEffect(node, this.draft.node(node.symbol));
    return effect.horizontal || effect.vertical;
  }

  /** The component that is `id` or holds it. */
  private holder(id: string): string | undefined {
    if (this.draft.node(id)?.type === 'symbol') return id;
    return ancestors(this.draft, id).find((node) => node.type === 'symbol')?.id;
  }

  private flush(): void {
    for (const id of this.log) {
      const holder = this.holder(id);
      if (holder !== undefined) this.changed.set(holder, this.clock);
    }
    this.log = [];
  }

  /** The state to measure `ids` on, or null when nothing can be measured. */
  private ready(ids: readonly string[]): Readonly<{ document: DocumentV8; at: number }> | null {
    if (this.allowed === false) return null;
    this.flush();
    if (this.view === null || this.outdated(ids, this.view.at)) {
      const document = this.draft.state();
      if (document === null) return null;
      this.clock += 1;
      this.view = { document, at: this.clock };
    }
    this.allowed ??= this.passes(this.view.document);
    return this.allowed ? this.view : null;
  }

  /** Whether one of `ids` reaches a component changed since the view `at`. */
  private outdated(ids: readonly string[], at: number): boolean {
    if (![...this.changed.values()].some((time) => time >= at)) return false;
    const latest = this.latest(this.changed);
    return ids.some((id) => latest(this.draft.node(id) as InstanceNodeV8) >= at);
  }

  /** H11: the rules without which a measure could be endless or without bound. */
  private passes(document: DocumentV8): boolean {
    const { references, instances } = symbolChange(this.draft.base, document, this.draft.touched);
    return (
      symbolCycle(document, references) === null &&
      instanceTreeViolation(documentTree(document), instances) === null &&
      !this.cache.crossesCap(document)
    );
  }

  /** `node` at its content size, itself where that is the size it has or cannot be told (H6). */
  private sized(node: InstanceNodeV8, document: DocumentV8): InstanceNodeV8 {
    const found = this.cache.sized(document, node);
    // H10.
    if (found?.unmeasured === true) throw new NoTextLayoutError();
    return found?.node ?? node;
  }

  /** The size of `node`, whose frame a layout changed (H5). */
  inline(node: InstanceNodeV8): InstanceNodeV8['frame'] {
    if (!this.hugs(node)) return node.frame;
    const view = this.ready([node.id]);
    if (view === null) return node.frame;
    this.counts.inline += 1;
    return this.sized(node, view.document).frame;
  }

  /**
   * Measures `ids`, which do not wait for each other, on one state, and gives those whose size
   * changes.
   */
  measure(ids: readonly string[], round: 0 | 1): InstanceNodeV8[] {
    const view = this.ready(ids);
    if (view === null) return [];
    return ids.flatMap((id) => {
      const node = this.draft.node(id) as InstanceNodeV8;
      this.counts.rounds[round] += 1;
      this.measuredAt.set(id, view.at);
      const sized = this.sized(node, view.document);
      return sized === node ? [] : [sized];
    });
  }

  /**
   * The instances to measure (H3): those the edit changed against `before`, and with `reaching`
   * those that reach a component in which a node differs from it.
   */
  marked(before: (id: string) => NodeV8 | undefined, reaching: boolean): Set<string> {
    const out = new Set<string>();
    const sources = new Map<string, number>();
    for (const id of this.draft.touched) {
      const now = this.draft.node(id);
      const old = before(id);
      if (now === undefined || now === old) continue;
      if (now.type === 'instance' && this.hugs(now) && resizes(old, now)) out.add(id);
      const holder = reaching ? this.holder(id) : undefined;
      if (holder !== undefined) sources.set(holder, 0);
    }
    if (sources.size === 0) return out;
    const latest = this.latest(sources);
    for (const node of this.hugging()) if (latest(node) === 0) out.add(node.id);
    return out;
  }

  /** The instances that hug in effect. */
  private hugging(): InstanceNodeV8[] {
    const out: InstanceNodeV8[] = [];
    for (const node of this.draft.all()) {
      if (node.type === 'instance' && this.hugs(node)) out.push(node);
    }
    return out;
  }

  /** The instances inside component `symbol`. */
  private instancesIn(symbol: string): readonly InstanceNodeV8[] {
    let ids = this.held.get(symbol);
    if (ids === undefined) {
      ids = subtree(this.draft, symbol).filter((id) => this.draft.node(id)?.type === 'instance');
      this.held.set(symbol, ids);
    }
    return ids.map((id) => this.draft.node(id) as InstanceNodeV8);
  }

  /**
   * The greatest of what `own` gives for the components that an instance reaches, `least` for
   * none; `below` adds to what comes from an instance inside one. A component is visited once, so
   * a reference cycle, which the checks then refuse, ends too.
   */
  private reached(
    least: number,
    own: (symbol: string) => number,
    below: (instance: InstanceNodeV8, value: number) => number,
  ): (instance: InstanceNodeV8) => number {
    const known = new Map<string, number>();
    const of = (instance: InstanceNodeV8): number =>
      Math.max(least, ...storedReferences(instance).map(({ target }) => at(target)));
    const at = (symbol: string): number => {
      const found = known.get(symbol);
      if (found !== undefined) return found;
      let value = own(symbol);
      known.set(symbol, value);
      for (const inner of this.instancesIn(symbol))
        value = Math.max(value, below(inner, of(inner)));
      known.set(symbol, value);
      return value;
    };
    return of;
  }

  /** The latest of `times` of the components an instance reaches, or -1. */
  private latest(times: ReadonlyMap<string, number>): (instance: InstanceNodeV8) => number {
    return this.reached(
      -1,
      (symbol) => times.get(symbol) ?? -1,
      (_instance, value) => value,
    );
  }

  /**
   * `ids` in the order of H4: an instance inside a component comes in an earlier step than every
   * one that reaches it; each step in the order of the pages, then of their trees.
   */
  steps(ids: ReadonlySet<string>): readonly (readonly string[])[] {
    // It reads only the order of the nodes, which no layout changes.
    const view = this.ready([]);
    if (view === null) return [];
    const wait = this.reached(
      0,
      () => 0,
      ({ id }, value) => (ids.has(id) ? value + 1 : value),
    );
    const order = ids.size === 1 ? [...ids] : pageInstances(view.document).flat();
    const steps: string[][] = [];
    for (const id of order) {
      if (ids.has(id)) (steps[wait(this.draft.node(id) as InstanceNodeV8)] ??= []).push(id);
    }
    return steps.filter((step) => step !== undefined);
  }

  /** The steps of the second round: every instance that hugs, when one of them is stale. */
  secondSteps(): readonly (readonly string[])[] {
    this.flush();
    const first = Math.min(...this.measuredAt.values());
    if (![...this.changed.values()].some((at) => at >= first)) return [];
    const ids = this.hugging().map(({ id }) => id);
    return this.stale(ids).length === 0 ? [] : this.steps(new Set(ids));
  }

  /** Those of `ids` that reach a component changed since their measure (H4). */
  stale(ids: readonly string[]): string[] {
    this.flush();
    const latest = this.latest(this.changed);
    return ids.filter(
      (id) => latest(this.draft.node(id) as InstanceNodeV8) >= (this.measuredAt.get(id) ?? 0),
    );
  }
}
