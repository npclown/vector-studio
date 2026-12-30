import type { Frame, NodeV8, PathData } from '@vector-studio/model';
import { inputOutline, outlineContours } from './boolean-command.js';
import { booleanOp, type BooleanOp, type BSegment, type BShape } from './boolean/index.js';
import type { CustomRules } from './edit-support.js';
import { apply, localTransform, type Matrix } from './geometry.js';

// V-129 contract (docs/plans/viz-v129-editable-booleans-contract.md), section 4: the result of a
// boolean, derived from its sources (R1, R2) and kept by value (R4). Nothing here is stored in a
// document.

/** What the result reads of a boolean (R2). Its own frame and rotation matter to an outer one. */
export type BooleanView = Readonly<{
  type: 'boolean';
  op: BooleanOp;
  children: readonly string[];
  visible: boolean;
  frame: Frame;
  rotation: number;
}>;

/** The node with an ID, in a document, a draft or an expansion. */
export type SourceLookup = (id: string) => NodeV8 | BooleanView | undefined;

/** R1: the region in the boolean's space (fill rule `nonzero`), or why there is none. */
export type BooleanOutcome =
  | Readonly<{ state: 'ok'; contours: readonly (readonly BSegment[])[] }>
  | Readonly<{ state: 'empty' }>
  | Readonly<{ state: 'unavailable'; code: 'failed' | 'too-large' }>;

type Input =
  | Readonly<{ kind: 'shape'; node: NodeV8; key: string }>
  | Readonly<{ kind: 'boolean'; node: BooleanView; key: string }>;

type Memo = Readonly<{
  sources: readonly (NodeV8 | BooleanView | undefined)[];
  inputs: readonly Input[];
  key: string;
}>;

const EMPTY: BooleanOutcome = { state: 'empty' };

function mapped(s: BSegment, m: Matrix): BSegment {
  const at = (p: BSegment['p0']) => apply(m, p.x, p.y);
  return s.kind === 'line'
    ? { kind: 'line', p0: at(s.p0), p1: at(s.p1) }
    : { kind: 'cubic', p0: at(s.p0), c1: at(s.c1), c2: at(s.c2), p1: at(s.p1) };
}

/**
 * R4: the results of one editor's booleans. A result is found by the values it depends on, so
 * nodes that are equal in them share it, whatever objects they are. A result is computed when it is
 * first read and lives until `keep` finds that neither of the last two states uses it.
 */
export class BooleanResults {
  /** C2: engine runs, and reads (of a nested result too) that an earlier one answered. */
  runs = 0;
  reuses = 0;

  private readonly outcomes = new Map<string, BooleanOutcome>();
  private current: ReadonlySet<string> = new Set();
  /** Early answers for the same objects; the values decide, through the keys. */
  private readonly memos = new WeakMap<BooleanView, Memo>();
  private readonly pathKeys = new WeakMap<PathData, string>();
  private readonly projections = new WeakMap<NodeV8, PathData | null>();
  private readonly custom: Pick<CustomRules, 'geometry'>;

  constructor(custom: Pick<CustomRules, 'geometry'>) {
    this.custom = {
      geometry: (node) => {
        let path = this.projections.get(node);
        if (path === undefined) {
          path = custom.geometry?.(node) ?? null;
          this.projections.set(node, path);
        }
        return path;
      },
    };
  }

  /** How many results are kept. */
  get size(): number {
    return this.outcomes.size;
  }

  result(node: BooleanView, lookup: SourceLookup): BooleanOutcome {
    const { inputs, key } = this.memo(node, lookup);
    const known = this.outcomes.get(key);
    if (known !== undefined) {
      this.reuses += 1;
      return known;
    }
    const outcome = this.compute(node.op, inputs, lookup);
    this.outcomes.set(key, outcome);
    return outcome;
  }

  /**
   * Begins a new state of the editor, whose booleans are `state`, nested ones and those of
   * expansions included, each with the lookup of its sources. Drops every result that neither this
   * state nor the one before it uses. Call it once for each state.
   */
  keep(state: Iterable<readonly [BooleanView, SourceLookup]>): void {
    const before = this.current;
    const now = new Set<string>();
    for (const [node, lookup] of state) now.add(this.memo(node, lookup).key);
    this.current = now;
    for (const key of this.outcomes.keys()) {
      if (!now.has(key) && !before.has(key)) this.outcomes.delete(key);
    }
  }

  private compute(op: BooleanOp, inputs: readonly Input[], lookup: SourceLookup): BooleanOutcome {
    const shapes: BShape[] = [];
    for (const input of inputs) {
      const matrix = localTransform(input.node.frame, input.node.rotation);
      if (input.kind === 'shape') {
        const outline = inputOutline(input.node, this.custom)!;
        shapes.push({ contours: outlineContours(outline, matrix), fillRule: outline.fillRule });
        continue;
      }
      const inner = this.result(input.node, lookup);
      if (inner.state === 'unavailable') return inner;
      // An empty result stays an input: it empties an intersection, and a subtraction from it.
      const contours = inner.state === 'ok' ? inner.contours : [];
      shapes.push({
        contours: contours.map((contour) => contour.map((s) => mapped(s, matrix))),
        fillRule: 'nonzero',
      });
    }
    if (shapes.length === 0) return EMPTY;
    this.runs += 1;
    const result = booleanOp(op, shapes);
    if (result.ok) return { state: 'ok', contours: result.contours };
    return result.code === 'empty' ? EMPTY : { state: 'unavailable', code: result.code };
  }

  /** The inputs of a boolean (R1) and the key of its result: the text of all that R2 lists. */
  private memo(node: BooleanView, lookup: SourceLookup): Memo {
    const sources = node.children.map(lookup);
    const known = this.memos.get(node);
    // A nested boolean can be the same object over other sources, so its key is asked for.
    if (
      known !== undefined &&
      known.sources.every((source, i) => source === sources[i]) &&
      known.inputs.every(
        (input) => input.kind === 'shape' || this.inputKey(input.node, lookup) === input.key,
      )
    ) {
      return known;
    }
    const inputs: Input[] = [];
    for (const source of sources) {
      if (source?.visible !== true) continue;
      const key = this.inputKey(source, lookup);
      if (key === null) continue;
      inputs.push(
        source.type === 'boolean'
          ? { kind: 'boolean', node: source, key }
          : { kind: 'shape', node: source, key },
      );
    }
    const key = `["${node.op}",${inputs.map((input) => input.key).join()}]`;
    const memo = { sources, inputs, key };
    this.memos.set(node, memo);
    return memo;
  }

  /** The key of one input, or null for a node without an outline. */
  private inputKey(node: NodeV8 | BooleanView, lookup: SourceLookup): string | null {
    const { x, y, width, height } = node.frame;
    const place = `${x},${y},${width},${height},${node.rotation}`;
    switch (node.type) {
      case 'boolean':
        return `["b",${place},${this.memo(node, lookup).key}]`;
      case 'rectangle':
        return `["r",${place},${node.cornerRadii.join()},${node.cornerSmoothing ?? 0}]`;
      case 'ellipse':
        return `["e",${place}]`;
      case 'path':
        return `["p",${place},${this.pathKey(node.path)}]`;
      case 'custom': {
        const path = this.custom.geometry!(node);
        return path === null ? null : `["c",${place},${this.pathKey(path)}]`;
      }
      default:
        return null;
    }
  }

  private pathKey(path: PathData): string {
    let key = this.pathKeys.get(path);
    if (key === undefined) {
      key = `"${path.fillRule}","${path.verbs.join()}",${path.points.join()}`;
      this.pathKeys.set(path, key);
    }
    return key;
  }
}
