import { serializeDocument, type DocumentV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import {
  createEditor,
  type Command,
  type CommandResult,
  type DocumentCommand,
  type Editor,
  type ToolGesture,
} from '../../packages/editor-core/src/index.js';
import { mulberry32 } from '../support/boolean-oracle.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { build, instance, symbol } from '../support/v122-nested.js';
import { pathSpec } from '../support/v129-documents.js';
import { entry, makeAsset } from '../support/v32-images.js';
import { blue, box, fills, red, words } from '../support/v138-instances.js';

// V-143 (docs/plans/viz-v143-active-page-in-gestures-contract.md): the active page while a gesture
// of a host's extension tool adds, removes or moves pages.

const gradient = {
  kind: 'linear',
  transform: [1, 0, 0, 1, 0, 0],
  stops: [
    { offset: 0, color: red },
    { offset: 1, color: blue },
  ],
  spread: 'pad',
};
const asset = makeAsset(1, 4, 4);
const image = { kind: 'image', image: asset.key, scaleMode: 'fill', scale: 1 };
const layers = {
  r: {},
  s: symbol({ inner: {} }),
  p: pathSpec(),
  t: words('Words', { bindings: undefined }),
  g: { fills: fills(gradient) },
  m: { fills: fills(image) },
};

function fixture(): DocumentV8 {
  const document = build(layers, { q: {}, i: instance('s') }, { z: {} });
  const images = { [asset.key]: entry(asset) };
  return JSON.parse(JSON.stringify({ ...document, images })) as DocumentV8;
}

type Host = Readonly<{
  editor: Editor;
  /** Runs `job` as the extension tool, with the gesture API that a host's tool receives. */
  drive(job: (gesture: ToolGesture) => void): void;
}>;

function counter(): () => string {
  let count = 0;
  return () => `n${++count}`;
}

function host(ids: () => string = counter(), document: DocumentV8 = fixture()): Host {
  let job: ((gesture: ToolGesture) => void) | null = null;
  const editor = createEditor({
    document,
    ids,
    textLayout: createFakeTextLayout(),
    extensions: [
      {
        id: 'ext.pages',
        tools: [
          {
            id: 'ext.pages',
            input(_event, api) {
              job?.(api.gesture);
              return true;
            },
            reset() {},
          },
        ],
      },
    ],
  });
  const drive = (next: (gesture: ToolGesture) => void) => {
    if (editor.query({ type: 'tool' }) !== 'ext.pages') {
      ok(editor.execute({ type: 'setTool', tool: 'ext.pages' }));
    }
    job = next;
    ok(
      editor.execute({
        type: 'input',
        event: {
          kind: 'pointermove',
          point: { x: 0, y: 0 },
          modifiers: { shift: false, alt: false, ctrl: false, meta: false },
        },
      }),
    );
    job = null;
  };
  return { editor, drive };
}

function ok(result: CommandResult): readonly string[] {
  if (!result.ok) throw new Error(`${result.code} ${result.path ?? ''}`);
  return result.ids;
}
const activePage = (editor: Editor) => editor.query({ type: 'activePage' });
const pages = (editor: Editor) => editor.query({ type: 'document' }).pages.map((page) => page.id);
const modes = (editor: Editor) => {
  const { textEdit, pathEdit, imageCrop, gradientEdit } = editor.getSnapshot();
  return [textEdit, pathEdit, imageCrop, gradientEdit].map((mode) => mode?.id ?? null);
};
const state = (editor: Editor) => ({
  document: serializeDocument(editor.query({ type: 'document' })),
  page: activePage(editor),
  history: editor.query({ type: 'history' }),
  modes: modes(editor),
});

/** The gesture of the fault: the active page gives way to its copy, which becomes active. */
const swapPage = (id: string): DocumentCommand[] => [
  { type: 'duplicatePage', id },
  { type: 'removePage', id },
];

describe('V143-A01 a command during the gesture acts as after its cancel', () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="4" height="4"/></svg>';
  const commands: readonly (readonly [string, Command])[] = [
    ['paste of a fragment', { type: 'paste' }],
    ['paste of SVG', { type: 'paste', text: svg, at: { x: 5, y: 5 } }],
    ['paste of plain text', { type: 'paste', text: 'plain', at: { x: 5, y: 5 } }],
    ['createRectangle', { type: 'createRectangle', frame: box(0, 0, 5, 5) }],
    ['duplicateNodes', { type: 'duplicateNodes', ids: ['r'] }],
    ['cut', { type: 'cut', ids: ['r'] }],
    ['enterTextEdit', { type: 'enterTextEdit', id: 't' }],
    ['enterPathEdit', { type: 'enterPathEdit', id: 'p' }],
    ['enterImageCrop', { type: 'enterImageCrop', id: 'm' }],
    [
      'enterGradientEdit',
      { type: 'enterGradientEdit', id: 'g', paint: { kind: 'fill', index: 0 } },
    ],
  ];

  /** The outcome of `command` in the gesture, and in a second editor after a cancel. */
  function both(command: Command, page: string, before: readonly DocumentCommand[] = []) {
    return [false, true].map((cancel) => {
      const { editor, drive } = host();
      ok(editor.execute({ type: 'copy', ids: ['r'] }));
      ok(editor.execute({ type: 'setActivePage', id: page }));
      drive((gesture) => {
        expect(gesture.begin()).toBe(true);
        before.forEach((step) => ok(gesture.update(step)));
        swapPage(page).forEach((step) => ok(gesture.update(step)));
      });
      expect(['page-1', 'page-2', 'page-3']).not.toContain(activePage(editor));
      if (cancel) drive((gesture) => gesture.cancel());
      const result = editor.execute(command);
      expect(result.ok).toBe(true);
      return { result, ...state(editor) };
    });
  }

  it.each(commands)('%s', (_name, command) => {
    const [during, after] = both(command, 'page-1');
    expect(during).toEqual(after);
    expect(during!.page).toBe('page-1');
    const entered = command.type.startsWith('enter') ? 1 : 0;
    expect(during!.modes.filter((id) => id !== null)).toHaveLength(entered);
  });

  it('paste with the last page active, and with an index beyond the pages before', () => {
    const [during, after] = both({ type: 'paste' }, 'page-3');
    expect(during).toEqual(after);
    expect(during!.page).toBe('page-3');
    const front: DocumentCommand[] = [
      { type: 'addPage', index: 0 },
      { type: 'addPage', index: 0 },
    ];
    const [inside, cancelled] = both({ type: 'paste' }, 'page-2', front);
    expect(inside).toEqual(cancelled);
    expect(inside!.page).toBe('page-3');
  });
});

describe('V143-A02 replace', () => {
  const create: DocumentCommand = { type: 'createRectangle', frame: box(0, 0, 5, 5) };

  it.each<[string, DocumentCommand]>([
    ['createRectangle', create],
    ['paste', { type: 'paste' }],
  ])('%s after the page was swapped, twice in one gesture', (_name, last) => {
    const { editor, drive } = host();
    ok(editor.execute({ type: 'copy', ids: ['r'] }));
    drive((gesture) => gesture.begin());
    for (let round = 0; round < 2; round += 1) {
      let ids: readonly string[] = [];
      drive((gesture) => {
        ids = ok(gesture.replace([...swapPage('page-1'), last]));
      });
      const page = activePage(editor);
      expect(pages(editor)).toEqual([page, 'page-2', 'page-3']);
      expect(page).not.toBe('page-1');
      expect(editor.query({ type: 'node', id: ids.at(-1)! })!.parent).toBe(page);
    }
    drive((gesture) => gesture.commit());
    ok(editor.execute({ type: 'undo' }));
    expect(activePage(editor)).toBe('page-1');
    expect(state(editor).document).toBe(serializeDocument(fixture()));
  });

  it('ends on the page of the new layer when the ID source repeats an ID', () => {
    // The empty page of the second `replace` gets the ID of the first one's copy.
    let next = counter();
    const small = build({ a: {} }, { b: {} });
    const { editor, drive } = host(() => next(), small);
    drive((gesture) => {
      gesture.begin();
      ok(gesture.replace(swapPage('page-1')));
    });
    const first = activePage(editor);
    const queue = [first, 'x1', 'x2', 'x3'];
    next = () => queue.shift()!;
    let ids: readonly string[] = [];
    drive((gesture) => {
      ids = ok(gesture.replace([{ type: 'addPage' }, ...swapPage('page-1'), create]));
    });
    const copy = pages(editor)[0]!;
    expect(pages(editor)).toEqual([copy, 'page-2', first]);
    expect(editor.query({ type: 'node', id: ids.at(-1)! })!.parent).toBe(copy);
    expect(activePage(editor)).toBe(copy);
  });

  it('follows the page command by command', () => {
    const four = build({ a: {} }, { b: {} }, { c: {} }, { d: {} });
    const cases: [string, DocumentCommand[], string][] = [
      [
        'page-1',
        [
          { type: 'removePage', id: 'page-1' },
          { type: 'movePage', id: 'page-2', index: 1 },
        ],
        'page-2',
      ],
      [
        'page-1',
        [
          { type: 'removePage', id: 'page-1' },
          { type: 'addPage', index: 0 },
        ],
        'page-2',
      ],
      [
        'page-2',
        [
          { type: 'removePage', id: 'page-2' },
          { type: 'removePage', id: 'page-1' },
        ],
        'page-3',
      ],
    ];
    for (const [active, commands, expected] of cases) {
      const { editor, drive } = host(counter(), four);
      ok(editor.execute({ type: 'setActivePage', id: active }));
      drive((gesture) => {
        gesture.begin();
        ok(gesture.replace(commands));
      });
      expect(activePage(editor)).toBe(expected);
    }
  });
});

describe('V143-A03 setActivePage during a gesture', () => {
  it.each([
    ['active', swapPage('page-1')],
    ['not active', swapPage('page-1').slice(0, 1)],
  ] as const)(
    'refuses a page only the gesture holds, %s, and keeps the gesture',
    (_name, steps) => {
      const { editor, drive } = host();
      drive((gesture) => {
        gesture.begin();
        steps.forEach((step) => ok(gesture.update(step)));
      });
      const added = pages(editor).find((id) => !id.startsWith('page-'))!;
      const before = state(editor);
      expect(editor.execute({ type: 'setActivePage', id: added })).toEqual({
        ok: false,
        code: 'editor.unknown-page',
      });
      expect(state(editor)).toEqual(before);
      drive((gesture) => {
        expect(gesture.active).toBe(true);
        gesture.commit();
      });
      expect(pages(editor)).toContain(added);
      ok(editor.execute({ type: 'setActivePage', id: added }));
      expect(activePage(editor)).toBe(added);
    },
  );

  it('cancels the gesture and switches to a page of both documents', () => {
    const { editor, drive } = host();
    drive((gesture) => {
      gesture.begin();
      swapPage('page-1').forEach((step) => ok(gesture.update(step)));
    });
    ok(editor.execute({ type: 'setActivePage', id: 'page-2' }));
    expect(activePage(editor)).toBe('page-2');
    expect(state(editor).document).toBe(serializeDocument(fixture()));
  });
});

describe('V143-A04 random sequences', () => {
  const small = build(
    { r: {}, f: { type: 'frame', children: { a: {} } }, s: symbol({ b: {} }) },
    { q: {} },
  );
  /** Calls made while the base lacks the live active page, over every seed. */
  const seen = { outside: 0, replaced: 0 };

  function sequence(seed: number): void {
    const random = mulberry32(seed);
    const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
    const { editor, drive } = host(counter(), small);
    const document = () => editor.query({ type: 'document' });
    const lost = () => {
      const base = editor.query({ type: 'committedDocument' });
      return !base.pages.some((page) => page.id === activePage(editor));
    };
    const layer = () => pick(Object.keys(document().nodes).concat('r'));
    const page = () => pick([activePage(editor), ...pages(editor)]);
    const index = () => Math.floor(random() * 3);
    const edits: (() => DocumentCommand)[] = [
      () => ({ type: 'duplicatePage', id: page() }),
      () => ({ type: 'removePage', id: page() }),
      () => ({ type: 'addPage', index: index() }),
      () => ({ type: 'movePage', id: page(), index: index() }),
      () => ({ type: 'paste' }),
      () => ({ type: 'createRectangle', frame: box(0, 0, 5, 5) }),
      () => ({ type: 'deleteNodes', ids: [layer()] }),
      () => ({ type: 'moveNodes', ids: [layer()], parent: page(), index: 0 }),
    ];
    const others: (() => Command)[] = [
      () => ({ type: 'undo' }),
      () => ({ type: 'redo' }),
      () => ({ type: 'copy', ids: [layer()] }),
      () => ({ type: 'cut', ids: [layer()] }),
      () => ({ type: 'duplicateNodes', ids: [layer()] }),
      () => ({ type: 'setActivePage', id: page() }),
      () => ({ type: 'setSelection', ids: [layer()] }),
      () => ({ type: 'setScope', id: pick([layer(), layer(), null]) }),
      () => ({ type: 'loadDocument', document: small }),
    ];
    const swap = () => {
      const base = editor.query({ type: 'committedDocument' });
      return swapPage(pick(base.pages).id);
    };
    ok(editor.execute({ type: 'copy', ids: ['r'] }));
    for (let at = 0; at < 40; at += 1) {
      const kind = random();
      const away = lost();
      if (kind < 0.5) {
        drive((gesture) => {
          if (!gesture.active) gesture.begin();
          const choice = random();
          if (choice < 0.3) gesture.update(pick(edits)());
          else if (choice < 0.75) {
            if (gesture.replace([...swap(), pick(edits)()]).ok && away) seen.replaced += 1;
          } else if (choice < 0.85) gesture.replace([pick(edits)(), pick(edits)()]);
          else if (choice < 0.95) gesture.commit();
          else gesture.cancel();
        });
      } else {
        editor.execute((kind < 0.75 ? pick(edits) : pick(others))());
        if (away) seen.outside += 1;
      }
      const now = document();
      const active = activePage(editor);
      const held = (id: string): boolean => {
        const parent = now.nodes[id]?.parent;
        return parent === active || (parent !== undefined && held(parent));
      };
      const where = `seed ${seed}, call ${at}`;
      expect(pages(editor), where).toContain(active);
      expect(editor.query({ type: 'selection' }).every(held), where).toBe(true);
      const scope = editor.query({ type: 'scope' });
      expect(scope === null || held(scope), where).toBe(true);
    }
  }

  it('never throws and never leaves the pages of the document', () => {
    for (let seed = 1; seed <= 300; seed += 1) sequence(seed);
    expect(seen.outside).toBeGreaterThanOrEqual(500);
    expect(seen.replaced).toBeGreaterThanOrEqual(100);
  }, 30_000);
});
