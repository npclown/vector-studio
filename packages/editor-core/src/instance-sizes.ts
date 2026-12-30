import {
  sameBindingValue,
  storedReferences,
  variableFailure,
  variableModes,
  variableOutcomes,
  type BindingValue,
  type DocumentV8,
  type InstanceNodeV8,
  type NodeV8,
  type VariableSet,
} from '@vector-studio/model';
import {
  autoLayoutOf,
  hugsInEffect,
  layoutSizingOf,
  NoTextLayoutError,
  reachesBaselineRow,
  type ShownContent,
} from './auto-layout.js';
import type { ExpansionCache } from './expansion.js';
import { bindsLayout, ownMode, rootMode } from './shown-modes.js';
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
//
// An instance from which a baseline row is reached is followed in the same way, whether or not it
// hugs (V-169 contract, X4): when it would be measured if it hugged, its baseline can have moved.

/** The draft as this module reads it. */
export type SizedDraft = TreeView &
  Readonly<{
    base: DocumentV8;
    touched: ReadonlySet<string>;
    variables: VariableSet | undefined;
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

/** Whether the flips of `now` are others than those of the instance `before`. */
function flips(before: NodeV8 | undefined, now: InstanceNodeV8): boolean {
  return before?.type === 'instance' && (before.flipX !== now.flipX || before.flipY !== now.flipY);
}

/** Whether a variable other than a colour has another value, or another mode one, than in `old`. */
function valuesChanged(old: VariableSet | undefined, now: VariableSet | undefined): boolean {
  if (old === now) return false;
  if (old === undefined || now === undefined) return true;
  const modes = new Set([...old.modes, ...now.modes].map(({ id }) => id));
  const items = new Set([...old.items, ...now.items].filter(({ type }) => type !== 'color'));
  const ids = new Set([...items].map(({ id }) => id));
  return [...modes].some((mode) => {
    const [before, after] = [variableOutcomes(old, mode), variableOutcomes(now, mode)];
    return [...ids].some((id) => {
      const [a, b] = [before.get(id), after.get(id)];
      if (a === undefined || b === undefined) return a !== b;
      const failed = [variableFailure(a), variableFailure(b)];
      if (failed[0] !== null || failed[1] !== null) return failed[0] !== failed[1];
      return !sameBindingValue(a as BindingValue, b as BindingValue);
    });
  });
}

/** What a layout reads to keep the instances that hug as large as their content (V125-H2). */
export type LayoutSizes = Pick<
  InstanceSizes,
  'wrote' | 'inline' | 'shown' | 'measure' | 'marked' | 'steps' | 'secondSteps' | 'stale'
>;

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

  /** Whether a baseline row is reached from `node` (V169-X4). */
  private givesLine(node: InstanceNodeV8): boolean {
    return reachesBaselineRow(this.draft, node.id);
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

  /** What `node` shows now, for its baseline, or null where that is its height (V169-X4). */
  shown(node: InstanceNodeV8): ShownContent | null {
    if (autoLayoutOf(this.draft.node(node.symbol)) === null) return null;
    const view = this.ready([node.id]);
    const content = view === null ? null : this.cache.shown(view.document, node);
    if (content?.unmeasured === true) throw new NoTextLayoutError();
    return content;
  }

  /**
   * Measures those of `ids` that hug, which do not wait for each other, on one state, and gives
   * those whose size changes.
   */
  measure(ids: readonly string[], round: 0 | 1): InstanceNodeV8[] {
    const view = this.ready(ids);
    if (view === null) return [];
    return ids.flatMap((id) => {
      const node = this.draft.node(id) as InstanceNodeV8;
      this.measuredAt.set(id, view.at);
      if (!this.hugs(node)) return [];
      this.counts.rounds[round] += 1;
      const sized = this.sized(node, view.document);
      return sized === node ? [] : [sized];
    });
  }

  /**
   * The instances to measure (H3), or whose baseline rows to lay out again (V169-X4): those the
   * edit changed against `before`, and with `reaching` those that reach a component in which a node
   * differs from it. Also those whose content has a
   * layout key bound and is shown in another mode than before or, with `reaching`, with other
   * values than those of `variables` (V147-X2).
   */
  marked(
    before: (id: string) => NodeV8 | undefined,
    reaching: boolean,
    variables: VariableSet | undefined,
  ): Set<string> {
    const out = new Set<string>();
    const sources = new Map<string, number>();
    for (const id of this.draft.touched) {
      const now = this.draft.node(id);
      const old = before(id);
      if (now === undefined || now === old) continue;
      if (now.type === 'instance') {
        if (this.hugs(now) && resizes(old, now)) out.add(id);
        else if (this.givesLine(now) && (resizes(old, now) || flips(old, now))) out.add(id);
      }
      const holder = reaching ? this.holder(id) : undefined;
      if (holder !== undefined) sources.set(holder, 0);
    }
    this.markModes(out, before, variables, reaching);
    if (sources.size === 0) return out;
    const latest = this.latest(sources);
    for (const node of this.followed()) if (latest(node) === 0) out.add(node.id);
    return out;
  }

  /** V147-X2: adds the instances that show their component in another mode, or with other values. */
  private markModes(
    out: Set<string>,
    before: (id: string) => NodeV8 | undefined,
    variables: VariableSet | undefined,
    reaching: boolean,
  ): void {
    const { draft } = this;
    if (draft.variables === undefined && variables === undefined) return;
    const values = reaching && valuesChanged(variables, draft.variables);
    const active = draft.variables?.mode !== variables?.mode;
    const moved = (id: string) => {
      const [old, now] = [before(id), draft.node(id)];
      return (
        old !== undefined &&
        now !== undefined &&
        (old.parent !== now.parent || ownMode(old) !== ownMode(now))
      );
    };
    if (!values && !active && ![...draft.touched].some(moved)) return;
    const was = variableModes(before, variables?.mode);
    const is = variableModes((id) => draft.node(id), draft.variables?.mode);
    const bound = this.reached(
      0,
      (symbol) => Number(subtree(draft, symbol).some((id) => bindsLayout(draft.node(id)!))),
      (_instance, value) => value,
    );
    // The mode of the component's root: a key of the component can hide that of the place.
    const turned = (now: InstanceNodeV8) => {
      const old = before(now.id);
      if (old?.type !== 'instance') return true;
      const root = rootMode(old, before(old.symbol), was(old.id));
      return rootMode(now, draft.node(now.symbol), is(now.id)) !== root;
    };
    for (const node of this.followed()) {
      if (out.has(node.id) || (!values && !turned(node))) continue;
      if (bound(node) > 0) out.add(node.id);
    }
  }

  /** The instances that hug in effect and those from which a baseline row is reached. */
  private followed(): InstanceNodeV8[] {
    const out: InstanceNodeV8[] = [];
    for (const node of this.draft.all()) {
      if (node.type !== 'instance') continue;
      if (this.hugs(node) || this.givesLine(node)) out.push(node);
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

  /** The steps of the second round: every instance followed, when one of them is stale. */
  secondSteps(): readonly (readonly string[])[] {
    this.flush();
    const first = Math.min(...this.measuredAt.values());
    if (![...this.changed.values()].some((at) => at >= first)) return [];
    const ids = this.followed().map(({ id }) => id);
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
