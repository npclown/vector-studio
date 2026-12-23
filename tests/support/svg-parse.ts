import { expect } from 'vitest';

/**
 * A minimal well-formedness check (no XML parser in the workspace): balanced tags, quoted
 * attributes, and text and attribute values without a raw `<` or a bare `&`. Returns the
 * elements in document order with their attributes and direct text.
 */
export type Element = { name: string; attributes: Record<string, string>; text: string };
export function parseSvg(text: string): Element[] {
  const elements: Element[] = [];
  const stack: Element[] = [];
  const entity = /&(amp|lt|gt|quot|apos);/g;
  const token = /<(\/?)([A-Za-z][\w:-]*)((?:\s+[\w:-]+="[^"<]*")*)\s*(\/?)>|([^<]+)/gy;
  let match: RegExpExecArray | null;
  let at = 0;
  while ((match = token.exec(text)) !== null) {
    at = token.lastIndex;
    const [, closing, name, attrs, selfClosing, chars] = match;
    if (chars !== undefined) {
      expect(chars.replace(entity, '')).not.toMatch(/[<&]/);
      if (stack.length > 0) stack[stack.length - 1]!.text += chars;
      else expect(chars.trim()).toBe('');
      continue;
    }
    if (closing === '/') {
      expect(stack.pop()?.name).toBe(name);
      continue;
    }
    const attributes: Record<string, string> = {};
    for (const [, key, value] of attrs!.matchAll(/([\w:-]+)="([^"]*)"/g)) {
      expect(value!.replace(entity, '')).not.toMatch(/&/);
      expect(attributes[key!]).toBeUndefined();
      attributes[key!] = value!
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&amp;/g, '&');
    }
    const element = { name: name!, attributes, text: '' };
    elements.push(element);
    if (selfClosing !== '/') stack.push(element);
  }
  expect(at).toBe(text.length);
  expect(stack).toEqual([]);
  expect(elements[0]?.name).toBe('svg');
  return elements;
}
