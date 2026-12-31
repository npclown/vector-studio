import {
  layerTypography,
  type Command,
  type DocumentV8,
  type NamedTextStyle,
  type OverrideTypographyInput,
  type TextNodeV8,
} from '@vector-studio/react';

// V-172 contract (docs/plans/viz-v172-instance-text-style-overrides-contract.md), section 7: the
// text style of a focused text layer of an instance.

/** What the group "Text style" shows of a text layer. */
export type TypographyControls = Readonly<{
  /** The text as the instance shows it, in the component's space (V172-X1). */
  text: TextNodeV8;
  /** The text style the menu shows (V172-P2), or null for "None". */
  style: string | null;
  /** Whether "None" is offered: this instance's own record names the style. */
  freeable: boolean;
  /** Whether this instance stores a typography for the layer (V172-P3). */
  stored: boolean;
}>;

/** Whether every part of `text` has the look of `style` (V81-S2). */
const looksAs = (text: TextNodeV8, style: NamedTextStyle): boolean =>
  text.letterSpacing === style.letterSpacing &&
  text.lineHeight === style.lineHeight &&
  text.lineHeightPx === style.lineHeightPx &&
  text.runs.every(
    (run) =>
      run.family === style.family &&
      run.size === style.size &&
      (run.weight ?? 400) === (style.weight ?? 400) &&
      (run.italic === true) === (style.italic === true) &&
      run.letterSpacing === undefined,
  );

/** The controls of the text layer `layer` of instance `id`, or null for another layer. */
export function typographyControls(
  document: DocumentV8,
  id: string,
  layer: string,
): TypographyControls | null {
  const shown = layerTypography(document, id, layer);
  const instance = document.nodes[id];
  if (shown === null || instance?.type !== 'instance') return null;
  const { record, text } = shown;
  const { overrides } = instance;
  const own =
    overrides !== undefined && Object.hasOwn(overrides, layer)
      ? overrides[layer]!.typography
      : undefined;
  const style = document.textStyles?.find((entry) => entry.id === shown.style);
  // Without a record the style is the component's, which other words can have left.
  const named = style !== undefined && (record !== null || looksAs(text, style));
  return {
    text,
    style: named ? style.id : null,
    freeable: own?.style !== undefined,
    stored: own !== undefined,
  };
}

/** One edit of the layer's typography. */
export const typographyCommand = (
  id: string,
  layer: string,
  typography: OverrideTypographyInput | null,
): Command => ({ type: 'setInstanceTypography', id, node: layer, typography });
