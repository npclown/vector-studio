import { readFileSync } from 'node:fs';
import path from 'node:path';
import { serializeDocument, type DocumentV8 } from '@vector-studio/model';
import { symbol } from './v122-nested.js';
import { loaded } from './v124-layout.js';
import { numberOf, variables } from './v147-numbers.js';
import { four } from './v167-band.js';
import {
  auto,
  BASELINE,
  box,
  FIRST,
  HUG,
  laidOut,
  ROOM,
  row,
  shape,
  sizing,
  stroke,
  words,
  type Specs,
} from './v169-layout.js';

// V-169 contract (docs/plans/viz-v169-layout-baseline-strokes-stacking-contract.md), section 7: the
// components of `tests/fixtures/v169/sources.json`. `V169_FIXTURES=1` on v169-instances.test.ts
// writes the file again from `sources`; Prettier then formats it.

const inside = (width: number, more: object = {}) => stroke(width, { align: 'inside', ...more });

/** A button whose dot stands on its bottom edge, where a baseline row has a flipped instance of it. */
const button = (size: number, x: number) =>
  symbol(
    { [`dot${size}`]: shape(6, 6), [`label${size}`]: words('Go', size) },
    {
      frame: box(x, 300, 60, 30),
      autoLayout: auto({ gap: 4, padding: [5, 8, 0, 8], counterAlign: 'end' }),
      stroke: inside(1),
      ...HUG,
    },
  );

const card = (): Specs => ({
  // A baseline row of two texts and a button.
  line: row(
    { ...BASELINE, ...FIRST, gap: 6, padding: [2, 3, 4, 5] },
    {
      title: words('Title', 24),
      note: words('note', 10),
      go: {
        type: 'instance',
        symbol: 'small',
        // As large as `small` hugs.
        frame: box(0, 0, 38, 17),
        textOverrides: {},
        ...HUG,
      },
    },
    HUG,
  ),
  // A holder whose stroke takes room, as wide as the card.
  pane: row(
    { ...ROOM, gap: 3, padding: [1, 2, 3, 4] },
    { left: shape(20, 10), rest: shape(20, 10, sizing('fill', 'fixed')) },
    { ...sizing('fill', 'hug'), stroke: inside(2) },
  ),
});

export const sources = (): DocumentV8 =>
  loaded({
    ...laidOut({
      small: button(12, 0),
      large: button(20, 200),
      card: symbol(card(), {
        frame: box(0, 0, 300, 200),
        autoLayout: auto({
          ...ROOM,
          ...FIRST,
          direction: 'vertical',
          gap: 5,
          padding: [4, 4, 4, 4],
        }),
        stroke: inside(3),
        ...HUG,
      }),
      // Its stroke is wide on the left.
      tab: symbol(
        { mark: shape(10, 10), body: shape(30, 20) },
        {
          frame: box(400, 0, 100, 40),
          autoLayout: auto({ ...ROOM, gap: 2 }),
          stroke: inside(8, { sides: four(0, 0, 0, 8) }),
        },
      ),
      // Its stroke, and that of the holder in it, follow a variable.
      token: symbol(
        {
          inner: row(
            { ...ROOM, ...BASELINE },
            { big: words('Aa', 30), tiny: words('b', 10) },
            { ...HUG, stroke: inside(2), bindings: { strokeWidth: { variable: 'edge' } } },
          ),
        },
        {
          frame: box(600, 0, 100, 40),
          autoLayout: auto({ ...ROOM, direction: 'vertical' }),
          stroke: inside(2),
          bindings: { strokeWidth: { variable: 'edge' } },
          ...HUG,
        },
      ),
    }),
    variables: variables([numberOf('edge', 2, 9)]),
  });

const file = path.resolve(import.meta.dirname, '../fixtures/v169/sources.json');
export const sourcesFile = file;
export const SOURCES = (): DocumentV8 => loaded(JSON.parse(readFileSync(file, 'utf8')));
export const sourcesText = () =>
  `${JSON.stringify(JSON.parse(serializeDocument(sources())), null, 2)}\n`;
