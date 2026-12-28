import { AppearancePanel, EditorProvider } from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Editor } from '../../packages/editor-core/src/index.js';
import { radiiFor } from '../../packages/ui/src/appearance-model.js';
import {
  box,
  editorOf,
  frame,
  nodeIn,
  ok,
  rect,
  type Loose,
} from '../support/v78-layout-documents.js';

// V-87 contract (docs/plans/viz-v87-frame-corners-contract.md), V87-A09 (C2): the corner radius
// fields for frames and components. The typed edit itself is A11's, in the browser.

const CORNERS = ['top left', 'top right', 'bottom right', 'bottom left'];

/** Square frame q, rounded frame c, rectangle r, component s, its instance i, set t of variant v. */
function scene(): Editor {
  const instance = {
    ...frame('i', 'p1', box(300, 0, 50, 50), []),
    type: 'instance',
    symbol: 's',
    textOverrides: {},
  } as Record<string, unknown>;
  for (const key of ['children', 'fill', 'stroke']) delete instance[key];
  return editorOf([
    frame('q', 'p1', box(0, 0, 50, 50), []),
    frame('c', 'p1', box(100, 0, 50, 50), [], { cornerRadii: [8, 6, 4, 2] }),
    { ...rect('r', 'p1', box(0, 100, 50, 50)), cornerRadii: [8, 0, 0, 0] },
    { ...frame('s', 'p1', box(200, 0, 50, 50), []), type: 'symbol' },
    instance as Loose,
    { ...frame('t', 'p1', box(400, 0, 90, 90), ['v']), type: 'symbolSet' },
    { ...frame('v', 't', box(10, 10, 20, 20), []), type: 'symbol', variant: { Kind: 'One' } },
  ]);
}

function panel(target: Editor, ids: string[]): string {
  ok(target, { type: 'setSelection', ids });
  return renderToString(
    createElement(
      EditorProvider,
      { editor: target },
      createElement(AppearancePanel, { layout: 'section' }),
    ),
  ).replaceAll('<!-- -->', '');
}

/** The four corner fields' `<input>` tags, or [] when the section is not shown. */
const fields = (html: string) =>
  CORNERS.flatMap(
    (corner) =>
      new RegExp(`<input[^>]*aria-label="Corner radius ${corner}"[^>]*>`, 'u').exec(html)?.[0] ??
      [],
  );
const values = (html: string) =>
  fields(html).map((input) => /\bvalue="([^"]*)"/u.exec(input)?.[1] ?? '');

describe('V87-A09 the corner radius fields', () => {
  it('show for frames, components and rectangles, not for sets and instances', () => {
    const target = scene();
    for (const ids of [['q'], ['c'], ['s'], ['v'], ['r'], ['c', 'i']]) {
      expect(fields(panel(target, ids)), ids.join()).toHaveLength(4);
    }
    for (const ids of [['i'], ['t'], []]) {
      expect(fields(panel(target, ids)), ids.join()).toEqual([]);
    }
  });

  it('hold the radii, zeros for a square frame, and nothing where the values differ', () => {
    const target = scene();
    expect(values(panel(target, ['c']))).toEqual(['8', '6', '4', '2']);
    expect(values(panel(target, ['q']))).toEqual(['0', '0', '0', '0']);
    expect(values(panel(target, ['c', 'r']))).toEqual(['8', '', '', '']);
  });

  it('have a corner mark and a tooltip each, two to a line, and a variable button', () => {
    const html = panel(scene(), ['c']);
    for (const corner of CORNERS) {
      const tooltip = corner[0]!.toUpperCase() + corner.slice(1);
      expect(html).toMatch(
        new RegExp(
          `title="${tooltip}"><span aria-hidden="true"[^>]*><svg[^>]*>.*?</svg></span><input[^>]*aria-label="Corner radius ${corner}"`,
          'u',
        ),
      );
      expect(html).not.toContain(`>${tooltip}<`);
    }
    expect(
      [...html.matchAll(/aria-label="Corner radius ((?:top|bottom)[^"]*)"/gu)].map(
        ([, corner]) => corner,
      ),
    ).toEqual(['top left', 'top right', 'bottom left', 'bottom right']);
    expect(html).toContain('aria-label="Corner radius variable"');
  });

  it('a variable drives a frame and a rectangle together', () => {
    const target = scene();
    const made = target.execute({ type: 'createVariable', name: 'R', kind: 'number', value: 7 });
    if (!made.ok) throw new Error(made.code);
    ok(target, {
      type: 'bindProperty',
      ids: ['q', 'r'],
      key: 'cornerRadius',
      ref: { variable: made.ids[0]! },
    });
    expect(values(panel(target, ['q', 'r']))).toEqual(['7', '7', '7', '7']);
  });

  it('a linked edit sets all four and an unlinked one a corner, for every taker', () => {
    const target = scene();
    const radii = (id: string) => (nodeIn(target, id) as { cornerRadii?: unknown }).cornerRadii;
    const commit = (linked: boolean, radius: number) =>
      ok(target, {
        type: 'setStyle',
        ids: ['c', 'q', 'r', 's'],
        style: { cornerRadii: radiiFor([8, 6, 4, 2], 1, radius, linked) },
      });
    commit(false, 9);
    for (const id of ['c', 'q', 'r', 's']) expect(radii(id), id).toEqual([8, 9, 4, 2]);
    commit(true, 0);
    for (const id of ['c', 'q', 's']) expect(radii(id), id).toBeUndefined();
    expect(radii('r')).toEqual([0, 0, 0, 0]);
  });
});
