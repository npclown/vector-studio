import type { Color, Paint } from './types.js';

// The kind and the equality of a paint, shared by the runs of a text (V85-S3) and the bindings.

/** Whether `paint` is a solid colour. */
export function isColor(paint: Paint): paint is Color {
  return !('stops' in paint);
}

/** Deep equality of two paints (V39-S5): per channel, gradients by kind, transform, stops, spread. */
export function samePaint(a: Paint, b: Paint): boolean {
  if (isColor(a) || isColor(b)) {
    return isColor(a) && isColor(b) && a.r === b.r && a.g === b.g && a.b === b.b && a.a === b.a;
  }
  return (
    a.kind === b.kind &&
    a.spread === b.spread &&
    a.transform.every((value, index) => value === b.transform[index]) &&
    a.stops.length === b.stops.length &&
    a.stops.every(
      (stop, index) =>
        stop.offset === b.stops[index]!.offset && samePaint(stop.color, b.stops[index]!.color),
    )
  );
}
