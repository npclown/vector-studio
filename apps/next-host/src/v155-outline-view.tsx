import type { Editor, OutlineScene, RenderCamera, SceneTextRun } from '@vector-studio/editor-core';
import type { Color } from '@vector-studio/model';
import { useEditor, useEditorSelector } from '@vector-studio/react';
import { useLayoutEffect, useRef } from 'react';
import { outlineColour, pageBackground, tracePath } from './v155-outline-model';

// V-155 contract (docs/plans/viz-v155-outline-view-pixel-grid-contract.md), section 4: the studio's
// outline view, every layer of the page as a line of one CSS pixel on a 2D canvas over the WebGPU
// canvas, which keeps drawing beneath.

/** What a drawing shows; one that shows the same is left out. */
type Drawn = Readonly<{
  scene: OutlineScene;
  camera: RenderCamera;
  background: Color;
  width: number;
  height: number;
  ratio: number;
}>;

/** V155-H1: the outline canvas while the outline view is on; without it nothing reads the scene. */
export function OutlineView({ width, height }: Readonly<{ width: number; height: number }>) {
  const shown = useEditorSelector((snapshot) => snapshot.outlineView);
  return shown ? <OutlineCanvas width={width} height={height} /> : null;
}

function OutlineCanvas({ width, height }: Readonly<{ width: number; height: number }>) {
  const editor = useEditor();
  const element = useRef<HTMLCanvasElement>(null);
  const last = useRef<Drawn | null>(null);
  // V155-H3: one drawing in the frame after a change, however many changes come before it. The
  // editor's events are followed and not the snapshot, which a font answer leaves as it is.
  useLayoutEffect(() => {
    let frame: number | null = null;
    const draw = () => {
      frame = null;
      const canvas = element.current;
      if (canvas === null) return;
      const next = stateOf(editor, width, height);
      if (same(last.current, next) || !drawOutlines(canvas, next)) return;
      last.current = next;
    };
    const schedule = () => {
      frame ??= requestAnimationFrame(draw);
    };
    schedule();
    const unsubscribe = editor.subscribe(schedule);
    return () => {
      unsubscribe();
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [editor, width, height]);
  return (
    <canvas
      ref={element}
      aria-hidden
      data-testid="outline-view"
      style={{ position: 'absolute', left: 0, top: 0, width, height, pointerEvents: 'none' }}
    />
  );
}

function stateOf(editor: Editor, width: number, height: number): Drawn {
  const { document, activePage, viewport } = editor.getSnapshot();
  return {
    scene: editor.query({ type: 'outlineScene' }),
    camera: viewport,
    background: pageBackground(document, activePage),
    width,
    height,
    ratio: window.devicePixelRatio,
  };
}

function same(last: Drawn | null, next: Drawn): boolean {
  return (
    last !== null &&
    last.scene === next.scene &&
    last.camera.zoom === next.camera.zoom &&
    last.camera.position.x === next.camera.position.x &&
    last.camera.position.y === next.camera.position.y &&
    last.background.r === next.background.r &&
    last.background.g === next.background.g &&
    last.background.b === next.background.b &&
    last.width === next.width &&
    last.height === next.height &&
    last.ratio === next.ratio
  );
}

/** V155-H2: draws `drawn` on the whole canvas; false without a 2D context. */
function drawOutlines(canvas: HTMLCanvasElement, drawn: Drawn): boolean {
  const { scene, camera, background, ratio } = drawn;
  const context = canvas.getContext('2d');
  if (context === null) return false;
  const width = Math.round(drawn.width * ratio);
  const height = Math.round(drawn.height * ratio);
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const colour = outlineColour(background);
  const byte = (value: number) => Math.round(value * 255);
  context.fillStyle = `rgb(${byte(background.r)}, ${byte(background.g)}, ${byte(background.b)})`;
  context.fillRect(0, 0, width, height);
  context.fillStyle = colour;
  context.strokeStyle = colour;
  context.lineWidth = ratio;
  // Right angles stay sharp; a tip narrower than 60 degrees gets no spike.
  context.miterLimit = 2;
  const scale = camera.zoom * ratio;
  const { x, y } = camera.position;
  for (const item of scene.items) {
    const [a, b, c, d, e, f] = item.transform;
    const placed = [
      a * scale,
      b * scale,
      c * scale,
      d * scale,
      (e - x) * scale,
      (f - y) * scale,
    ] as const;
    if (item.kind === 'path') {
      context.beginPath();
      if (tracePath(context, item.geometry, placed, width, height, 2 * ratio)) {
        context.stroke();
      }
    } else {
      context.save();
      context.setTransform(...placed);
      // As the canvas chooses its glyphs, where the browser has the property.
      if ('lang' in context) (context as { lang: string }).lang = item.lang;
      for (const run of item.runs) fillRun(context, run);
      context.restore();
    }
  }
  canvas.dataset.items = String(scene.items.length);
  canvas.dataset.colour = colour;
  canvas.dataset.draws = String(Number(canvas.dataset.draws ?? 0) + 1);
  return true;
}

/** The glyphs of a run, as `textRun` of the export painter draws them, without its bars. */
function fillRun(context: CanvasRenderingContext2D, run: SceneTextRun): void {
  context.textBaseline = 'alphabetic';
  context.textAlign = 'left';
  context.direction = 'ltr';
  const face = `${run.italic === true ? 'italic ' : ''}${run.weight === undefined ? '' : `${run.weight} `}`;
  context.font = `${face}${run.size}px ${run.fontList}`;
  for (const cluster of run.clusters) context.fillText(cluster.text, cluster.x, cluster.y);
}
