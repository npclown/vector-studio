import type { SceneAffine, ScenePathGeometry, TextLayoutResult } from '@vector-studio/contracts';
import type { DocumentV8, InstanceNodeV8, NodeV8 } from '@vector-studio/model';
import { equalPath } from './boolean-path.js';
import type { BooleanOutcome, BooleanResults } from './boolean-result.js';
import { boxOutline } from './box-outline.js';
import { sourceAppearance, type Expansion, type ExpansionCache } from './expansion.js';
import { deepFreeze } from './freeze.js';
import { localTransform, multiply } from './geometry.js';
import { paintOrder } from './paint-order.js';
import {
  clampedRadii,
  expandedId,
  fillOutline,
  flipTransform,
  lineContent,
  textContent,
  type CustomProjection,
} from './projector.js';
import type { TextLayouter } from './text.js';
import type { OutlineItem, OutlineScene } from './types.js';

// V-155 contract (docs/plans/viz-v155-outline-view-pixel-grid-contract.md), section 3: the outline
// scene of a page, every layer that shows as its own shape, without paint, clips or masks.

/** What the reader takes from the editor; `layout` lays out a text as the canvas draws it. */
export type OutlineSources = Readonly<{
  custom: CustomProjection;
  expansions: ExpansionCache;
  results: BooleanResults;
  layout: TextLayouter | undefined;
  /** The text layout generation, or any constant without a layouter. */
  generation: () => number;
}>;

type TextItem = Extract<OutlineItem, { kind: 'text' }>;
type Shape = Pick<Extract<OutlineItem, { kind: 'path' }>, 'kind' | 'geometry'>;
type Words = Pick<TextItem, 'kind' | 'lang' | 'runs'>;
/** What a layer draws and the node whose box it is in: a boolean's is its equal path. */
type Drawn = Readonly<{ node: NodeV8; shape: Shape | Words | null }>;

/**
 * The nodes of a document or of an expansion, with the scene ID of each node and what an instance
 * among them shows, null when that is invalid.
 */
type Space = Readonly<{
  /** Whether these are the page's own nodes. */
  own: boolean;
  node: (id: string) => NodeV8 | undefined;
  scene: (id: string) => string;
  content: (instance: InstanceNodeV8) => Expansion | null;
}>;

const IDENTITY: SceneAffine = [1, 0, 0, 1, 0, 0];

/** V155-S2: `geometry` as an item draws it, or null without a line or a curve. */
function pathShape(geometry: ScenePathGeometry): Shape | null {
  const { verbs } = geometry;
  return verbs.includes('line') || verbs.includes('cubic') ? { kind: 'path', geometry } : null;
}

/**
 * Whether two items at one place in the lists of one document draw the same. The runs of a text are
 * the same object or new ones: its letters can change with their font at the same places.
 */
function sameItem(a: OutlineItem, b: OutlineItem): boolean {
  if (a.id !== b.id || !a.transform.every((value, lane) => value === b.transform[lane])) {
    return false;
  }
  if (a.kind === 'text') return b.kind === 'text' && a.runs === b.runs;
  if (b.kind !== 'path') return false;
  return a.geometry === b.geometry || JSON.stringify(a.geometry) === JSON.stringify(b.geometry);
}

/** Reads outline scenes, keeping the last one and the shape of every node object (V155-S4). */
export class OutlineSceneReader {
  private last: Readonly<{
    document: DocumentV8;
    page: string;
    edited: string | null;
    generation: number;
    scene: OutlineScene;
  }> | null = null;
  /** `from` is what a shape comes from beside its node: a boolean's result, a text's layout. */
  private readonly held = new WeakMap<
    NodeV8,
    Readonly<{ from: unknown; drawn: Drawn; edited: boolean; generation: number }>
  >();
  /** What the read under way is for. */
  private now: Readonly<{ edited: string | null; generation: number }> = {
    edited: null,
    generation: 0,
  };

  constructor(private readonly sources: OutlineSources) {}

  /** The outlines of `page`; `edited` is the text in edit mode, which `layout` gives whole. */
  read(document: DocumentV8, page: string, edited: string | null): OutlineScene {
    // Read before the layouts, so that one that changes it is asked again by the next read.
    const generation = this.sources.generation();
    const { last } = this;
    if (
      last !== null &&
      last.document === document &&
      last.page === page &&
      last.edited === edited &&
      last.generation === generation
    ) {
      return last.scene;
    }
    const items: OutlineItem[] = [];
    this.now = { edited, generation };
    const roots = document.pages.find(({ id }) => id === page)?.children ?? [];
    this.walk(document, roots, IDENTITY, this.pageSpace(document), items);
    // A font answer that no text of the page reads leaves the scene as it is.
    const unchanged =
      last !== null &&
      last.document === document &&
      last.page === page &&
      last.edited === edited &&
      last.scene.items.length === items.length &&
      items.every((item, at) => sameItem(item, last.scene.items[at]!));
    const scene = unchanged ? last.scene : deepFreeze({ items });
    this.last = { document, page, edited, generation, scene };
    return scene;
  }

  private pageSpace(document: DocumentV8): Space {
    return {
      own: true,
      node: (id) => (Object.hasOwn(document.nodes, id) ? document.nodes[id] : undefined),
      scene: (id) => id,
      content: ({ id }) => {
        const result = this.sources.expansions.expand(document, id);
        return result?.ok === true ? result.expansion : null;
      },
    };
  }

  private walk(
    document: DocumentV8,
    ids: readonly string[],
    above: SceneAffine,
    space: Space,
    items: OutlineItem[],
  ): void {
    for (const id of ids) {
      const node = space.node(id);
      if (node?.visible !== true) continue;
      const scene = space.scene(id);
      const placed = multiply(above, localTransform(node.frame, node.rotation));
      const add = (shape: Shape | Words | null, transform = placed) => {
        if (shape !== null) items.push({ id: scene, transform, ...shape });
      };
      switch (node.type) {
        case 'instance': {
          const content = space.content(node);
          const stored = Object.hasOwn(document.nodes, node.symbol)
            ? document.nodes[node.symbol]
            : undefined;
          if (content === null || stored?.type !== 'symbol') break;
          // The component as this instance shows its root, as the canvas takes it (V138-B-X2).
          const root = content.root ?? stored;
          const { cornerRadii, cornerSmoothing = 0 } = sourceAppearance(node, root);
          const { width, height } = node.frame;
          const radii = clampedRadii(cornerRadii ?? [0, 0, 0, 0], width, height);
          add(pathShape(boxOutline(width, height, radii, cornerSmoothing)));
          const inside: Space = {
            own: false,
            node: (inner) => content.nodes.get(inner),
            scene: (inner) => expandedId(scene, inner),
            content: (inner) => content.nested.get(inner.id) ?? null,
          };
          this.walk(document, paintOrder(root, inside.node), placed, inside, items);
          break;
        }
        case 'text': {
          const flipped = node.flipX === true || node.flipY === true;
          const { width, height } = node.frame;
          add(
            this.drawn(node, space).shape,
            flipped ? multiply(placed, flipTransform(node, width, height)) : placed,
          );
          break;
        }
        case 'frame':
        case 'symbol':
        case 'symbolSet':
        case 'section':
          add(this.drawn(node, space).shape);
          this.walk(document, paintOrder(node, space.node), placed, space, items);
          break;
        case 'group':
        case 'maskGroup':
          this.walk(document, node.children, placed, space, items);
          break;
        case 'boolean': {
          const { node: path, shape } = this.drawn(node, space);
          add(shape, multiply(above, localTransform(path.frame, path.rotation)));
          break;
        }
        default:
          add(this.drawn(node, space).shape);
      }
    }
  }

  /**
   * The shape of `node` in its own space, null for none, kept while its node and source hold. An
   * instance can show a boolean of the page, the same object, over other sources, so only the
   * page's own is kept.
   */
  private drawn(node: NodeV8, space: Space): Drawn {
    const { results, layout } = this.sources;
    const { generation } = this.now;
    const edited = this.now.edited === node.id;
    const held = this.held.get(node);
    // The layout cache holds a limited number of texts, so it is not asked for what it gave.
    if (node.type === 'text' && held?.generation === generation && held.edited === edited) {
      return held.drawn;
    }
    let from: unknown = null;
    if (node.type === 'boolean') from = results.result(node, space.node);
    else if (node.type === 'text') from = layout?.(node) ?? null;
    const drawn = held !== undefined && held.from === from ? held.drawn : this.draw(node, from);
    if (space.own || node.type !== 'boolean') {
      this.held.set(node, { from, drawn, edited, generation });
    }
    return drawn;
  }

  private draw(node: NodeV8, from: unknown): Drawn {
    if (node.type === 'text') {
      if (from === null) return { node, shape: null };
      const { lang, runs } = textContent(node, from as TextLayoutResult);
      return { node, shape: { kind: 'text', lang, runs } };
    }
    if (node.type === 'boolean') {
      const path = equalPath(node, from as BooleanOutcome);
      return path === null ? { node, shape: null } : this.draw(path, null);
    }
    let geometry: ScenePathGeometry | null = null;
    if (node.type === 'line') geometry = lineContent({ ...node, stroke: null }).geometry;
    else if ('fills' in node) geometry = fillOutline(node, this.sources.custom);
    return { node, shape: geometry === null ? null : pathShape(geometry) };
  }
}
