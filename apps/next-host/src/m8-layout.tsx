import {
  AppearancePanel,
  EditorPanels,
  LayerTree,
  PropertyPanel,
  type UiExtension,
} from '@vector-studio/ui';
import { memo } from 'react';
import { starUiExtension, studioStarUiExtension } from './m8-star-panel';
import { faultPanelsQuery, testUiPanels } from './m8-test-panels';
import { studioDebug, studioLayout } from './v25-layout';
import { COLOUR_PICKER_CSS } from './v149-colour-picker-css';

// MVP M8 contract, M8-N1, M8-N3 and M8-N5 (M8-U6): the right side of next-host's canvas row.
//
// - Without `?bench=1`, the right column: `LayerTree` (240 px, its list scrolling), then the
//   property panel (the Appearance section directly under the tree, without its own size or
//   scroller, then the transform, layer, line, constraint, text and symbol sections), then the
//   extension panels. The column has the canvas row's height with `overflow-y: auto`, so it is
//   the only scroller: focusing a control in it scrolls the column, never the window, and the
//   page is no taller than at 17a2b0a. Its width is the 17a2b0a aside's: the same 300 px flex
//   basis, shrinking as the aside shrank (when a classic window scrollbar narrows the viewport,
//   or beside the wider bench canvas), so the layout is no wider than at 17a2b0a in any config;
//   the specs compare it with the aside width measured per config, not with 300.
// - With `?bench=1`, exactly the 17a2b0a aside: `AppearancePanel` with its default `'aside'`
//   layout (300 px, `maxHeight` 640, its own scroller) and none of the M8 sections or panels,
//   so the E26, E30 and M9 measurements see the 17a2b0a component set (M8-N5).

/** The 17a2b0a Appearance aside's width, the right column's flex basis (it shrinks alike). */
export const ASIDE_BASIS = 300;

/**
 * V146-L3: the page and layer lists' heights from before their buttons were icons, so row 2, the
 * canvas origin and the layer tree's window stay (M8-N3): 21 px buttons and 37 px rows.
 */
export const M8_LIST_CSS = `
[data-testid='pages'] ~ button, [role='toolbar'].vs-arrange button { min-height: 21px; padding-block: 0; }
[data-testid='layers'] li { min-height: 37px; }
button { word-break: keep-all; }
`;

/** The right column's style for a canvas row of `height` CSS px (M8-N3). */
export function rightColumnStyle(height: number) {
  return {
    width: ASIDE_BASIS,
    flexShrink: 1,
    minWidth: 0,
    height,
    overflowY: 'auto',
    boxSizing: 'border-box',
  } as const;
}

/**
 * The UI extensions the page passes to `PanelProvider` (M8-P1, M8-N2): none with `?bench=1`;
 * else the `ext.star` panel (in the studio without `?debug=1`, its fields only, V62-D1), plus
 * the `test.ui` fault panels with `?test=1&faults=1` only.
 */
export function hostContributions(search: string, bench: boolean): readonly UiExtension[] {
  if (bench) return [];
  const star =
    studioLayout(search) && !studioDebug(search) ? studioStarUiExtension : starUiExtension;
  return faultPanelsQuery(search) ? [star, testUiPanels] : [star];
}

/**
 * The right side of the canvas row (M8-N3, M8-N5); `height` is the canvas row's height. V-20
 * contract, lever L1: memoized, so the page's render on every editor event stops here; the
 * column's components render on their own selectors only.
 */
export const CanvasSide = memo(function CanvasSide({
  bench,
  height,
}: Readonly<{ bench: boolean; height: number }>) {
  if (bench) return <AppearancePanel />;
  return (
    <div data-testid="right-column" style={rightColumnStyle(height)}>
      <style>{COLOUR_PICKER_CSS}</style>
      <LayerTree />
      <PropertyPanel />
      <EditorPanels />
    </div>
  );
});
