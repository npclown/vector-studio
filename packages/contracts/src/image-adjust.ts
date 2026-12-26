import type { SceneImageAdjust } from './scene.js';

// V-134 contract (docs/plans/viz-v134-image-adjustments-contract.md), section 4: the colour rule R
// of an adjusted image, shared by the renderer, the exporters and the tests. Each step is one
// standard SVG filter primitive on the image's encoded sRGB numbers.

/**
 * The coefficients of R for the values of an image paint's `adjust` (V-134 contract, section 4):
 * step 1 is `clamp(c · slope + intercept)` for each channel, step 2 mixes the colour with its
 * luminance by `saturation`, and step 3 is the piecewise linear curve through (0, 0),
 * (0.25, `low`), (0.5, 0.5), (0.75, `high`) and (1, 1). An absent value counts as 0.
 */
export function imageAdjustCoefficients({
  exposure = 0,
  contrast = 0,
  saturation = 0,
  temperature = 0,
  tint = 0,
  highlights = 0,
  shadows = 0,
}: SceneImageAdjust): Readonly<{
  slopes: readonly [red: number, green: number, blue: number];
  intercept: number;
  saturation: number;
  low: number;
  high: number;
}> {
  const gain = 2 ** exposure;
  const slope = 1 + contrast;
  return {
    slopes: [
      gain * (1 + 0.25 * temperature) * slope,
      gain * (1 - 0.25 * tint) * slope,
      gain * (1 - 0.25 * temperature) * slope,
    ],
    // + 0: no contrast gives 0, not -0.
    intercept: -0.5 * contrast + 0,
    saturation: 1 + saturation,
    low: 0.25 + 0.125 * shadows,
    high: 0.75 + 0.125 * highlights,
  };
}

const clamp = (value: number): number => Math.min(1, Math.max(0, value));

/**
 * R on a straight (not premultiplied) colour of encoded sRGB numbers in [0, 1], in binary64; the
 * alpha is not part of it. The shader (`adjustImage` of the paint block) does the same.
 */
export function adjustColor(
  [red, green, blue]: readonly [red: number, green: number, blue: number],
  { slopes, intercept, saturation, low, high }: ReturnType<typeof imageAdjustCoefficients>,
): [red: number, green: number, blue: number] {
  const r = clamp(red * slopes[0] + intercept);
  const g = clamp(green * slopes[1] + intercept);
  const b = clamp(blue * slopes[2] + intercept);
  const luminance = 0.213 * r + 0.715 * g + 0.072 * b;
  const finish = (value: number): number => {
    // With `saturation` 1 the colour as it is: the sum would round.
    const c = saturation === 1 ? value : clamp(luminance + (value - luminance) * saturation);
    if (c <= 0.25) return (c / 0.25) * low;
    if (c <= 0.5) return low + ((c - 0.25) / 0.25) * (0.5 - low);
    if (c <= 0.75) return 0.5 + ((c - 0.5) / 0.25) * (high - 0.5);
    return high + ((c - 0.75) / 0.25) * (1 - high);
  };
  return [finish(r), finish(g), finish(b)];
}
