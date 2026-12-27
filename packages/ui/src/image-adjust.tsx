import { imageAdjustCoefficients, type ImageAdjust } from '@vector-studio/react';

// V-134 contract (docs/plans/viz-v134-image-adjustments-contract.md), section 4: the colour rule of
// an adjusted image as an SVG filter, for the pictures the interface shows beside the canvas.

/** The share of each channel in the luminance of the rule's second step. */
const LUMINANCE = [0.213, 0.715, 0.072] as const;
const CHANNELS = [0, 1, 2] as const;

/** A coefficient as the SVG export writes it (V134-X2). */
const digits = (value: number): string => String(Number(value.toPrecision(6)));

/**
 * One SVG `<filter>` named `id` that draws an image with the values of `adjust`, as the canvas and
 * the exports do. Put it in an `<svg>` of your own and name it in the image's `filter`.
 */
export function ImageAdjustFilter({ id, adjust }: { id: string; adjust: ImageAdjust }) {
  const { slopes, intercept, saturation, low, high } = imageAdjustCoefficients(adjust);
  const matrix = CHANNELS.map((row) => {
    const lanes = LUMINANCE.map(
      (weight, column) => weight * (1 - saturation) + (row === column ? saturation : 0),
    );
    return `${lanes.map(digits).join(' ')} 0 0`;
  });
  const [red, green, blue] = CHANNELS.map((channel) => ({
    type: 'linear',
    slope: digits(slopes[channel]),
    intercept: digits(intercept),
  }));
  const table = { type: 'table', tableValues: [0, low, 0.5, high, 1].map(digits).join(' ') };
  return (
    <filter id={id} x={0} y={0} width={1} height={1} colorInterpolationFilters="sRGB">
      <feComponentTransfer>
        <feFuncR {...red} />
        <feFuncG {...green} />
        <feFuncB {...blue} />
      </feComponentTransfer>
      <feColorMatrix type="matrix" values={`${matrix.join(' ')} 0 0 0 1 0`} />
      <feComponentTransfer>
        <feFuncR {...table} />
        <feFuncG {...table} />
        <feFuncB {...table} />
      </feComponentTransfer>
    </filter>
  );
}
