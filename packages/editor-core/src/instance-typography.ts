import {
  boundTypography,
  followsTextStyle,
  mapRuns,
  textStyleOf,
  TYPOGRAPHY_KEYS,
  withoutLetterSpacing,
  type InstanceNodeV8,
  type NamedTextStyle,
  type NodeV8,
  type OverrideTypography,
  type TextNodeV8,
} from '@vector-studio/model';

// The typography that instances give a text of their component (V-172 contract,
// docs/plans/viz-v172-instance-text-style-overrides-contract.md, section 4).

/**
 * The record that shows what `outer` over `inner` shows (V172-X1): key by key, with the style of
 * the outer one alone, and without the inner px line height under a bare outer line height.
 */
export function mergedTypography(
  inner: OverrideTypography | undefined,
  outer: OverrideTypography | undefined,
): OverrideTypography | undefined {
  if (inner === undefined || outer === undefined) return outer ?? inner;
  const { style: _style, lineHeightPx, ...rest } = inner;
  void _style;
  const px = outer.lineHeight === undefined && lineHeightPx !== undefined ? { lineHeightPx } : {};
  return { ...rest, ...px, ...outer };
}

/**
 * `node` in the typography `record` (V172-X1), with the binding of the record's style or none, and
 * without one of its font size under a size (V172-X5).
 */
export function withTypography(node: TextNodeV8, record: OverrideTypography): TextNodeV8 {
  const { style, family, size, weight, italic, letterSpacing, lineHeight } = record;
  const { bindings, lineHeightPx, ...rest } = node;
  const runs = mapRuns(node.runs, (run) => ({
    text: run.text,
    ...textStyleOf({
      ...(letterSpacing === undefined ? run : withoutLetterSpacing(run)),
      family: family ?? run.family,
      size: size ?? run.size,
      weight: weight ?? run.weight ?? 400,
      italic: italic ?? run.italic === true,
    }),
  }));
  const { textStyle: _textStyle, fontSize, ...others } = bindings ?? {};
  void _textStyle;
  const bound = {
    ...others,
    ...(fontSize === undefined || size !== undefined ? {} : { fontSize }),
    ...(style === undefined ? {} : { textStyle: { style } }),
  };
  const px = record.lineHeightPx ?? (lineHeight === undefined ? lineHeightPx : undefined);
  return {
    ...rest,
    runs,
    ...(letterSpacing === undefined ? {} : { letterSpacing }),
    ...(lineHeight === undefined ? {} : { lineHeight }),
    ...(px === undefined ? {} : { lineHeightPx: px }),
    ...(Object.keys(bound).length === 0 ? {} : { bindings: bound }),
  };
}

/** The keys of `record` that change `text`, line height and its px value judged as one (V172-C2). */
function changingKeys(record: OverrideTypography, text: TextNodeV8): OverrideTypography {
  const { family, size, weight, italic, letterSpacing, lineHeight } = record;
  const { runs } = text;
  const px = record.lineHeightPx ?? (lineHeight === undefined ? text.lineHeightPx : undefined);
  const tall =
    (lineHeight !== undefined && lineHeight !== text.lineHeight) || px !== text.lineHeightPx;
  const changes: Record<(typeof TYPOGRAPHY_KEYS)[number], boolean> = {
    family: runs.some((run) => run.family !== family),
    size: runs.some((run) => run.size !== size),
    weight: runs.some((run) => (run.weight ?? 400) !== weight),
    italic: runs.some((run) => (run.italic === true) !== italic),
    letterSpacing:
      letterSpacing !== text.letterSpacing || runs.some((run) => run.letterSpacing !== undefined),
    lineHeight: tall,
    lineHeightPx: tall,
  };
  return Object.fromEntries(
    TYPOGRAPHY_KEYS.flatMap((key) =>
      record[key] !== undefined && changes[key] ? [[key, record[key]] as const] : [],
    ),
  );
}

/**
 * What an instance stores of `record` over the layer `beneath` (V172-C2), or undefined for
 * nothing: a free record without the keys that change nothing; one bound to a style whole, unless
 * the layer has that style and its look anyway.
 */
export function storedTypography(
  record: OverrideTypography,
  beneath: Readonly<{ text: TextNodeV8; style: string | null }>,
): OverrideTypography | undefined {
  const changing = changingKeys(record, beneath.text);
  const none = Object.keys(changing).length === 0;
  if (record.style !== undefined) {
    return none && record.style === beneath.style ? undefined : record;
  }
  return none ? undefined : changing;
}

/** The IDs of the text styles that the records of `node` name (V172-K4). */
export function recordStyles(node: Pick<InstanceNodeV8, 'overrides'>): string[] {
  return Object.values(node.overrides ?? {}).flatMap(({ typography }) =>
    typography?.style === undefined ? [] : [typography.style],
  );
}

/** V172-K4: `node` with the text style of each record renamed. */
export function withRecordStyles(node: NodeV8, nameOf: (style: string) => string): NodeV8 {
  if (node.type !== 'instance') return node;
  return mapBound(node, (record, of) => {
    const style = nameOf(of);
    return style === of ? record : { ...record, style };
  });
}

/**
 * `instance` with each record that names a text style given by `change`, which answers the same
 * object for no change; `instance` itself when none changes.
 */
function mapBound(
  instance: InstanceNodeV8,
  change: (record: OverrideTypography, style: string) => OverrideTypography,
): InstanceNodeV8 {
  let changed = false;
  // Entries, so that the key `__proto__` stays an own property.
  const overrides = Object.entries(instance.overrides ?? {}).map(([key, override]) => {
    const { typography } = override;
    if (typography?.style === undefined) return [key, override] as const;
    const next = change(typography, typography.style);
    if (next === typography) return [key, override] as const;
    changed = true;
    return [key, { ...override, typography: next }] as const;
  });
  return changed ? { ...instance, overrides: Object.fromEntries(overrides) } : instance;
}

/** `record` without its text style, with the values it holds. */
export const freed = ({ style: _style, ...values }: OverrideTypography): OverrideTypography => {
  void _style;
  return values;
};

/**
 * V172-K2: `node` after text style `id` became `style`: each record bound to it has its values,
 * or keeps its own without the reference when `style` is undefined.
 */
export function followStyle(node: NodeV8, id: string, style: NamedTextStyle | undefined): NodeV8 {
  if (node.type !== 'instance') return node;
  return mapBound(node, (record, of) => {
    if (of !== id) return record;
    if (style === undefined) return freed(record);
    return followsTextStyle(record, style) ? record : boundTypography(style);
  });
}

/** V172-K5: `node` with each record freed that names no style of `styles` or differs from it. */
export function withoutStaleStyles(
  node: NodeV8,
  styles: readonly NamedTextStyle[] | undefined,
): NodeV8 {
  if (node.type !== 'instance') return node;
  return mapBound(node, (record, of) => {
    const style = styles?.find(({ id }) => id === of);
    return style !== undefined && followsTextStyle(record, style) ? record : freed(record);
  });
}
