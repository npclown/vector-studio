import type { Frame, NodeV8, PathData } from '@vector-studio/model';
import { inputOutline, outlineContours } from './boolean-command.js';
import { booleanOp, type BooleanOp, type BSegment, type BShape } from './boolean/index.js';
import type { CustomRules } from './edit-support.js';
import { apply, localTransform, type Matrix } from './geometry.js';
import { strokeRegion } from './stroke-region.js';
import { hasWidth, layerStrokes } from './strokes.js';

// V-129 contract (docs/plans/viz-v129-editable-booleans-contract.md), section 4: the result of a
// boolean, derived from its sources (R1, R2) and kept by value (R4). V-175 contract
// (docs/plans/viz-v175-boolean-sources-contract.md), section 4: the regions of the lines and groups
// among them. Nothing here is stored in a document.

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

/** What the region of a group reads of it (V175-R2). */
type GroupView = Omit<BooleanView, 'type' | 'op'> & Readonly<{ type: 'group' }>;
/** A source whose region is made of its visible children's (R1, V175-G3). */
type Holder = BooleanView | GroupView;
type Line = Extract<NodeV8, { type: 'line' }>;

type Input =
  | Readonly<{ kind: 'shape'; node: NodeV8; key: string }>
  | Readonly<{ kind: 'line'; node: Line; key: string }>
  | Readonly<{ kind: 'holder'; node: Holder; key: string }>;
type Unavailable = Extract<BooleanOutcome, { state: 'unavailable' }>;

type Memo = Readonly<{
  sources: readonly (NodeV8 | BooleanView | undefined)[];
  inputs: readonly Input[];
  key: string;
}>;

const EMPTY: BooleanOutcome = { state: 'empty' };

const isHolder = (node: NodeV8 | BooleanView): node is Extract<NodeV8, Holder> | BooleanView =>
  node.type === 'boolean' || node.type === 'group';

/** An engine's answer as an outcome. */
function outcomeOf(result: ReturnType<typeof booleanOp>): BooleanOutcome {
  if (result.ok) return { state: 'ok', contours: result.contours };
  return result.code === 'empty' ? EMPTY : { state: 'unavailable', code: result.code };
}

/** The union of `shapes` as contours of fill rule `nonzero`; one that is such already is kept. */
function union(shapes: readonly BShape[]): BooleanOutcome {
  const [first, ...others] = shapes;
  if (first === undefined) return EMPTY;
  if (others.length === 0 && first.fillRule === 'nonzero') {
    return first.contours.length === 0 ? EMPTY : { state: 'ok', contours: first.contours };
  }
  return outcomeOf(booleanOp('union', shapes));
}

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
  /** V175-C1: regions of lines and groups that were built, whatever engine runs each took. */
  regions = 0;

  /** By key: the results of booleans, and the regions of lines and groups (V175-R3). */
  private readonly outcomes = new Map<string, BooleanOutcome>();
  private current: ReadonlySet<string> = new Set();
  /** Early answers for the same objects; the values decide, through the keys. */
  private readonly memos = new WeakMap<Holder, Memo>();
  private readonly lineKeys = new WeakMap<Line, string>();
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

  /** How many results and regions are kept. */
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
   * expansions included, each with the lookup of its sources. Drops every result, and every region
   * of a line or group in one, that neither this state nor the one before it uses. Call it once for
   * each state.
   */
  keep(state: Iterable<readonly [BooleanView, SourceLookup]>): void {
    const before = this.current;
    const now = new Set<string>();
    const use = (node: Holder, lookup: SourceLookup): void => {
      const { inputs, key } = this.memo(node, lookup);
      now.add(key);
      for (const input of inputs) {
        if (input.kind === 'line') now.add(this.lineKey(input.node));
        else if (input.node.type === 'group') use(input.node as GroupView, lookup);
      }
    };
    for (const [node, lookup] of state) use(node, lookup);
    this.current = now;
    for (const key of this.outcomes.keys()) {
      if (!now.has(key) && !before.has(key)) this.outcomes.delete(key);
    }
  }

  private compute(op: BooleanOp, inputs: readonly Input[], lookup: SourceLookup): BooleanOutcome {
    const shapes = this.shapes(inputs, lookup);
    if ('state' in shapes) return shapes;
    if (shapes.length === 0) return EMPTY;
    this.runs += 1;
    return outcomeOf(booleanOp(op, shapes));
  }

  /** The inputs in the space of their parent, or the first in paint order that has no region. */
  private shapes(inputs: readonly Input[], lookup: SourceLookup): readonly BShape[] | Unavailable {
    const shapes: BShape[] = [];
    for (const input of inputs) {
      const matrix = localTransform(input.node.frame, input.node.rotation);
      if (input.kind === 'shape') {
        const outline = inputOutline(input.node, this.custom)!;
        shapes.push({ contours: outlineContours(outline, matrix), fillRule: outline.fillRule });
        continue;
      }
      const inner =
        input.kind === 'line'
          ? this.region(this.lineKey(input.node), () => this.lineRegion(input.node))
          : input.node.type === 'group'
            ? this.groupRegion(input.node, lookup)
            : this.result(input.node, lookup);
      if (inner.state === 'unavailable') return inner;
      // An empty result stays an input: it empties an intersection, and a subtraction from it.
      const contours = inner.state === 'ok' ? inner.contours : [];
      shapes.push({
        contours: contours.map((contour) => contour.map((s) => mapped(s, matrix))),
        fillRule: 'nonzero',
      });
    }
    return shapes;
  }

  /** V175-R3: the region under `key`, built when no state holds it yet. */
  private region(key: string, build: () => BooleanOutcome): BooleanOutcome {
    let outcome = this.outcomes.get(key);
    if (outcome === undefined) {
      this.regions += 1;
      outcome = build();
      this.outcomes.set(key, outcome);
    }
    return outcome;
  }

  /** V175-G3: the union of the group's visible children, in its own space. */
  private groupRegion(group: GroupView, lookup: SourceLookup): BooleanOutcome {
    const { inputs, key } = this.memo(group, lookup);
    return this.region(key, () => {
      const shapes = this.shapes(inputs, lookup);
      return 'state' in shapes ? shapes : union(shapes);
    });
  }

  /** V175-G2: the union of what the line's strokes paint, in its own space. */
  private lineRegion(line: Line): BooleanOutcome {
    const shapes: BShape[] = [];
    for (const stroke of layerStrokes(line).filter(hasWidth)) {
      const region = strokeRegion(line, stroke, this.custom);
      if (region.ok) shapes.push({ contours: region.contours, fillRule: 'nonzero' });
      else if (region.code !== 'empty') return { state: 'unavailable', code: region.code };
    }
    return union(shapes);
  }

  /**
   * The inputs of a boolean (R1) or a group (V175-G3) and the key of its result or region: the text
   * of all that R2 lists.
   */
  private memo(node: Holder, lookup: SourceLookup): Memo {
    const sources = node.children.map(lookup);
    const known = this.memos.get(node);
    // A nested boolean or group can be the same object over other nodes, so its key is asked for.
    if (
      known !== undefined &&
      known.sources.every((source, i) => source === sources[i]) &&
      known.inputs.every(
        (input) => input.kind !== 'holder' || this.inputKey(input.node, lookup) === input.key,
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
        isHolder(source)
          ? { kind: 'holder', node: source as Holder, key }
          : source.type === 'line'
            ? { kind: 'line', node: source, key }
            : { kind: 'shape', node: source, key },
      );
    }
    const name = node.type === 'group' ? 'g' : node.op;
    const key = `["${name}",${inputs.map((input) => input.key).join()}]`;
    const memo = { sources, inputs, key };
    this.memos.set(node, memo);
    return memo;
  }

  /** The key of one input, or null for a node without an outline. */
  private inputKey(node: NodeV8 | Holder, lookup: SourceLookup): string | null {
    const { x, y, width, height } = node.frame;
    const place = `${x},${y},${width},${height},${node.rotation}`;
    switch (node.type) {
      case 'boolean':
      case 'group':
        return `["b",${place},${this.memo(node as Holder, lookup).key}]`;
      case 'line':
        return `["l",${place},${this.lineKey(node)}]`;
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

  /** The key of a line's region: what V175-R2 lists of it but its place. */
  private lineKey(line: Line): string {
    let key = this.lineKeys.get(line);
    if (key === undefined) {
      const { width, height } = line.frame;
      const strokes = layerStrokes(line)
        .filter(hasWidth)
        .map(({ width, cap, join, miterLimit, dash }) => [width, cap, join, miterLimit, dash]);
      const ends = [line.startArrow, line.endArrow];
      key = JSON.stringify(['l', width, height, line.points, ends, strokes]);
      this.lineKeys.set(line, key);
    }
    return key;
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
