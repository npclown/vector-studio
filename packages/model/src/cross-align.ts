import type { AutoLayout } from './types.js';

/**
 * How `layout` aligns its participants across its direction (V169-S1): a column keeps a stored
 * `baseline`, which acts there as `start`.
 */
export function crossAlignOf(layout: AutoLayout): AutoLayout['counterAlign'] {
  if (layout.counterAlign === 'baseline' && layout.direction !== 'horizontal') return 'start';
  return layout.counterAlign;
}
