import {
  DIAGNOSTIC_CODES,
  type DiagnosticInput,
  type RenderNodeSnapshot,
  type SceneAffine,
} from '@vector-studio/contracts';
import { invertAffine } from './camera.js';
import { normalizeRectangleRadii } from './primitive-packing.js';
import {
  getPathLocalPointBounds,
  transformSceneBounds,
  type SceneBounds,
} from './scene-numeric.js';

/**
 * P4 contract (docs/plans/p4-clip-mask.md), unit U2: clip chains, their culling bounds and the
 * per-frame clip-state table. Pure CPU data; the GPU layout belongs to U3 and U4.
 */

/** A rect level: `toLocal` maps world space to the clip rectangle's frame, origin at (x, y). */
export type ClipRectLevel = Readonly<{
  kind: 'rect';
  containerId: string;
  toLocal: SceneAffine;
  width: number;
  height: number;
  /** V87-K1: the normalized corner radii; absent when all are 0. */
  radii?: ClipRadii;
}>;
export type ClipRadii = readonly [number, number, number, number];
/** A mask level: the source is `children[0]`, or null for an empty mask container. */
export type ClipMaskLevel = Readonly<{
  kind: 'mask';
  containerId: string;
  world: SceneAffine;
  sourceId: string | null;
  /**
   * E41-K2b: the level's id in a chain rebased at an effect root, whose texture holds no level
   * above the root, so it is planned apart from the container's own level. Absent otherwise:
   * the id is `containerId`.
   */
  levelId?: string;
}>;
export type ClipLevel = ClipRectLevel | ClipMaskLevel;

/**
 * The clipping ancestors of a node, outermost first. `bounds` holds each level's world bound
 * (P4-K5); the camera-dependent 1 px coverage widening is applied per level when culling, so
 * two levels a sub-pixel gap apart never cull a sliver their coverage product still draws.
 * `empty` has structural causes only: P4-S1 zero size, P4-K2b singular affine, or an empty or
 * line mask source.
 */
export type ClipChain = Readonly<{
  key: string;
  levels: readonly ClipLevel[];
  bounds: readonly SceneBounds[];
  empty: boolean;
}>;

/** Extends `parent` by a clipping container with world affine `world`; null when unclipped. */
export function extendClipChain(
  parent: ClipChain | null,
  container: Extract<RenderNodeSnapshot, { kind: 'container' }>,
  world: SceneAffine,
  source: RenderNodeSnapshot | undefined,
  sourceWorld: SceneAffine | null,
): ClipChain | null {
  const clip = container.clip;
  if (clip === null) return parent;
  const levels = [...(parent?.levels ?? [])];
  let bound: SceneBounds | null = null;
  const singular = world[0] * world[3] - world[1] * world[2] === 0;
  if (clip.kind === 'rect') {
    const toLocal = singular ? null : rectToLocal(world, clip.x, clip.y);
    levels.push(
      Object.freeze({
        kind: 'rect',
        containerId: container.id,
        toLocal: toLocal ?? ([0, 0, 0, 0, 0, 0] as const),
        width: clip.width,
        height: clip.height,
        ...roundedField(clip.width, clip.height, clip.cornerRadii),
      }),
    );
    if (toLocal !== null && clip.width !== 0 && clip.height !== 0) {
      bound = transformSceneBounds(
        { minX: clip.x, minY: clip.y, maxX: clip.x + clip.width, maxY: clip.y + clip.height },
        world,
      );
    }
  } else {
    levels.push(
      Object.freeze({
        kind: 'mask',
        containerId: container.id,
        world,
        sourceId: source?.id ?? null,
      }),
    );
    bound = singular || sourceWorld === null ? null : maskSourceBounds(source, sourceWorld);
  }
  return Object.freeze({
    // Length-prefixed ids, so no two different chains share a key whatever the ids contain.
    key: `${parent?.key ?? ''}${container.id.length}:${container.id};`,
    levels: Object.freeze(levels),
    bounds: Object.freeze(bound === null ? [] : [...(parent?.bounds ?? []), bound]),
    empty: (parent?.empty ?? false) || bound === null,
  });
}

/** A mask level's id in the frame's mask plan and clip-state records. */
export function maskLevelId(level: ClipMaskLevel): string {
  return level.levelId ?? level.containerId;
}

/** E41-K2b: each chain's rebased forms, by root id, so a rebased chain keeps its object. */
const REBASED = new WeakMap<ClipChain, Map<string, ClipChain | null>>();

/**
 * E41-K2b: `chain` rebased at the effect root `rootId`, whose ancestors' chain `outer` is a
 * prefix of it: the levels of `outer` are dropped (they apply once, at the root's composite),
 * and each mask level left takes a level id of its own, so its texture is planned without the
 * levels above the root. Null when no level is left. The result is kept per chain and root, so
 * the clip-state table and the mask plan see one object per rebased chain.
 */
export function rebaseClipChain(
  chain: ClipChain | null,
  outer: ClipChain | null,
  rootId: string,
): ClipChain | null {
  if (chain === null) return null;
  const dropped = outer?.levels.length ?? 0;
  if (dropped === 0) return chain;
  let byRoot = REBASED.get(chain);
  if (byRoot === undefined) {
    byRoot = new Map();
    REBASED.set(chain, byRoot);
  }
  const kept = byRoot.get(rootId);
  if (kept !== undefined) return kept;
  const outerKey = outer!.key;
  if (
    chain.levels.length < dropped ||
    !chain.key.startsWith(outerKey) ||
    outer!.levels.some((level, index) => level !== chain.levels[index])
  ) {
    throw new Error(`Clip chain ${chain.key} does not extend the chain of root ${rootId}.`);
  }
  let rebased: ClipChain | null = null;
  if (chain.levels.length > dropped) {
    const root = `${rootId.length}:${rootId}`;
    const levels = chain.levels.slice(dropped).map((level) =>
      level.kind === 'rect'
        ? level
        : Object.freeze({
            ...level,
            // The root id is length-prefixed, so no two rebased levels share an id; the NUL
            // keeps it apart from container ids in practice (a scene id holding exactly this
            // form would share the level).
            levelId: `e41\u0000${root};${level.containerId}`,
          }),
    );
    rebased = Object.freeze({
      // A chain key starts with a digit; a rebased key with `@`, so the two never meet.
      key: `@${root}|${chain.key.slice(outerKey.length)}`,
      levels: Object.freeze(levels),
      bounds: Object.freeze(chain.empty ? [] : chain.bounds.slice(dropped)),
      empty: chain.empty,
    });
  }
  byRoot.set(rootId, rebased);
  return rebased;
}

/** P4-K5: true when `bounds` meets every level's bound widened by `guard` world units. */
export function meetsClipChain(
  bounds: SceneBounds,
  chain: ClipChain | null,
  guard: number,
): boolean {
  if (chain === null) return true;
  if (chain.empty) return false;
  return chain.bounds.every(
    (clip) =>
      bounds.maxX >= clip.minX - guard &&
      bounds.minX <= clip.maxX + guard &&
      bounds.maxY >= clip.minY - guard &&
      bounds.minY <= clip.maxY + guard,
  );
}

export type ClipRectRecord = Readonly<{
  toLocal: SceneAffine;
  width: number;
  height: number;
  radii?: ClipRadii;
}>;

export type ClipStateRecord = Readonly<{
  /** 1-based; 0 is the unclipped state and has no record. */
  index: number;
  chainKey: string;
  /**
   * The rect levels inside the innermost mask level (all of them without a mask level), outermost
   * first. U4: the levels outside it are already in that mask level's texture.
   */
  rects: readonly ClipRectRecord[];
  /** The mask containers of the chain, outermost first; the content draw reads the last. */
  masks: readonly string[];
}>;

/**
 * The frame's clip states. A chain keeps its index for as long as it stays drawn, and a new
 * chain takes the lowest free index, so a state appearing or disappearing elsewhere renumbers
 * nothing. `writes` counts records whose index slot changed content against the previous
 * frame (P4-A06: only changed clip-state records are written). Records are in index order;
 * indices may have gaps.
 */
export class ClipStateTable {
  #indexByKey = new Map<string, number>();
  #taken = new Set<number>();
  #contentByIndex = new Map<number, string>();
  #frame = new Map<string, ClipStateRecord>();
  /**
   * E26 contract, U5d-2: each drawn chain's record and its content string, kept while the chain
   * object and its index stay the same. A record depends only on its index and the chain's
   * levels, and a chain object is frozen, so a kept record equals the one a fresh build makes.
   */
  #kept = new Map<
    string,
    Readonly<{ chain: ClipChain; record: ClipStateRecord; content: string }>
  >();
  #writes = 0;
  #reuse = true;

  /** @internal The twin oracle's path (E26 contract, U5c): every record is built afresh. */
  public disableReuseForTesting(): void {
    this.#reuse = false;
    this.#kept.clear();
  }

  public begin(): void {
    this.#frame = new Map();
  }

  /** The state index of a drawn draw under `chain`; 0 when unclipped. */
  public stateOf(chain: ClipChain | null): number {
    if (chain === null) return 0;
    const drawn = this.#frame.get(chain.key);
    if (drawn !== undefined) return drawn.index;
    let index = this.#indexByKey.get(chain.key);
    if (index === undefined) {
      index = 1;
      while (this.#taken.has(index)) index += 1;
      this.#indexByKey.set(chain.key, index);
      this.#taken.add(index);
    }
    const kept = this.#reuse ? this.#kept.get(chain.key) : undefined;
    if (kept !== undefined && kept.chain === chain && kept.record.index === index) {
      this.#frame.set(chain.key, kept.record);
      return index;
    }
    const record: ClipStateRecord = Object.freeze({
      index,
      chainKey: chain.key,
      rects: rectRecords(chain.levels, innermostMask(chain.levels) + 1, chain.levels.length),
      masks: Object.freeze(
        chain.levels.flatMap((level) => (level.kind === 'mask' ? [maskLevelId(level)] : [])),
      ),
    });
    if (this.#reuse) {
      this.#kept.set(chain.key, Object.freeze({ chain, record, content: recordContent(record) }));
    }
    this.#frame.set(chain.key, record);
    return index;
  }

  /** Ends the frame: releases undrawn chains, returns the records and counts changed ones. */
  public end(): readonly ClipStateRecord[] {
    for (const [key, index] of [...this.#indexByKey]) {
      if (this.#frame.has(key)) continue;
      this.#indexByKey.delete(key);
      this.#taken.delete(index);
      this.#kept.delete(key);
    }
    const records = [...this.#frame.values()].sort((left, right) => left.index - right.index);
    const contents = new Map<number, string>();
    for (const record of records) {
      const content = this.#kept.get(record.chainKey)?.content ?? recordContent(record);
      contents.set(record.index, content);
      if (this.#contentByIndex.get(record.index) !== content) this.#writes += 1;
    }
    this.#contentByIndex = contents;
    return Object.freeze(records);
  }

  public get writes(): number {
    return this.#writes;
  }
}

/** The index of the chain's innermost mask level, or -1. */
function innermostMask(levels: readonly ClipLevel[]): number {
  for (let index = levels.length - 1; index >= 0; index -= 1) {
    if (levels[index]!.kind === 'mask') return index;
  }
  return -1;
}

/** E30-U3b: each chain's rect records and their JSON, by level range. */
const CHAIN_RECTS = new WeakMap<
  ClipChain,
  Map<string, Readonly<{ rects: ReturnType<typeof rectRecords>; rectsJson: string }>>
>();

/** The rect records of `levels[start..end)`, outermost first, kept per chain. */
function chainRects(
  chain: ClipChain,
  start: number,
  end: number,
): Readonly<{ rects: ReturnType<typeof rectRecords>; rectsJson: string }> {
  let byRange = CHAIN_RECTS.get(chain);
  if (byRange === undefined) {
    byRange = new Map();
    CHAIN_RECTS.set(chain, byRange);
  }
  const key = `${start}:${end}`;
  let kept = byRange.get(key);
  if (kept === undefined) {
    const rects = rectRecords(chain.levels, start, end);
    kept = Object.freeze({ rects, rectsJson: JSON.stringify(rects) });
    byRange.set(key, kept);
  }
  return kept;
}

/** The rect records of `levels[start..end)`, outermost first. */
function rectRecords(levels: readonly ClipLevel[], start: number, end: number) {
  return Object.freeze(
    levels
      .slice(start, end)
      .filter((level): level is ClipRectLevel => level.kind === 'rect')
      .map((level) =>
        Object.freeze({
          toLocal: level.toLocal,
          width: level.width,
          height: level.height,
          ...(level.radii === undefined ? {} : { radii: level.radii }),
        }),
      ),
  );
}

/** P4 section 4, Resources (P4-Q5): the resident mask texture budget. */
export const P4_MASK_TEXTURE_BYTES_MAX = 64 * 1024 * 1024;

/** E22-K1: the mask pass tile edge; a frame's tile set is at most this square. */
export const P4_MASK_TILE_SIZE = 1024;

/**
 * E22-K1 and K3: the tile set's extent over mask levels of at most `maxWidth × maxHeight`, and
 * its bytes: colour, resolve and stencil tiles at 4x (4 + 1 + 4 bytes per pixel), colour and
 * stencil at 1x (1 + 1).
 */
export function maskTileSet(
  maxWidth: number,
  maxHeight: number,
  sampleCount: 1 | 4,
): Readonly<{ width: number; height: number; bytes: number }> {
  const width = Math.min(P4_MASK_TILE_SIZE, maxWidth);
  const height = Math.min(P4_MASK_TILE_SIZE, maxHeight);
  return Object.freeze({ width, height, bytes: width * height * (sampleCount === 4 ? 9 : 2) });
}

/** A mask level's source, as the GPU draws it into the level's texture (P4-K2). */
export type MaskSourceRecord =
  Readonly<{ kind: 'primitive'; slot: number }> | Readonly<{ kind: 'mesh'; nodeId: string }>;

/**
 * One mask level of the frame (P4 section 4, Mask coverage textures). Its texture covers
 * `device` (whole physical pixels inside the target) and holds the source's fill coverage times
 * `rects` (the rect levels between `parent` and this level) times the parent level's texture.
 * `key` changes exactly when the texture's content may change (Mask cache).
 */
export type MaskLevelRecord = Readonly<{
  id: string;
  parent: string | null;
  rects: readonly ClipRectRecord[];
  device: Readonly<{ x: number; y: number; width: number; height: number }>;
  source: MaskSourceRecord;
  key: string;
}>;

export type MaskBudgetNotice = Readonly<{ nodeId: string; bytes: number; limit: number }>;

/** P4 contract, section 5: the `render.clip-resource-limit` diagnostic of a budget notice. */
export function clipResourceLimitDiagnostic(
  notice: MaskBudgetNotice,
  generation: number,
): DiagnosticInput {
  return Object.freeze({
    code: DIAGNOSTIC_CODES.CLIP_RESOURCE_LIMIT,
    severity: 'warning',
    message: `Mask ${notice.nodeId} is not drawn: its mask textures need ${notice.bytes} bytes over the ${notice.limit}-byte budget.`,
    generation,
    context: Object.freeze({ nodeId: notice.nodeId, bytes: notice.bytes, limit: notice.limit }),
  });
}

export type MaskPlanInput = Readonly<{
  /** Each level's source and its content key; null when it covers nothing (P4-K2). */
  sourceOf: (level: ClipMaskLevel) => Readonly<{ source: MaskSourceRecord; key: string }> | null;
  camera: Readonly<{ x: number; y: number; zoom: number }>;
  target: Readonly<{ width: number; height: number; devicePixelRatio: number; sampleCount: 1 | 4 }>;
  budget?: number;
  /** E26 contract, U5d-2: the level records of the previous plan, reused when unchanged. */
  memo?: MaskLevelMemo;
}>;

type MaskSourceResult = Readonly<{ source: MaskSourceRecord; key: string }>;
type KeptLevel = Readonly<{
  chain: ClipChain;
  index: number;
  parent: MaskLevelRecord | null;
  source: MaskSourceResult;
  lanes: readonly number[];
  record: MaskLevelRecord;
}>;

/**
 * E26 contract, U5d-2: the drawable level records of the last plan. A level record is a function
 * of its chain object (frozen), its index in it, its parent record, its source, the camera and
 * the target; a plan reuses the previous plan's record when all of them are the same. The budget
 * is checked every frame, before any reuse.
 */
export class MaskLevelMemo {
  #previous = new Map<string, KeptLevel>();
  #current = new Map<string, KeptLevel>();

  /** Starts a plan: the records of the last one become the ones to reuse. */
  public begin(): void {
    this.#previous = this.#current;
    this.#current = new Map();
  }

  public reuse(
    id: string,
    chain: ClipChain,
    index: number,
    parent: MaskLevelRecord | null,
    source: MaskSourceResult,
    lanes: readonly number[],
  ): MaskLevelRecord | null {
    const kept = this.#previous.get(id);
    if (
      kept === undefined ||
      kept.chain !== chain ||
      kept.index !== index ||
      kept.parent !== parent ||
      !sameSource(kept.source, source) ||
      !lanes.every((lane, at) => Object.is(lane, kept.lanes[at]))
    ) {
      return null;
    }
    this.#current.set(id, kept);
    return kept.record;
  }

  public keep(id: string, level: KeptLevel): void {
    this.#current.set(id, level);
  }
}

function sameSource(left: MaskSourceResult, right: MaskSourceResult): boolean {
  if (left === right) return true;
  if (left.key !== right.key || left.source.kind !== right.source.kind) return false;
  return left.source.kind === 'primitive'
    ? left.source.slot === (right.source as Extract<MaskSourceRecord, { kind: 'primitive' }>).slot
    : left.source.nodeId === (right.source as Extract<MaskSourceRecord, { kind: 'mesh' }>).nodeId;
}

/**
 * Plans the frame's mask levels over the drawn content chains, in paint order. A level is
 * drawable when its parent is, its culled device bound is not empty, its source covers
 * something, and the resident textures plus one tile set over the drawable levels (E22-K3) stay
 * within the budget;
 * a level over the budget is reported once per frame. A chain is drawable exactly when each of
 * its mask levels is.
 */
export class MaskPlan {
  readonly #input: MaskPlanInput;
  readonly #levels = new Map<string, MaskLevelRecord | null>();
  readonly #admitted = new Map<ClipChain, boolean>();
  readonly #order: MaskLevelRecord[] = [];
  readonly #notices: MaskBudgetNotice[] = [];
  #resident = 0;
  #maxWidth = 0;
  #maxHeight = 0;

  public constructor(input: MaskPlanInput) {
    this.#input = input;
    input.memo?.begin();
  }

  /** Plans the chain's levels if needed; true when content under the chain may draw. */
  public admit(chain: ClipChain | null): boolean {
    if (chain === null) return true;
    // E30-U3b: a chain's answer is fixed once its levels are planned (a level is planned once per
    // plan), and most content shares a few chains.
    const known = this.#admitted.get(chain);
    if (known !== undefined) return known;
    const admitted = this.#admit(chain);
    this.#admitted.set(chain, admitted);
    return admitted;
  }

  #admit(chain: ClipChain): boolean {
    let parent: MaskLevelRecord | null = null;
    let parentIndex = -1;
    for (const [index, level] of chain.levels.entries()) {
      if (level.kind !== 'mask') continue;
      const id = maskLevelId(level);
      let record = this.#levels.get(id);
      if (record === undefined) {
        record = this.#plan(chain, index, level, parent, parentIndex);
        this.#levels.set(id, record);
        if (record !== null) this.#order.push(record);
      }
      if (record === null) return false;
      parent = record;
      parentIndex = index;
    }
    return true;
  }

  /** The drawable levels, each after its parent. */
  public get levels(): readonly MaskLevelRecord[] {
    return this.#order;
  }

  public get notices(): readonly MaskBudgetNotice[] {
    return this.#notices;
  }

  #plan(
    chain: ClipChain,
    index: number,
    level: ClipMaskLevel,
    parent: MaskLevelRecord | null,
    parentIndex: number,
  ): MaskLevelRecord | null {
    if (parentIndex >= 0 && parent === null) return null;
    const { camera, target } = this.#input;
    const scale = camera.zoom * target.devicePixelRatio;
    // P4-K5: every level up to this one bounds the texture, widened for the coverage ramp.
    const guard = 2 / scale;
    let minX = 0;
    let minY = 0;
    let maxX = target.width;
    let maxY = target.height;
    for (const bound of chain.bounds.slice(0, index + 1)) {
      minX = Math.max(minX, Math.floor((bound.minX - guard - camera.x) * scale));
      minY = Math.max(minY, Math.floor((bound.minY - guard - camera.y) * scale));
      maxX = Math.min(maxX, Math.ceil((bound.maxX + guard - camera.x) * scale));
      maxY = Math.min(maxY, Math.ceil((bound.maxY + guard - camera.y) * scale));
    }
    if (!(maxX > minX && maxY > minY)) return null;
    const source = this.#input.sourceOf(level);
    if (source === null) return null;
    const width = maxX - minX;
    const height = maxY - minY;
    const limit = this.#input.budget ?? P4_MASK_TEXTURE_BYTES_MAX;
    // E22-K3: the resident r8unorm textures, and the frame's one tile set of transient
    // attachments, sized over every drawable level.
    const resident = this.#resident + width * height;
    const maxWidth = Math.max(this.#maxWidth, width);
    const maxHeight = Math.max(this.#maxHeight, height);
    const bytes = resident + maskTileSet(maxWidth, maxHeight, target.sampleCount).bytes;
    if (bytes > limit) {
      this.#notices.push(Object.freeze({ nodeId: level.containerId, bytes, limit }));
      return null;
    }
    this.#resident = resident;
    this.#maxWidth = maxWidth;
    this.#maxHeight = maxHeight;
    const memo = this.#input.memo;
    const lanes =
      memo === undefined
        ? []
        : [
            camera.x,
            camera.y,
            camera.zoom,
            target.devicePixelRatio,
            target.width,
            target.height,
            target.sampleCount,
          ];
    const id = maskLevelId(level);
    const reused = memo?.reuse(id, chain, index, parent, source, lanes) ?? null;
    if (reused !== null) return reused;
    // E30-U3b: a level's rects and their JSON are a function of its chain alone, so they are
    // kept per chain; the key is the JSON of the same array, assembled from its parts.
    const { rects, rectsJson } = chainRects(chain, parentIndex + 1, index);
    const device = Object.freeze({ x: minX, y: minY, width, height });
    const record: MaskLevelRecord = Object.freeze({
      id,
      parent: parent?.id ?? null,
      rects,
      device,
      source: source.source,
      key: `[${JSON.stringify(parent?.key ?? null)},${rectsJson},${JSON.stringify(device)},${JSON.stringify(
        source.key,
      )},${JSON.stringify(camera)},${JSON.stringify([
        target.devicePixelRatio,
        target.width,
        target.height,
        target.sampleCount,
      ]).slice(1, -1)}]`,
    });
    memo?.keep(id, Object.freeze({ chain, index, parent, source, lanes, record }));
    return record;
  }
}

function recordContent(record: ClipStateRecord): string {
  return JSON.stringify([record.chainKey, record.rects, record.masks]);
}

/** V87-K1: a level's `radii`, frozen, or nothing when no corner is round. */
function roundedField(
  width: number,
  height: number,
  cornerRadii: ClipRadii | undefined,
): { radii?: ClipRadii } {
  if (cornerRadii === undefined) return {};
  const radii = normalizeRectangleRadii(width, height, cornerRadii);
  return radii.some((radius) => radius > 0) ? { radii } : {};
}

function rectToLocal(world: SceneAffine, x: number, y: number): SceneAffine | null {
  try {
    const [a, b, c, d, e, f] = invertAffine(world);
    return Object.freeze([a, b, c, d, e - x, f - y]);
  } catch {
    return null;
  }
}

/** P4-S2: the source's fill area bound; null when it fills nothing (none, line, empty path). */
function maskSourceBounds(
  source: RenderNodeSnapshot | undefined,
  sourceWorld: SceneAffine,
): SceneBounds | null {
  // E28-S4: a text node is never a mask source, so it never reaches here.
  if (source === undefined || source.kind === 'container' || source.kind === 'text') return null;
  if (sourceWorld[0] * sourceWorld[3] - sourceWorld[1] * sourceWorld[2] === 0) return null;
  let local: SceneBounds | null;
  if (source.kind === 'path') {
    local = getPathLocalPointBounds(source.geometry.points);
  } else {
    if (source.geometry.kind === 'line') return null;
    const { width, height } = source.geometry;
    if (width === 0 || height === 0) return null;
    local = { minX: 0, minY: 0, maxX: width, maxY: height };
  }
  return local === null ? null : transformSceneBounds(local, sourceWorld);
}
