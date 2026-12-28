import type {
  ArcHandles,
  CornerHandles,
  DistanceOverlay,
  EditorSnapshot,
  GradientOverlay,
  ImageCropOverlay,
  PagePoint,
  PathEditOverlay,
  SelectionHandles,
  SnapOverlay,
  SpacingHandles,
  ToolOverlay,
} from '@vector-studio/editor-core';
import { degreesLabel, nodePageCorners } from './m2-geometry';
import { pathMarkers, pathOutline } from './m3-path-overlay';
import { penPreview } from './v25-pen-preview';
import { croppedAdjust, ImageCropShapes } from './v83-image-crop';
import { GradientShapes } from './v91-gradient-handles';
import { DistanceShapes } from './v100-distances';
import { CornerHandleShapes } from './v107-corner-handles';
import { ArcHandleShapes } from './v131-arc-handles';
import { SpacingHandleShapes, type SpacingPointer } from './v148-spacing-handles';
import type { TextEditMarkers } from './m6b-text-edit';

// P5-U6: the host's selection and tool overlay (P5 plan, section 4.5). It is drawn in CSS pixels
// over the canvas and is never document content. M1-U5: the selection box and its active handles
// come from the editor's `handles` query in page space, so a nested or rotated selection is drawn
// where the select tool picks its handles (M1 contract, section 4.4). M2-U8: the snap overlay of
// session `snap` (M2 contract, section 4.2: guides, equal-spacing gaps and the snapped angle) and
// the outline of session `scope` (section 5), which can lag behind the press during an Alt-drag
// begun outside the scope (M2-U5 note 1), since it is drawn from the session value as is.
// M3-U4: the anchor markers of path edit mode from the `pathOverlay` query (M3 contract,
// section 5.1), the value the select tool picks its edit-mode targets from: every anchor, filled
// when selected, and the visible handles with their lines.
// M6b-U9: the text edit caret, selection and composition underline from the `textEditOverlay`
// query (M6b contract, section 4.5), drawn in DOM over the canvas; the text itself is GPU work
// (M6-Q14 (a), M6c), so in M6b the edited box shows no glyphs. The caret does not blink.
// V-25 slice 8: the path tool's pending anchors are drawn as the path they make (curves, the last
// anchor's handles and the segment to the pointer, `v25-pen-preview.ts`), not as a polyline.
// V-65: the selection outline is two CSS pixels wide with a white casing of one more on each side,
// since its blue has about the luminance of a new shape's green.
// V-74: so are the pen's lines and the handle lines of path edit mode, and their markers have a
// white rim. In each of the two, every casing is drawn below every blue line, so none cuts a line.
// V-79: path edit mode draws the edited path's own outline in the same way, a little thinner.
// V-100: the distances to the layer under the pointer while Alt is held, drawn last, above all.
// V-107: the corner radius handles from the `cornerHandles` query, above the selection's handles.
// V-131: so are the arc handles from the `arcHandles` query.
// V-148: the gap and padding handles from the `spacingHandles` query, above the selection outline
// and below the corner radius handles, while the pointer is over the frame or drags one.

type Props = Readonly<{
  snapshot: EditorSnapshot;
  handles: SelectionHandles | null;
  width: number;
  height: number;
  /** The `pathOverlay` query result for `snapshot` (null outside path edit mode). */
  pathOverlay?: PathEditOverlay | null;
  /** The `imageCropOverlay` query result for `snapshot` (V-83; null outside crop mode). */
  imageCrop?: ImageCropOverlay | null;
  /** The `gradientOverlay` query result for `snapshot` (V-91; null outside the mode). */
  gradient?: GradientOverlay | null;
  /** The `cornerHandles` query result for `snapshot` (V-107; null without such handles). */
  cornerHandles?: CornerHandles | null;
  /** The `spacingHandles` query result for `snapshot`, and the pointer that shows them (V-148). */
  spacing?: Readonly<{ handles: SpacingHandles; pointer: SpacingPointer }> | null;
  /** The `arcHandles` query result for `snapshot` (V-131; null without such handles). */
  arcHandles?: ArcHandles | null;
  /** The `textEditOverlay` query result in CSS px (null outside text edit mode). */
  textEdit?: TextEditMarkers | null;
  /** V-25 slice 6: the edited text's box outline in CSS px (studio layout only, else null). */
  textBox?: readonly (readonly [number, number])[] | null;
  /** V-25 slice 7: the caret's stroke (black by default, the M6b look). */
  caretColour?: string;
  /** V-25 slice 8: the pointer's page point over the canvas, for the pen's next segment. */
  penCursor?: PagePoint | null;
  /** V-37 section 6.3: the focused layer of an instance, its rotated box in page space. */
  instanceFocus?: readonly PagePoint[] | null;
  /** V-100: the `distances` query result for the pointer's place, or null. */
  distances?: DistanceOverlay | null;
}>;

type ToScreen = (x: number, y: number) => [number, number];

/** `#rrggbb` of a colour's straight channels. */
function colorHex(color: Readonly<{ r: number; g: number; b: number }>): string {
  const byte = (v: number) =>
    Math.round(Math.min(1, Math.max(0, v)) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${byte(color.r)}${byte(color.g)}${byte(color.b)}`;
}

const PATH_COLOUR = '#1e78ff';

/** V-74: the attributes of a guide line and of the white casing drawn below it. */
const PATH_LINE = { fill: 'none', stroke: PATH_COLOUR, strokeWidth: 2 } as const;
const PATH_CASING = {
  fill: 'none',
  stroke: '#fff',
  strokeWidth: 4,
  strokeLinejoin: 'round',
} as const;
/** V-79: the edited path's outline is thinner than its handle lines, to tell the two apart. */
const OUTLINE_WIDTH = 1.5;
/** V-74: the white rim below a marker of the same shape, 1 px beyond its 1 px blue outline. */
const MARKER_RIM = { fill: '#fff', stroke: '#fff', strokeWidth: 3 } as const;

function ToolShape({
  overlay,
  cursor,
  toScreen,
}: {
  overlay: ToolOverlay;
  cursor: PagePoint | null;
  toScreen: ToScreen;
}) {
  if (overlay.kind === 'marquee') {
    const [x, y] = toScreen(overlay.frame.x, overlay.frame.y);
    const [x2, y2] = toScreen(
      overlay.frame.x + overlay.frame.width,
      overlay.frame.y + overlay.frame.height,
    );
    return (
      <rect
        data-testid="marquee"
        x={x}
        y={y}
        width={x2 - x}
        height={y2 - y}
        fill="rgba(30, 120, 255, 0.1)"
        stroke="#1e78ff"
        strokeDasharray="4 2"
      />
    );
  }
  if (overlay.kind === 'eyedropper') {
    // V-39 contract, E7: a swatch of the sampled colour beside the pointer, and its hex.
    const [x, y] = toScreen(overlay.point.x, overlay.point.y);
    const hex = overlay.color === null ? null : colorHex(overlay.color);
    return (
      <g data-testid="eyedropper-loupe" data-color={hex ?? ''}>
        <circle cx={x + 18} cy={y - 18} r={13} fill="#fff" stroke="#000" strokeOpacity={0.4} />
        <circle
          cx={x + 18}
          cy={y - 18}
          r={10}
          fill={hex ?? 'transparent'}
          fillOpacity={overlay.color?.a ?? 0}
          stroke={hex === null ? '#999' : 'none'}
          strokeDasharray={hex === null ? '2 2' : undefined}
        />
        {hex === null ? null : (
          <text
            x={x + 34}
            y={y - 14}
            fontSize={11}
            fill="#fff"
            stroke="#000"
            strokeWidth={3}
            paintOrder="stroke"
          >
            {hex.toUpperCase()}
          </text>
        )}
      </g>
    );
  }
  const preview = penPreview(overlay.anchors, cursor, toScreen);
  if (preview === null) return null;
  return (
    <g data-testid="path-anchors" data-closing={preview.closing}>
      <g data-testid="pen-casing">
        <path d={preview.path} {...PATH_CASING} />
        {preview.next === null ? null : <path d={preview.next} {...PATH_CASING} />}
        {preview.handles.map(({ from, to }, index) => (
          <line key={index} x1={from[0]} y1={from[1]} x2={to[0]} y2={to[1]} {...PATH_CASING} />
        ))}
      </g>
      <path data-testid="pen-path" d={preview.path} {...PATH_LINE} strokeLinejoin="round" />
      {preview.next === null ? null : (
        <path data-testid="pen-next" d={preview.next} {...PATH_LINE} />
      )}
      {preview.handles.map(({ from, to }, index) => (
        <g key={`h-${index}`}>
          <line x1={from[0]} y1={from[1]} x2={to[0]} y2={to[1]} {...PATH_LINE} />
          <circle
            data-testid="pen-handle"
            cx={to[0]}
            cy={to[1]}
            r={3}
            fill={PATH_COLOUR}
            stroke="#fff"
          />
        </g>
      ))}
      {preview.anchors.map(([x, y], index) => {
        const closing = index === 0 && preview.closing;
        const place = { cx: x, cy: y, r: closing ? 5 : 3 };
        return (
          <g key={index}>
            <circle {...place} {...MARKER_RIM} />
            <circle
              data-testid="pen-anchor"
              {...place}
              fill={closing ? PATH_COLOUR : '#fff'}
              stroke={PATH_COLOUR}
            />
          </g>
        );
      })}
    </g>
  );
}

const SNAP_COLOUR = '#e0218a';
const TEXT_COLOUR = '#1e78ff';
/** V-37: the focused instance layer's thin outline. */
const FOCUS_COLOUR = '#e07a00';

function TextEditShapes({
  markers,
  caretColour,
}: {
  markers: TextEditMarkers;
  caretColour: string;
}) {
  return (
    <g data-testid="text-edit" data-id={markers.id ?? ''}>
      {markers.selection.map((points, index) => (
        <polygon
          key={`s-${index}`}
          data-testid="text-selection"
          data-points={JSON.stringify(points)}
          points={points.map(([x, y]) => `${x},${y}`).join(' ')}
          fill="rgba(30, 120, 255, 0.3)"
          stroke="none"
        />
      ))}
      {markers.composition.map((segment, index) => (
        <line
          key={`c-${index}`}
          data-testid="text-composition"
          {...segment}
          stroke={TEXT_COLOUR}
          strokeWidth={2}
        />
      ))}
      {markers.caret === null ? null : (
        <line
          data-testid="text-caret"
          data-x1={markers.caret.x1}
          data-y1={markers.caret.y1}
          data-x2={markers.caret.x2}
          data-y2={markers.caret.y2}
          {...markers.caret}
          stroke={caretColour}
          strokeWidth={1}
        />
      )}
    </g>
  );
}

function PathShapes({ overlay, snapshot }: { overlay: PathEditOverlay; snapshot: EditorSnapshot }) {
  const { anchors, handles } = pathMarkers(overlay, snapshot.viewport);
  const outline = pathOutline(snapshot, overlay.id);
  return (
    <g data-testid="path-edit" data-path={overlay.id}>
      <g data-testid="path-casing">
        {outline === null ? null : (
          <path d={outline} {...PATH_CASING} strokeWidth={OUTLINE_WIDTH + 2} />
        )}
        {handles.map((handle) => (
          <line
            key={`${handle.subpath}-${handle.anchor}-${handle.side}`}
            x1={handle.anchorX}
            y1={handle.anchorY}
            x2={handle.x}
            y2={handle.y}
            {...PATH_CASING}
          />
        ))}
      </g>
      {outline === null ? null : (
        <path
          data-testid="path-outline"
          d={outline}
          {...PATH_LINE}
          strokeWidth={OUTLINE_WIDTH}
          strokeLinejoin="round"
        />
      )}
      {handles.map((handle) => (
        <g key={`h-${handle.subpath}-${handle.anchor}-${handle.side}`}>
          <line
            x1={handle.anchorX}
            y1={handle.anchorY}
            x2={handle.x}
            y2={handle.y}
            {...PATH_LINE}
          />
          <circle cx={handle.x} cy={handle.y} r={3} {...MARKER_RIM} />
          <circle
            data-testid="path-handle"
            data-subpath={handle.subpath}
            data-anchor={handle.anchor}
            data-side={handle.side}
            data-x={handle.x}
            data-y={handle.y}
            cx={handle.x}
            cy={handle.y}
            r={3}
            fill="#fff"
            stroke={PATH_COLOUR}
          />
        </g>
      ))}
      {anchors.map((anchor) => {
        const place = { x: anchor.x - 3.5, y: anchor.y - 3.5, width: 7, height: 7 };
        return (
          <g key={`a-${anchor.subpath}-${anchor.anchor}`}>
            <rect {...place} {...MARKER_RIM} />
            <rect
              data-testid="path-anchor"
              data-subpath={anchor.subpath}
              data-anchor={anchor.anchor}
              data-selected={anchor.selected}
              data-mirrored={anchor.mirrored}
              data-x={anchor.x}
              data-y={anchor.y}
              {...place}
              fill={anchor.selected ? PATH_COLOUR : '#fff'}
              stroke={PATH_COLOUR}
            />
          </g>
        );
      })}
    </g>
  );
}

function SnapShapes({
  snap,
  handles,
  toScreen,
}: {
  snap: SnapOverlay;
  handles: SelectionHandles | null;
  toScreen: ToScreen;
}) {
  const segment = ({ a, b }: Readonly<{ a: PagePoint; b: PagePoint }>) => {
    const [x1, y1] = toScreen(a.x, a.y);
    const [x2, y2] = toScreen(b.x, b.y);
    return { x1, y1, x2, y2 };
  };
  // The label sits at the handle box's centre, the rotate pivot of a one-node rotation.
  const centre =
    handles === null
      ? null
      : toScreen(
          (handles.corners[0].x + handles.corners[2].x) / 2,
          (handles.corners[0].y + handles.corners[2].y) / 2,
        );
  return (
    <g data-testid="snap">
      {snap.guides.map((guide, index) => (
        <line
          key={`guide-${index}`}
          data-testid="snap-guide"
          {...segment(guide)}
          stroke={SNAP_COLOUR}
          strokeWidth={1}
        />
      ))}
      {snap.gaps.map((gap, index) => (
        <line
          key={`gap-${index}`}
          data-testid="snap-gap"
          {...segment(gap)}
          stroke={SNAP_COLOUR}
          strokeWidth={1}
          strokeDasharray="2 2"
          markerStart="url(#snap-tick)"
          markerEnd="url(#snap-tick)"
        />
      ))}
      {snap.angle === null || centre === null ? null : (
        <text
          data-testid="snap-angle"
          data-angle={snap.angle}
          x={centre[0] + 8}
          y={centre[1] - 8}
          fill={SNAP_COLOUR}
          fontSize={12}
        >
          {degreesLabel(snap.angle)}
        </text>
      )}
    </g>
  );
}

export function SelectionOverlay({
  snapshot,
  handles,
  width,
  height,
  pathOverlay = null,
  imageCrop = null,
  gradient = null,
  cornerHandles = null,
  spacing = null,
  arcHandles = null,
  textEdit = null,
  textBox = null,
  caretColour = '#000',
  penCursor = null,
  instanceFocus = null,
  distances = null,
}: Props) {
  const { position, zoom } = snapshot.viewport;
  const toScreen = (x: number, y: number): [number, number] => [
    (x - position.x) * zoom,
    (y - position.y) * zoom,
  ];
  const corners = handles === null ? [] : handles.corners.map((p) => toScreen(p.x, p.y));
  const outline = corners.map(([x, y]) => `${x},${y}`).join(' ');
  // A straight line's box has no width or no height (but for rounding, when several are selected):
  // the outline lies on the line and would hide it.
  const flat =
    corners.length > 0 &&
    [corners[0]!, corners[2]!].some(
      ([x, y]) => Math.hypot(x - corners[1]![0], y - corners[1]![1]) < 0.01,
    );
  // Only the handles the select tool can pick (a zero-size axis has no edge handles on it).
  const points = handles === null ? [] : handles.handles.map((p) => toScreen(p.x, p.y));
  const scope = snapshot.scope === null ? null : nodePageCorners(snapshot.document, snapshot.scope);
  return (
    <svg width={width} height={height} style={{ position: 'absolute', inset: 0 }}>
      <defs>
        <marker id="snap-tick" viewBox="0 0 2 8" refX={1} refY={4} markerWidth={2} markerHeight={8}>
          <rect width={2} height={8} fill={SNAP_COLOUR} />
        </marker>
      </defs>
      {scope === null ? null : (
        <polygon
          data-testid="scope"
          data-scope={snapshot.scope ?? ''}
          points={scope
            .map((p) => toScreen(p.x, p.y))
            .map(([x, y]) => `${x},${y}`)
            .join(' ')}
          fill="none"
          stroke="#8a5cf6"
          strokeDasharray="6 3"
        />
      )}
      {handles === null ? null : (
        <>
          {flat ? null : (
            <polygon
              data-testid="selection-casing"
              points={outline}
              fill="none"
              stroke="#fff"
              strokeWidth={4}
            />
          )}
          <polygon
            data-testid="selection"
            data-rotation={handles.rotation}
            points={outline}
            fill="none"
            stroke="#1e78ff"
            strokeWidth={flat ? 1 : 2}
          />
        </>
      )}
      {instanceFocus === null ? null : (
        <polygon
          data-testid="instance-focus"
          points={instanceFocus
            .map((p) => toScreen(p.x, p.y))
            .map(([x, y]) => `${x},${y}`)
            .join(' ')}
          fill="none"
          stroke={FOCUS_COLOUR}
          strokeWidth={1}
        />
      )}
      {points.map(([x, y], index) => (
        <rect
          key={index}
          data-testid="handle"
          x={x - 3}
          y={y - 3}
          width={6}
          height={6}
          fill="#fff"
          stroke="#1e78ff"
        />
      ))}
      {spacing === null ? null : (
        <SpacingHandleShapes
          spacing={spacing.handles}
          handles={handles}
          cornerHandles={cornerHandles}
          pointer={spacing.pointer}
          camera={snapshot.viewport}
        />
      )}
      {cornerHandles === null ? null : (
        <CornerHandleShapes handles={cornerHandles} camera={snapshot.viewport} />
      )}
      {arcHandles === null ? null : (
        <ArcHandleShapes handles={arcHandles} camera={snapshot.viewport} />
      )}
      {imageCrop === null ? null : (
        <ImageCropShapes
          overlay={imageCrop}
          asset={snapshot.document.images?.[imageCrop.image]}
          adjust={croppedAdjust(snapshot.document.nodes[imageCrop.id])}
          camera={snapshot.viewport}
          width={width}
          height={height}
        />
      )}
      {gradient === null ? null : <GradientShapes overlay={gradient} camera={snapshot.viewport} />}
      {pathOverlay === null ? null : <PathShapes overlay={pathOverlay} snapshot={snapshot} />}
      {textBox === null ? null : (
        <polygon
          data-testid="text-edit-box"
          points={textBox.map(([x, y]) => `${x},${y}`).join(' ')}
          fill="none"
          stroke={TEXT_COLOUR}
        />
      )}
      {textEdit === null ? null : <TextEditShapes markers={textEdit} caretColour={caretColour} />}
      {snapshot.overlay === null ? null : (
        <ToolShape overlay={snapshot.overlay} cursor={penCursor} toScreen={toScreen} />
      )}
      {snapshot.snap === null ? null : (
        <SnapShapes snap={snapshot.snap} handles={handles} toScreen={toScreen} />
      )}
      {distances === null ? null : (
        <DistanceShapes overlay={distances} camera={snapshot.viewport} />
      )}
    </svg>
  );
}
