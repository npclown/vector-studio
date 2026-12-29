import { EditorProvider } from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { ZoomMenu } from '../../packages/ui/src/editor-toolbar.js';
import { outlineEditor } from '../support/v155-random-documents.js';
import { documentWith, rect } from '../support/v153-colours.js';

// V-155 contract (docs/plans/viz-v155-outline-view-pixel-grid-contract.md), V155-A06: the zoom
// menu of a host that does not pass `view` stays as it was. The markup of the open menu needs its
// one `useState(false)` to start as true.
vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>();
  const useState = (initial: unknown) => react.useState(initial === false ? true : initial);
  return { ...react, useState };
});

const markup = (props: object) =>
  renderToString(
    createElement(
      EditorProvider,
      { editor: outlineEditor(documentWith({ r: rect() }, {})) },
      createElement(ZoomMenu, props),
    ),
  );

it('has the five zoom items alone without `view`', () => {
  const html = markup({});
  expect(html).toContain('role="menu"');
  expect(html.match(/role="menuitem"/gu)).toHaveLength(5);
  expect(html).not.toMatch(/menuitemcheckbox|view-|separator/u);
});

it('has the two view items with it', () => {
  expect(markup({ view: true }).match(/role="menuitemcheckbox"/gu)).toHaveLength(2);
});
