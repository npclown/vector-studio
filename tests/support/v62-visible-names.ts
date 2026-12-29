import { expect } from 'vitest';

// V-62 contract (docs/plans/viz-v62-panel-names-contract.md), V62-A1: the text fields and menus of a
// rendered panel, and the rule for their names.

export type Control = {
  tag: string;
  label: string;
  visible: string | null;
  options: [string, string][];
};

const unescape = (text: string) => text.replaceAll('&amp;', '&').replaceAll('<!-- -->', '');

/** The text fields and menus of `html`, each with the text of the `<label>` around it. */
export function controls(html: string): Control[] {
  const found: Control[] = [];
  let label: { text: string; from: number } | null = null;
  let option: { value: string; text: string } | null = null;
  for (const [token] of html.replaceAll('<!-- -->', '').matchAll(/<[^>]+>|[^<]+/gu)) {
    const attribute = (name: string) => new RegExp(` ${name}="([^"]*)"`, 'u').exec(token)?.[1];
    if (token.startsWith('<label')) label = { text: '', from: found.length };
    else if (token === '</label>') {
      for (const control of found.slice(label!.from)) control.visible = label!.text.trim();
      label = null;
    } else if (token.startsWith('<select') || /^<input type="text"/u.test(token)) {
      const tag = token.startsWith('<select') ? 'select' : 'input';
      found.push({ tag, label: attribute('aria-label') ?? '', visible: null, options: [] });
    } else if (token.startsWith('<option')) option = { value: attribute('value') ?? '', text: '' };
    else if (token === '</option>') {
      found.at(-1)!.options.push([option!.value, unescape(option!.text)]);
      option = null;
    } else if (!token.startsWith('<')) {
      if (option !== null) option.text += token;
      else if (label !== null) label.text += token;
    }
  }
  return found;
}

/** V62-A1: every control has a visible name that its accessible name contains. */
export function expectVisibleNames(found: readonly Control[]): void {
  for (const { label, visible } of found) {
    expect(label).not.toBe('');
    // V146-R2: a corner mark stands for the name.
    if (label.startsWith('Corner radius ')) {
      expect(visible).toBe('');
      continue;
    }
    expect(visible, `${label} has no visible name`).toBeTruthy();
    if (visible === '°') continue;
    // A unit after the field is not part of its name.
    const text = visible!.replace(/%$/u, '').toLowerCase();
    expect(label.toLowerCase(), `${visible} names ${label}`).toContain(text);
  }
}
