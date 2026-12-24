import {
  meshJointCoverReference,
  meshJointCoverStencilState,
  meshJointSteps,
  meshStencilPassReference,
  meshStencilPassState,
  type MeshCoverRule,
  type MeshStrokeAlign,
} from '../../packages/renderer-webgpu/src/mesh-pipeline.js';

// A per-sample model of the WebGPU stencil test and write, for the simulations of E39-R6's joint
// steps (e39-u3-joint-stencil.test.ts) and of V-71's trim (v71-stroke-trim.test.ts).

function compares(compare: GPUCompareFunction, reference: number, value: number): boolean {
  switch (compare) {
    case 'never':
      return false;
    case 'less':
      return reference < value;
    case 'equal':
      return reference === value;
    case 'less-equal':
      return reference <= value;
    case 'greater':
      return reference > value;
    case 'not-equal':
      return reference !== value;
    case 'greater-equal':
      return reference >= value;
    case 'always':
      return true;
  }
}

function operate(op: GPUStencilOperation, value: number, reference: number): number {
  switch (op) {
    case 'keep':
      return value;
    case 'zero':
      return 0;
    case 'replace':
      return reference;
    case 'invert':
      return ~value & 0xff;
    case 'increment-clamp':
      return Math.min(value + 1, 0xff);
    case 'decrement-clamp':
      return Math.max(value - 1, 0);
    case 'increment-wrap':
      return (value + 1) & 0xff;
    case 'decrement-wrap':
      return (value - 1) & 0xff;
  }
}

/** One sample's stencil test and write; returns whether the fragment passes. */
function stencilStep(
  state: GPUDepthStencilState,
  reference: number,
  value: number,
  backFace: boolean,
): { pass: boolean; value: number } {
  const face = (backFace ? state.stencilBack : state.stencilFront)!;
  const readMask = state.stencilReadMask ?? 0xff;
  const writeMask = state.stencilWriteMask ?? 0xff;
  const pass = compares(face.compare ?? 'always', reference & readMask, value & readMask);
  const op = pass ? (face.passOp ?? 'keep') : (face.failOp ?? 'keep');
  const written = operate(op, value, reference);
  return { pass, value: (value & ~writeMask & 0xff) | (written & writeMask) };
}

export type Rgba = readonly [number, number, number, number];

export function over(source: Rgba, destination: Rgba): Rgba {
  const k = 1 - source[3];
  return [
    source[0] + destination[0] * k,
    source[1] + destination[1] * k,
    source[2] + destination[2] * k,
    source[3] + destination[3] * k,
  ];
}

export const premultiplied = (rgb: readonly [number, number, number], a: number): Rgba => [
  rgb[0] * a,
  rgb[1] * a,
  rgb[2] * a,
  a,
];

/**
 * One sample under a joint path's steps: the fill's fan crosses it `fill` times (signed: front
 * faces up, back faces down), the stroke's union mesh `stroke` times (front faces). Each cover
 * quad contains the sample unless `fillQuad` or `strokeQuad` is false, which a sample outside the
 * mesh's box allows. Returns the colour over `background` and the stencil after the steps.
 */
export function simulateJoint({
  rule,
  fill,
  stroke,
  opacity,
  f,
  s,
  background,
  align = {},
  fillQuad = true,
  strokeQuad = true,
}: Readonly<{
  rule: MeshCoverRule;
  fill: number;
  stroke: number;
  opacity: number;
  f: Rgba;
  s: Rgba;
  background: Rgba;
  align?: MeshStrokeAlign;
  fillQuad?: boolean;
  strokeQuad?: boolean;
}>): { colour: Rgba; stencil: number } {
  let stencil = 0;
  let colour = background;
  for (const step of meshJointSteps(rule, align)) {
    if (step.stage === 'stencil') {
      const state = meshStencilPassState(step.kind);
      const reference = meshStencilPassReference(step.kind);
      const crossings = step.draw === 'fill' ? fill : stroke;
      for (let i = 0; i < Math.abs(crossings); i += 1) {
        stencil = stencilStep(state, reference, stencil, crossings < 0).value;
      }
      continue;
    }
    if (!(step.draw === 'fill' ? fillQuad : strokeQuad)) continue;
    if (step.stage === 'trim') {
      const state = meshStencilPassState(step.kind);
      stencil = stencilStep(state, meshStencilPassReference(step.kind), stencil, false).value;
      continue;
    }
    const state = meshJointCoverStencilState(step.cover);
    const result = stencilStep(state, meshJointCoverReference(step.cover), stencil, false);
    stencil = result.value;
    if (!result.pass) continue;
    // The covers' colours: joint-both the ST-U7 joint fill colour at c_F = c_S = 1, the others
    // the plain opacity-scaled paint (meshFragmentMain over a NO_DISCARD triangle).
    const paint: Rgba =
      step.cover === 'joint-stroke'
        ? [s[0] * opacity, s[1] * opacity, s[2] * opacity, s[3] * opacity]
        : step.cover.startsWith('joint-both')
          ? ((): Rgba => {
              const factor = (opacity * (1 - s[3])) / (1 - opacity * s[3]);
              return [f[0] * factor, f[1] * factor, f[2] * factor, f[3] * factor];
            })()
          : [f[0] * opacity, f[1] * opacity, f[2] * opacity, f[3] * opacity];
    colour = over(paint, colour);
  }
  return { colour, stencil };
}

/** ST-U7's composite: the group of stroke over fill, at opacity o, over the background. */
export function composite(
  inFill: boolean,
  inStroke: boolean,
  opacity: number,
  f: Rgba,
  s: Rgba,
  background: Rgba,
): Rgba {
  const transparent: Rgba = [0, 0, 0, 0];
  const group = over(inStroke ? s : transparent, inFill ? f : transparent);
  return over(
    [group[0] * opacity, group[1] * opacity, group[2] * opacity, group[3] * opacity],
    background,
  );
}
