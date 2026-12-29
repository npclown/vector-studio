import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { open, rest, settled, SURFACES, type Hook } from './surfaces.js';

// V-162 contract (docs/plans/viz-v162-korean-ui-dark-theme-contract.md), V162-A05: the light studio's
// computed colours are those that main had before the theme units (light-colours.json, recorded with
// V162_RECORD=1), except for the changes of V162-T3. An element that is not in the list is left
// out; one of the list that is gone fails. Runs in playwright.v162-theme.config.ts.

type Colours = Readonly<Record<string, string>>;
/** `styles` are the texts that `surfaces` name by index, since most elements share a few. */
type Recorded = Readonly<{
  styles: readonly string[];
  surfaces: Readonly<Record<string, Readonly<Record<string, number>>>>;
}>;

const LIST = path.resolve(import.meta.dirname, 'light-colours.json');
const RECORD = process.env.V162_RECORD === '1';

/** V162-T3's changes: the test IDs whose colours change, with the old and the new colour. */
const CHANGES: readonly Readonly<{ at: RegExp; from: string; to: string }>[] = [
  {
    // T1: `--vs-danger`, which the studio sets, in place of `ui`'s `#b00`.
    at: /^(?:align-refusal|appearance-error|property-refusal|shape-refusal|styles-error)(?:>|$)/u,
    from: 'rgb(187, 0, 0)',
    to: 'rgb(196, 48, 43)',
  },
  // T2: the studio sets `--vs-edge` and `--vs-shadow`. The edge of a colour well, then the border of
  // a list that pops up, then the shadows of the dialogs and of the find box.
  {
    at: /(?:-picker|^style-\d+-colour)>span1$/u,
    from: 'rgb(118, 118, 118)',
    to: 'rgba(128, 128, 128, 0.6)',
  },
  {
    at: /^(?:font-list|fill-menu)$/u,
    from: 'rgba(128, 128, 128, 0.5)',
    to: 'rgba(128, 128, 128, 0.6)',
  },
  { at: /-dialog$/u, from: 'rgba(0, 0, 0, 0.24)', to: 'rgba(0, 0, 0, 0.2)' },
  { at: /^studio>div1$/u, from: 'rgba(0, 0, 0, 0.16)', to: 'rgba(0, 0, 0, 0.2)' },
];

/** The recorded colours of `key` after V162-T3. */
const expected = (key: string, colours: string) =>
  CHANGES.reduce(
    (text, change) => (change.at.test(key) ? text.replaceAll(change.from, change.to) : text),
    colours,
  );

/**
 * The computed colours of the elements in `scope`, by the nearest test ID and the path below it.
 * A path counts only siblings of the same tag that have no test ID. IDs of the document, which
 * differ in each run, are numbered in the document's order.
 */
const coloursIn = (page: Page, scope: string): Promise<Colours> =>
  page.locator(scope).evaluateAll((roots) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const text = JSON.stringify(editor.getSnapshot().document);
    const ids = new Map<string, string>();
    for (const [, id] of text.matchAll(
      /"([0-9a-f]{8}-[0-9a-f-]{27}|[a-z]+[-_][\w-]*\d[\w-]*)"/gu,
    )) {
      if (!ids.has(id!)) ids.set(id!, `id${ids.size + 1}`);
    }
    const nameOf = (element: Element): string | null => {
      const id = element.getAttribute('data-testid');
      if (id === null) return null;
      let name = id;
      for (const [from, to] of ids) name = name.replaceAll(from, to);
      const same = [...document.querySelectorAll(`[data-testid="${CSS.escape(id)}"]`)];
      return same.length === 1 ? name : `${name}#${same.indexOf(element) + 1}`;
    };
    const keyOf = (element: Element): string => {
      const own = nameOf(element);
      if (own !== null) return own;
      const parent = element.parentElement;
      if (parent === null) return element.localName;
      const alike = [...parent.children].filter(
        (child) => child.localName === element.localName && !child.hasAttribute('data-testid'),
      );
      return `${keyOf(parent)}>${element.localName}${alike.indexOf(element) + 1}`;
    };
    const colours: Record<string, string> = {};
    for (const root of roots) {
      for (const element of [root, ...root.querySelectorAll('*')]) {
        if (element.localName === 'style') continue;
        // The rows of the font list are the machine's.
        if (element.parentElement?.closest('[data-testid="font-list"]') != null) continue;
        const style = getComputedStyle(element);
        const read = [
          style.color,
          style.backgroundColor,
          style.borderColor,
          style.outlineColor,
          style.boxShadow,
          ...(element instanceof SVGElement ? [style.fill, style.stroke] : []),
        ];
        colours[keyOf(element)] = read.join(' | ');
      }
    }
    return colours;
  }, undefined);

const recorded = (): Recorded =>
  existsSync(LIST)
    ? (JSON.parse(readFileSync(LIST, 'utf8')) as Recorded)
    : { styles: [], surfaces: {} };

/** Puts the colours of one surface into the list. */
function record(name: string, colours: Colours) {
  const { styles, surfaces } = recorded();
  const known = [...styles];
  const entry: Record<string, number> = {};
  for (const [key, text] of Object.entries(colours)) {
    if (!known.includes(text)) known.push(text);
    entry[key] = known.indexOf(text);
  }
  const next: Recorded = { styles: known, surfaces: { ...surfaces, [name]: entry } };
  writeFileSync(LIST, `${JSON.stringify(next, null, 2)}\n`);
}

async function check(page: Page, name: string, scope: string) {
  await settled(page);
  const colours = await coloursIn(page, scope);
  expect(Object.keys(colours).length, 'elements read').toBeGreaterThan(0);
  if (RECORD) {
    record(name, colours);
    return;
  }
  const { styles, surfaces } = recorded();
  const wanted: Record<string, string> = {};
  const found: Record<string, string> = {};
  for (const [key, index] of Object.entries(surfaces[name] ?? {})) {
    wanted[key] = expected(key, styles[index]!);
    found[key] = colours[key] ?? 'not on the page';
  }
  expect(Object.keys(wanted).length, 'elements in the list').toBeGreaterThan(0);
  expect(found).toEqual(wanted);
}

for (const [name, prepare] of Object.entries(SURFACES)) {
  test(`V162-A05 the light colours of ${name}`, async ({ page }) => {
    await open(page);
    await rest(page);
    await check(page, name, await prepare(page, ''));
  });
}
