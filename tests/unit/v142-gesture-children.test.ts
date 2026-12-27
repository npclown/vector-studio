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
// before it keeps the paint order of the subtree but not its structure; a layer of another type or
// component would bring back a reference to what the gesture deleted.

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

  const component = (id: string, x: number, children: string[] = []) => ({
    ...frame(id, 'p1', box(x, 300, 50, 50), children),
    type: 'symbol',
  });
  const instance = (id: string, symbol: string) => {
    const { fill, stroke, children, ...node } = frame(id, 'a', box(0, 0, 50, 50), []);
    void [fill, stroke, children];
    return { ...node, type: 'instance', symbol, textOverrides: {} };
  };

  it.each<[string, DocumentCommand[]]>([
    ['a layer moved out to the parent', [{ type: 'moveNodes', ids: ['z'], parent: 'a', index: 1 }]],
    [
      'an instance swapped, its first component deleted',
      [
        { type: 'swapInstance', id: 'i', symbol: 'T' },
        { type: 'deleteNodes', ids: ['S'] },
      ],
    ],
    [
      'an instance detached, its component deleted',
      [
        { type: 'detachInstances', ids: ['e'] },
        { type: 'deleteNodes', ids: ['E'] },
      ],
    ],
    [
      'a frame made a component with an instance',
      [
        { type: 'createSymbol', ids: ['v'] },
        { type: 'createInstance', symbol: 'v', frame: box(400, 0, 60, 60) },
      ],
    ],
  ])('commits a valid document after %s', (_name, before) => {
    const editor = () =>
      createEditor({
        document: documentOf([
          frame('a', 'p1', box(0, 0, 200, 100), ['v', 'i', 'e']),
          frame('v', 'a', box(100, 0, 60, 60), ['z']),
          rect('z', 'v', box(0, 0, 20, 20)),
          instance('i', 'S'),
          instance('e', 'E'),
          component('S', 0),
          component('T', 100),
          component('E', 200),
        ]),
        ids: createCounterIdSource('n'),
      });
    const problem = (target: ReturnType<typeof editor>) => {
      const result = validateDocument(target.getSnapshot().document);
      return result.ok ? null : [result.code, result.path];
    };
    const stepped = editor();
    const steps = internalsOf(stepped).gesture;
    steps.begin();
    for (const command of [...before, wider(216)]) {
      const result = steps.update(command);
      expect(result.ok ? null : result, command.type).toBeNull();
    }
    steps.commit();
    expect(problem(stepped)).toBeNull();

    const replaced = editor();
    const once = internalsOf(replaced).gesture;
    once.begin();
    expect(once.replace([...before, wider(216)]).ok).toBe(true);
    once.commit();
    expect(problem(replaced)).toBeNull();
  });
});
