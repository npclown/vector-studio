import type { DistanceOverlay, Editor, PagePoint, Platform } from '@vector-studio/editor-core';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

// V-100 contract (docs/plans/viz-v100-distances-contract.md), section 3: the distances from the
// selection to the layer under the pointer while Alt is held. The editor's `distances` query
// gives the lines in page space; this file keeps the pointer's place and the keys (V100-H1, H2,
// H4) and draws the result in CSS pixels (H3).

const LINE_COLOUR = '#f24822';
/** White text on it has a contrast of 5.4. */
const LABEL_COLOUR = '#c8320f';
const CASING = '#fff';
/** Half the length of the tick across each end of a line, in CSS px. */
const TICK = 3.5;
const LABEL_HEIGHT = 16;

type Camera = Readonly<{ position: PagePoint; zoom: number }>;
type ScreenSegment = Readonly<{ x1: number; y1: number; x2: number; y2: number }>;

/** V100-H3: at most two decimals, no trailing zeros. */
export function distanceLabel(distance: number): string {
  return String(Math.round(distance * 100) / 100);
}

/** What `DistanceShapes` draws, in CSS px of the canvas. */
export type DistanceScreenShapes = Readonly<{
  box: Readonly<{ x: number; y: number; width: number; height: number }>;
  lines: readonly Readonly<{
    line: ScreenSegment;
    ticks: readonly [ScreenSegment, ScreenSegment];
    label: Readonly<{ x: number; y: number; text: string }>;
    distance: number;
  }>[];
  extensions: readonly ScreenSegment[];
}>;

/** V100-H3: the query's result under `camera`. */
export function distanceShapes(
  overlay: DistanceOverlay,
  { position, zoom }: Camera,
): DistanceScreenShapes {
  const sx = (x: number) => (x - position.x) * zoom;
  const sy = (y: number) => (y - position.y) * zoom;
  const segment = ({ a, b }: Readonly<{ a: PagePoint; b: PagePoint }>): ScreenSegment => ({
    x1: sx(a.x),
    y1: sy(a.y),
    x2: sx(b.x),
    y2: sy(b.y),
  });
  return {
    box: {
      x: sx(overlay.to.x),
      y: sy(overlay.to.y),
      width: overlay.to.width * zoom,
      height: overlay.to.height * zoom,
    },
    lines: overlay.lines.map((entry) => {
      const line = segment(entry);
      // A line runs along one axis, so its ticks run along the other.
      const tick =
        line.y1 === line.y2
          ? (x: number, y: number) => ({ x1: x, y1: y - TICK, x2: x, y2: y + TICK })
          : (x: number, y: number) => ({ x1: x - TICK, y1: y, x2: x + TICK, y2: y });
      return {
        line,
        ticks: [tick(line.x1, line.y1), tick(line.x2, line.y2)] as const,
        label: {
          x: (line.x1 + line.x2) / 2,
          y: (line.y1 + line.y2) / 2,
          text: distanceLabel(entry.distance),
        },
        distance: entry.distance,
      };
    }),
    extensions: overlay.extensions.map(segment),
  };
}

/** V100-H3, H5. Every white casing lies below every red line, so none cuts a line. */
export function DistanceShapes({ overlay, camera }: { overlay: DistanceOverlay; camera: Camera }) {
  const { box, lines, extensions } = distanceShapes(overlay, camera);
  const strokes = lines.flatMap(({ line, ticks }) => [line, ...ticks]);
  return (
    <g data-testid="distances" data-target={overlay.target}>
      <rect
        data-testid="distance-target"
        {...box}
        fill="none"
        stroke={LINE_COLOUR}
        strokeWidth={1}
      />
      {extensions.map((extension, index) => (
        <line
          key={`extension-${index}`}
          data-testid="distance-extension"
          {...extension}
          stroke={LINE_COLOUR}
          strokeWidth={1}
          strokeDasharray="3 3"
        />
      ))}
      {strokes.map((stroke, index) => (
        <line key={`casing-${index}`} {...stroke} stroke={CASING} strokeWidth={3} />
      ))}
      {lines.map(({ line, ticks, distance }, index) => (
        <g key={`line-${index}`}>
          <line
            data-testid="distance-line"
            data-distance={distance}
            {...line}
            stroke={LINE_COLOUR}
            strokeWidth={1}
          />
          {ticks.map((tick, end) => (
            <line key={end} {...tick} stroke={LINE_COLOUR} strokeWidth={1} />
          ))}
        </g>
      ))}
      {lines.map(({ label }, index) => {
        const width = label.text.length * 6.5 + 8;
        return (
          <g key={`label-${index}`} data-testid="distance-label">
            <rect
              x={label.x - width / 2}
              y={label.y - LABEL_HEIGHT / 2}
              width={width}
              height={LABEL_HEIGHT}
              rx={3}
              fill={LABEL_COLOUR}
            />
            <text
              x={label.x}
              y={label.y}
              fill="#fff"
              fontSize={11}
              fontFamily="system-ui, sans-serif"
              textAnchor="middle"
              dominantBaseline="central"
            >
              {label.text}
            </text>
          </g>
        );
      })}
    </g>
  );
}

/** The pointer's place in the canvas in CSS px, with the deep key, while Alt is held. */
export type DistancePlace = Readonly<{ x: number; y: number; deep: boolean }>;

/** The page point of a place under the editor's current camera (V100-H2). */
export function placePagePoint(place: Readonly<{ x: number; y: number }>, camera: Camera) {
  return {
    x: camera.position.x + place.x / camera.zoom,
    y: camera.position.y + place.y / camera.zoom,
  };
}

type ModifierEvent = Readonly<{ altKey: boolean; ctrlKey: boolean; metaKey: boolean }>;

/**
 * V100-H1, H2, H4: keeps the pointer's place over the canvas and the Alt and deep keys, and
 * returns the place to measure at, or null. The page renders again only when that value changes.
 */
export function useDistancePointer(editor: Editor, platform: Platform) {
  const kept = useRef({
    place: null as Readonly<{ x: number; y: number }> | null,
    alt: false,
    deep: false,
    /** Whether a measurement has shown during the current hold of Alt (H4). */
    shown: false,
  });
  const [place, setPlace] = useState<DistancePlace | null>(null);
  /** Publishes the kept state and says whether a measurement shows for it. */
  const sync = (): boolean => {
    const state = kept.current;
    const next = state.place !== null && state.alt ? { ...state.place, deep: state.deep } : null;
    setPlace((previous) =>
      previous?.x === next?.x && previous?.y === next?.y && previous?.deep === next?.deep
        ? previous
        : next,
    );
    if (!state.alt) state.shown = false;
    if (next === null) return false;
    const point = placePagePoint(next, editor.getSnapshot().viewport);
    const shows = editor.query({ type: 'distances', point, deep: next.deep }) !== null;
    if (shows) state.shown = true;
    return shows;
  };
  const keys = (event: ModifierEvent) => {
    kept.current.alt = event.altKey;
    kept.current.deep = platform === 'mac' ? event.metaKey : event.ctrlKey;
  };
  // The latest closure for the window listeners, which are added once.
  const live = useRef({ sync, keys });
  live.current = { sync, keys };
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      // V47-K1: a platform can report Alt as another key (an IME, X11 with Shift held).
      const alt = event.key === 'Alt' || event.code === 'AltLeft' || event.code === 'AltRight';
      if (!alt && event.key !== 'Control' && event.key !== 'Meta') return;
      const held = kept.current.shown;
      live.current.keys(event);
      live.current.sync();
      // H4: a key-down after which a measurement shows, and every Alt event of a hold that has
      // shown one, its key-up included.
      if (alt && (held || kept.current.shown)) event.preventDefault();
    };
    const press = () => {
      kept.current.place = null;
      live.current.sync();
    };
    const blur = () => {
      kept.current.alt = false;
      kept.current.deep = false;
      live.current.sync();
    };
    window.addEventListener('keydown', key, true);
    window.addEventListener('keyup', key, true);
    window.addEventListener('pointerdown', press, true);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('keyup', key, true);
      window.removeEventListener('pointerdown', press, true);
      window.removeEventListener('blur', blur);
    };
  }, []);
  return {
    place,
    /**
     * A render drew a measurement for `place`. One can come up without a pointer or key event,
     * by a wheel pan or a change of the document under the pointer at rest, and counts for H4.
     */
    drawn() {
      if (kept.current.alt) kept.current.shown = true;
    },
    /** Every `pointermove` on the canvas host. */
    onPointerMove(event: ReactPointerEvent<HTMLElement>) {
      keys(event);
      const canvas = event.target instanceof HTMLCanvasElement ? event.target : null;
      if (canvas === null || event.buttons !== 0) kept.current.place = null;
      else {
        const rect = canvas.getBoundingClientRect();
        kept.current.place = {
          x: event.clientX - rect.left - canvas.clientLeft,
          y: event.clientY - rect.top - canvas.clientTop,
        };
      }
      sync();
    },
    onPointerLeave() {
      kept.current.place = null;
      sync();
    },
  };
}
