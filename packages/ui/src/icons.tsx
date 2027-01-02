import type { ReactNode } from 'react';

// V-25: the toolbar's 16 px line icons, drawn in `currentColor` so a host's text colour themes
// them. Decorative: each button names itself with `aria-label`.

const PATHS: Readonly<Record<string, ReactNode>> = {
  // V-154: the find panel's buttons.
  'chevron-up': <path d="M4 10 L8 6 L12 10" />,
  'chevron-down': <path d="M4 6 L8 10 L12 6" />,
  // V-159: the handle of a row that can be dragged, two columns of dots.
  grip: (
    <g fill="currentColor" stroke="none">
      {[5.5, 10.5].flatMap((x) =>
        [3, 8, 13].map((y) => <circle key={`${x} ${y}`} cx={x} cy={y} r="1.5" />),
      )}
    </g>
  ),
  close: <path d="M4 4 L12 12 M12 4 L4 12" />,
  select: <path d="M3.5 2.5 L12.5 8 L8.4 9 L10.6 13.3 L9 14 L6.9 9.8 L3.5 12.5 Z" />,
  // V-108: a small box growing into a large one along an arrow.
  scale: (
    <>
      <rect x="2.5" y="8.5" width="5" height="5" />
      <path d="M2.5 6 V2.5 H13.5 V13.5 H10 M8.5 7.5 L11.5 4.5 M9 4.5 H11.5 V7" />
    </>
  ),
  // V-145: an open hand.
  hand: (
    <path d="M5 9 V4.2 A1 1 0 0 1 7 4.2 V7.5 V2.8 A1 1 0 0 1 9 2.8 V7.5 V3.6 A1 1 0 0 1 11 3.6 V8 V5.4 A1 1 0 0 1 13 5.4 V10 A4.5 4.5 0 0 1 8.5 14.5 C6.5 14.5 5.5 13.5 4.5 12 L2.6 9.4 A1 1 0 0 1 4.2 8.2 L5 9" />
  ),
  rectangle: <rect x="2.5" y="3.5" width="11" height="9" rx="0.5" />,
  ellipse: <ellipse cx="8" cy="8" rx="5.5" ry="5" />,
  line: <path d="M3 13 L13 3" />,
  frame: <path d="M5 1.5 V14.5 M11 1.5 V14.5 M1.5 5 H14.5 M1.5 11 H14.5" />,
  // V-174: an area with its name above its top left corner.
  section: <path d="M2 6 H14 V14 H2 Z M2 6 V2.5 H8 V6" />,
  path: (
    <>
      <path d="M2.5 13.5 C4 7 8 4 13.5 2.5" />
      <rect x="1" y="12" width="3" height="3" />
      <rect x="12" y="1" width="3" height="3" />
    </>
  ),
  text: <path d="M3 3.5 H13 M8 3.5 V13.5 M6 13.5 H10" />,
  // V-40: a freehand squiggle with a pencil tip, and a pentagon.
  pencil: (
    <>
      <path d="M1.5 12.5 C3 9.5 5 14 7 11 S9.5 8 10.5 9" />
      <path d="M9.5 6.5 L13 3 L14.5 4.5 L11 8 L9 8.5 Z" />
    </>
  ),
  polygon: <path d="M8 2 L14 6.5 L11.7 13.5 H4.3 L2 6.5 Z" />,
  // V-110: a five-pointed star.
  star: (
    <path d="M8 1.5 L9.7 6.2 L14.7 6.3 L10.7 9.4 L12.1 14.2 L8 11.4 L3.9 14.2 L5.3 9.4 L1.3 6.3 L6.3 6.2 Z" />
  ),
  // V-39: a pipette, tip at the lower left.
  eyedropper: (
    <path d="M2.5 13.5 L3.5 12.5 L9 7 M7 5 L11 9 M9 3 L13 7 M10.2 1.8 A2 2 0 0 1 14.2 5.8 L12.5 7.5 L8.5 3.5 Z M9 7 L3.5 12.5" />
  ),
  undo: <path d="M5.5 3.5 L2.5 6.5 L5.5 9.5 M2.5 6.5 H10 A3.5 3.5 0 0 1 10 13.5 H7" />,
  redo: <path d="M10.5 3.5 L13.5 6.5 L10.5 9.5 M13.5 6.5 H6 A3.5 3.5 0 0 0 6 13.5 H9" />,
  group: (
    <>
      <rect x="1.5" y="1.5" width="13" height="13" strokeDasharray="2 2" />
      <rect x="4" y="4" width="4" height="4" />
      <rect x="8" y="8" width="4" height="4" />
    </>
  ),
  ungroup: (
    <>
      <rect x="2" y="2" width="5" height="5" />
      <rect x="9" y="9" width="5" height="5" />
    </>
  ),
  mask: (
    <>
      <circle cx="6" cy="8" r="4.5" />
      <circle cx="10" cy="8" r="4.5" />
    </>
  ),
  delete: (
    <path d="M2.5 4.5 H13.5 M6 4.5 V2.5 H10 V4.5 M4 4.5 L4.8 14 H11.2 L12 4.5 M6.8 7 V11.5 M9.2 7 V11.5" />
  ),
  'toggle-closed': (
    <>
      <path d="M3 12 C3 5 13 5 13 12" />
      <circle cx="3" cy="12" r="1.5" />
      <circle cx="13" cy="12" r="1.5" />
    </>
  ),
  'create-symbol': <path d="M8 1.5 L14.5 8 L8 14.5 L1.5 8 Z M8 5 L11 8 L8 11 L5 8 Z" />,
  // V-37: a component set, four diamonds (its variants), on the layer row.
  'symbol-set': (
    <path d="M4 1.5 L6.5 4 L4 6.5 L1.5 4 Z M12 1.5 L14.5 4 L12 6.5 L9.5 4 Z M4 9.5 L6.5 12 L4 14.5 L1.5 12 Z M12 9.5 L14.5 12 L12 14.5 L9.5 12 Z" />
  ),
  'create-instance': <path d="M8 1.5 L14.5 8 L8 14.5 L1.5 8 Z" />,
  detach: <path d="M8 1.5 L11 4.5 M14.5 8 L11.5 11 M8 14.5 L5 11.5 M1.5 8 L4.5 5" />,
  // E41-U3b: two overlapping squares, the result region filled.
  'boolean-union': (
    <path d="M2 2 H10 V6 H14 V14 H6 V10 H2 Z" fill="currentColor" fillOpacity={0.35} />
  ),
  'boolean-subtract': (
    <>
      <path d="M2 2 H10 V6 H6 V10 H2 Z" fill="currentColor" fillOpacity={0.35} />
      <path d="M6 6 H14 V14 H6 Z" strokeDasharray="1.5 1.5" />
    </>
  ),
  'boolean-intersect': (
    <>
      <path d="M2 2 H10 V10 H2 Z M6 6 H14 V14 H6 Z" strokeDasharray="1.5 1.5" />
      <path d="M6 6 H10 V10 H6 Z" fill="currentColor" fillOpacity={0.35} />
    </>
  ),
  'boolean-exclude': (
    <path
      d="M2 2 H10 V6 H14 V14 H6 V10 H2 Z M6 6 H10 V10 H6 Z"
      fill="currentColor"
      fillOpacity={0.35}
      fillRule="evenodd"
    />
  ),
  // V129-F2: a boolean that draws nothing.
  warning: (
    <>
      <path d="M8 2 L14.5 13.5 H1.5 Z" />
      <path d="M8 6.5 V10 M8 11.6 V12" />
    </>
  ),
  // V-32: an image fill's layer row mark, and the Place image button.
  image: (
    <>
      <rect x="1.5" y="2.5" width="13" height="11" rx="1.25" />
      <circle cx="5.5" cy="6" r="1.25" />
      <path d="M2 12.5 L6 8.5 L9 11.5 L11 9.5 L14 12.5" />
    </>
  ),
  'place-image': (
    <>
      <rect x="1.5" y="2.5" width="13" height="11" rx="1.25" />
      <circle cx="5.5" cy="6" r="1.25" />
      <path d="M2 12.5 L6 8.5 L9 11.5 L11 9.5 L14 12.5" />
    </>
  ),
  // V-31: the layer row's visibility and lock buttons.
  eye: (
    <>
      <path d="M1.5 8 C3.5 4.5 5.5 3.5 8 3.5 C10.5 3.5 12.5 4.5 14.5 8 C12.5 11.5 10.5 12.5 8 12.5 C5.5 12.5 3.5 11.5 1.5 8 Z" />
      <circle cx="8" cy="8" r="2" />
    </>
  ),
  'eye-off': (
    <path d="M2 10 C4 11.7 6 12.5 8 12.5 C10 12.5 12 11.7 14 10 M4 11.5 L3 13 M8 12.5 V14.5 M12 11.5 L13 13" />
  ),
  lock: (
    <>
      <rect x="3.5" y="7" width="9" height="7" rx="1" />
      <path d="M5.5 7 V5 A2.5 2.5 0 0 1 10.5 5 V7" />
    </>
  ),
  unlock: (
    <>
      <rect x="3.5" y="7" width="9" height="7" rx="1" />
      <path d="M5.5 7 V5 A2.5 2.5 0 0 1 10.5 4" />
    </>
  ),
  // V-169: a thick edge around an inner box, and two overlapping squares, the first on top.
  'strokes-in-layout': (
    <>
      <path d="M1.5 1.5 H14.5 V14.5 H1.5 Z M4 4 V12 H12 V4 Z" fill="currentColor" stroke="none" />
      <rect x="6" y="6" width="4" height="4" />
    </>
  ),
  'first-on-top': (
    <>
      <rect x="2" y="2" width="8" height="8" fill="currentColor" fillOpacity={0.35} />
      <path d="M10 6 H14 V14 H6 V10" />
    </>
  ),
  // V146-R2: which corner a radius field sets.
  'corner-top-left': <path d="M3 14 V9 A6 6 0 0 1 9 3 H14" />,
  'corner-top-right': <path d="M2 3 H7 A6 6 0 0 1 13 9 V14" />,
  'corner-bottom-left': <path d="M3 2 V7 A6 6 0 0 0 9 13 H14" />,
  'corner-bottom-right': <path d="M13 2 V7 A6 6 0 0 1 7 13 H2" />,
  // V146-L1, L2: the page list's and the layer order's buttons, by test ID.
  'add-page': <path d="M8 3 V13 M3 8 H13" />,
  'duplicate-page': <path d="M5.5 5.5 H13.5 V13.5 H5.5 Z M10.5 5.5 V2.5 H2.5 V10.5 H5.5" />,
  'remove-page': <path d="M3 8 H13" />,
  'reorder-forward': <path d="M8 13 V3 M4 7 L8 3 L12 7" />,
  'reorder-backward': <path d="M8 3 V13 M4 9 L8 13 L12 9" />,
  'reorder-front': <path d="M3 2.5 H13 M8 14 V5.5 M4 9.5 L8 5.5 L12 9.5" />,
  'reorder-back': <path d="M3 13.5 H13 M8 2 V10.5 M4 6.5 L8 10.5 L12 6.5" />,
  // V-42: two bars against the line they align to, and bars with even gaps between two lines.
  'align-left': <path d="M2.5 2 V14 M5 4 H13.5 V6.5 H5 Z M5 9.5 H10 V12 H5 Z" />,
  'align-hcenter': (
    <path d="M8 1.5 V4 M8 6.5 V9.5 M8 12 V14.5 M3 4 H13 V6.5 H3 Z M5 9.5 H11 V12 H5 Z" />
  ),
  'align-right': <path d="M13.5 2 V14 M2.5 4 H11 V6.5 H2.5 Z M6 9.5 H11 V12 H6 Z" />,
  'align-top': <path d="M2 2.5 H14 M4 5 V13.5 H6.5 V5 Z M9.5 5 V10 H12 V5 Z" />,
  'align-vcenter': (
    <path d="M1.5 8 H4 M6.5 8 H9.5 M12 8 H14.5 M4 3 V13 H6.5 V3 Z M9.5 5 V11 H12 V5 Z" />
  ),
  'align-bottom': <path d="M2 13.5 H14 M4 2.5 V11 H6.5 V2.5 Z M9.5 6 V11 H12 V6 Z" />,
  'distribute-horizontal': <path d="M2.5 2 V14 M13.5 2 V14 M6.5 4.5 H9.5 V11.5 H6.5 Z" />,
  // V-70: three items, the dots drawn as round line ends.
  'bullet-list': (
    <>
      <path d="M2.75 4 h0 M2.75 8 h0 M2.75 12 h0" strokeWidth={2.5} />
      <path d="M6 4 H14 M6 8 H14 M6 12 H14" />
    </>
  ),
  // V-112: three items, each with a short mark of its own height in place of a digit.
  'numbered-list': (
    <>
      <path d="M2.75 2.75 V5.25 M2 9.25 V6.75 H3.5 V9.25 M2 10.75 H3.5 V13.25 H2 M2 12 H3.5" />
      <path d="M6 4 H14 M6 8 H14 M6 12 H14" />
    </>
  ),
  // V-163: two links of a chain on the diagonal, joined by a bar.
  link: (
    <path d="M7 4.5 L8.8 2.7 A3.18 3.18 0 0 1 13.3 7.2 L11.5 9 M9 11.5 L7.2 13.3 A3.18 3.18 0 0 1 2.7 8.8 L4.5 7 M6 10 L10 6" />
  ),
  // V-170: a corner drawn as one smooth curve, with the ends of its bend marked.
  'corner-smoothing': (
    <>
      <path d="M2 13.5 C2 5.5 5.5 2 13.5 2" />
      <path d="M2 13.5 h0 M13.5 2 h0" strokeWidth={3} />
    </>
  ),
  // V-53: two triangles facing each other across the mirror line.
  'flip-horizontal': <path d="M8 1.5 V14.5 M6 4 V12 H1.5 Z M10 4 V12 H14.5 Z" />,
  'flip-vertical': <path d="M1.5 8 H14.5 M4 6 H12 V1.5 Z M4 10 H12 V14.5 Z" />,
  'distribute-vertical': <path d="M2 2.5 H14 M2 13.5 H14 M4.5 6.5 H11.5 V9.5 H4.5 Z" />,
  // V-151: four layers in two even columns and rows.
  'tidy-up': (
    <path d="M2.5 2.5 H6.5 V6.5 H2.5 Z M9.5 2.5 H13.5 V6.5 H9.5 Z M2.5 9.5 H6.5 V13.5 H2.5 Z M9.5 9.5 H13.5 V13.5 H9.5 Z" />
  ),
};

/** Whether `name` has an icon. */
export function hasIcon(name: string): boolean {
  return Object.hasOwn(PATHS, name);
}

/** The icon named `name` (a tool ID or an action button's test ID), or null. */
export function Icon({ name, size = 16 }: Readonly<{ name: string; size?: number }>) {
  if (!hasIcon(name)) return null;
  return (
    <svg
      aria-hidden
      focusable="false"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinejoin="round"
      strokeLinecap="round"
      style={{ display: 'block' }}
    >
      {PATHS[name]}
    </svg>
  );
}
