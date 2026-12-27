import { validateDocument } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type DocumentCommand,
} from '../../packages/editor-core/src/index.js';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import { autoLayout, box, documentOf, frame, rect } from '../support/v78-layout-documents.js';

// V-142: a resize in a gesture puts the content of a container back to the gesture's beginning
// only when the same layers are still in the same places. A layer moved to the end of the container
// before it keeps the paint order of the subtree but not its structure.

describe('V-142 a resize after a move in one gesture', () => {
  const scene = (inner: Record<string, unknown>) => [
    frame('a', 'p1', box(0, 0, 200, 100), ['v', 'fl'], inner),
    frame('v', 'a', box(100, 0, 60, 60), ['z']),
    rect('z', 'v', box(0, 0, 20, 20)),
    rect('fl', 'a', box(0, 0, 20, 20)),
  ];
  const wider = (width: number): DocumentCommand => ({
    type: 'setFrames',
    frames: [{ id: 'a', frame: box(0, 0, width, 100) }],
  });

  it.each([
    ['a plain frame', {}],
    ['an auto-layout frame', { autoLayout: autoLayout() }],
  ])('keeps the moved layer where it went, in %s', (_name, inner) => {
    const target = createEditor({
      document: documentOf(scene(inner)),
      ids: createCounterIdSource('n'),
    });
    const { gesture } = internalsOf(target);
    const document = () => target.getSnapshot().document;
    const first = document();
    gesture.begin();
    for (const command of [
      { type: 'moveNodes', ids: ['fl'], parent: 'v', index: 1 } as const,
      wider(216),
      wider(230),
    ]) {
      expect(gesture.update(command).ok).toBe(true);
      const result = validateDocument(document());
      expect(result.ok ? null : [result.code, result.path], command.type).toBeNull();
      expect(document().nodes.fl!.parent).toBe('v');
      expect(document().nodes.v).toMatchObject({ children: ['z', 'fl'] });
    }
    gesture.commit();
    expect(document().nodes.a!.frame.width).toBe(230);
    expect(target.execute({ type: 'undo' }).ok).toBe(true);
    expect(document()).toEqual(first);
  });
});
