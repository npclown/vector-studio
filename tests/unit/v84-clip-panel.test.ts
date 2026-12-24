import { EditorProvider, PropertyPanel } from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Editor } from '../../packages/editor-core/src/index.js';
import { clipCommand, clipSection } from '../../packages/ui/src/property-model.js';
import {
  box,
  editorOf,
  frame,
  nodeIn,
  ok,
  rect,
  type Loose,
} from '../support/v78-layout-documents.js';

// V-84 contract (docs/plans/viz-v84-clip-content-contract.md), V84-A07 (C2): the "Clip content"
// checkbox. V-62's name rule is checked here for it, as v62-panel-names covers fields and menus.

const OPEN = { clipContent: false };

/** Clipping frame c, open frame o, rectangle r, component s, its instance i and set t of variant v. */
function scene(): Editor {
  const instance = {
    ...frame('i', 'p1', box(300, 0, 50, 50), []),
    type: 'instance',
    symbol: 's',
    textOverrides: {},
  } as Record<string, unknown>;
  for (const key of ['children', 'fill', 'stroke']) delete instance[key];
  return editorOf([
    frame('c', 'p1', box(0, 0, 50, 50), []),
    frame('o', 'p1', box(100, 0, 50, 50), [], OPEN),
    rect('r', 'p1', box(0, 100, 50, 50)),
    { ...frame('s', 'p1', box(200, 0, 50, 50), []), type: 'symbol' },
    instance as Loose,
    { ...frame('t', 'p1', box(400, 0, 90, 90), ['v']), type: 'symbolSet' },
    { ...frame('v', 't', box(10, 10, 20, 20), []), type: 'symbol', variant: { Kind: 'One' } },
  ]);
}

const sectionOf = (target: Editor, ids: string[]) =>
  clipSection(ids.map((id) => nodeIn(target, id)));

/** The checkbox's `<label>` in the panel's markup for `ids` selected, or null. */
function checkbox(target: Editor, ids: string[]): string | null {
  ok(target, { type: 'setSelection', ids });
  const html = renderToString(
    createElement(EditorProvider, { editor: target }, createElement(PropertyPanel)),
  ).replaceAll('<!-- -->', '');
  return (
    /<label[^>]*>(?:(?!<\/label>).)*data-testid="clip-content".*?<\/label>/u.exec(html)?.[0] ?? null
  );
}

describe('V84-A07 the Clip content checkbox', () => {
  it('shows for frames and components, not for sets, instances and shapes alone', () => {
    const target = scene();
    for (const ids of [['c'], ['s'], ['v'], ['c', 'r'], ['s', 'i']]) {
      expect(checkbox(target, ids), ids.join()).not.toBeNull();
    }
    for (const ids of [['r'], ['i'], ['t'], []]) {
      expect(checkbox(target, ids), ids.join()).toBeNull();
    }
  });

  it('is checked for a clipping frame, unchecked for an open one, mixed for both', () => {
    const target = scene();
    expect(checkbox(target, ['c'])).toContain('checked=""');
    expect(checkbox(target, ['o'])).not.toContain('checked=""');
    const both = checkbox(target, ['c', 'o'])!;
    expect(both).toContain('data-mixed="true"');
    expect(both).not.toContain('checked=""');
  });

  it('has a visible name that is its accessible name', () => {
    const label = checkbox(scene(), ['c'])!;
    expect(label).toContain('aria-label="Clip content"');
    expect(label.replaceAll(/<[^>]+>/gu, '').trim()).toBe('Clip content');
  });

  it('a click is one command for all frames, and from mixed turns clipping on', () => {
    const target = scene();
    const clips = () =>
      ['c', 'o'].map((id) => (nodeIn(target, id) as { clipContent?: false }).clipContent);
    const click = () => ok(target, clipCommand(sectionOf(target, ['c', 'o', 'r'])!));
    const start = target.getSnapshot().history.undoDepth;
    click();
    expect(clips()).toEqual([undefined, undefined]);
    click();
    expect(clips()).toEqual([false, false]);
    expect(target.getSnapshot().history.undoDepth).toBe(start + 2);
  });
});
