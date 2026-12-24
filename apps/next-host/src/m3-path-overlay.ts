import type { EditorSnapshot, PathEditOverlay } from '@vector-studio/editor-core';
import { nodeToPage } from './m2-geometry';

// M3-U4 (MVP M3 contract, sections 4 and 5.1): the host side of the next-host page's path edit
// mode, kept pure so it is unit tested without a DOM. The editor decides every behaviour; these
// helpers only draw the `pathOverlay` query result and, since V-79, the edited path's outline.
// The toggle-closed button's command moved to `@vector-studio/ui`'s toolbar (MVP M8 contract,
// M8-L1; removed here in M8-U6).

type Camera = EditorSnapshot['viewport'];

/** An anchor marker in CSS pixels over the canvas. */
export type AnchorMarker = Readonly<{
  subpath: number;
  anchor: number;
  x: number;
  y: number;
  selected: boolean;
  mirrored: boolean;
}>;

/** A visible handle marker in CSS pixels, with its anchor's place for the handle line. */
export type HandleMarker = Readonly<{
  subpath: number;
  anchor: number;
  side: 'in' | 'out';
  x: number;
  y: number;
  anchorX: number;
  anchorY: number;
}>;

export type PathMarkers = Readonly<{
  anchors: readonly AnchorMarker[];
  handles: readonly HandleMarker[];
}>;

/**
 * The markers of a `pathOverlay` result at `camera`: CSS px = (page − position) · zoom, one per
 * overlay anchor and one per visible (non-null) handle, in overlay order, `in` before `out`.
 */
export function pathMarkers(overlay: PathEditOverlay | null, camera: Camera): PathMarkers {
  if (overlay === null) return { anchors: [], handles: [] };
  const { position, zoom } = camera;
  const x = (value: number) => (value - position.x) * zoom;
  const y = (value: number) => (value - position.y) * zoom;
  const anchors: AnchorMarker[] = [];
  const handles: HandleMarker[] = [];
  overlay.subpaths.forEach((subpath, s) => {
    subpath.anchors.forEach((entry, a) => {
      const ax = x(entry.point.x);
      const ay = y(entry.point.y);
      anchors.push({
        subpath: s,
        anchor: a,
        x: ax,
        y: ay,
        selected: entry.selected,
        mirrored: entry.mirrored,
      });
      for (const side of ['in', 'out'] as const) {
        const handle = entry[side];
        if (handle === null) continue;
        handles.push({
          subpath: s,
          anchor: a,
          side,
          x: x(handle.x),
          y: y(handle.y),
          anchorX: ax,
          anchorY: ay,
        });
      }
    });
  });
  return { anchors, handles };
}

const POINTS = { move: 1, line: 1, cubic: 3, close: 0 } as const;
const LETTERS = { move: 'M', line: 'L', cubic: 'C', close: 'Z' } as const;

/**
 * V-79: the SVG `d`, in CSS px, of path node `id` at the snapshot's camera, or null when it is no
 * path. It reads the document, since the overlay query leaves out the handles that are not shown.
 */
export function pathOutline(
  { document, viewport }: Pick<EditorSnapshot, 'document' | 'viewport'>,
  id: string,
): string | null {
  const node = document.nodes[id];
  const toPage = nodeToPage(document, id);
  if (node?.type !== 'path' || toPage === null) return null;
  const { width, height } = node.frame;
  const { position, zoom } = viewport;
  const { verbs, points } = node.path;
  let at = 0;
  return verbs
    .map((verb) => {
      let command: string = LETTERS[verb];
      for (const end = at + 2 * POINTS[verb]; at < end; at += 2) {
        const page = toPage(points[at]! * width, points[at + 1]! * height);
        command += ` ${(page.x - position.x) * zoom} ${(page.y - position.y) * zoom}`;
      }
      return command;
    })
    .join(' ');
}
