import type { DocumentV8 } from '@vector-studio/model';
import { EN_MESSAGES, type MessageKey, type Messages } from '../../packages/ui/src/index.js';

// V-162 contract, V162-A02: what counts as a word that has to come from the catalogue.

/**
 * The Latin words that are the same in every language (V162-L3): keys, units, formats and the product
 * name. A unit that needs another one adds it here only when L3 names its kind.
 */
const SAME_EVERYWHERE = new Set([
  ...['Ctrl', 'Shift', 'Alt', 'Enter', 'Esc', 'Del', 'Backspace', 'Tab', 'Space'],
  ...['px', 'PNG', 'JPEG', 'SVG', 'PDF', 'CSS', 'ZIP', 'Hex', 'RGB', 'HSL', 'HSB'],
  ...['Vector', 'Studio'],
]);

/** The runs of two or more Latin letters in `text` that are not the same in every language. */
export const latinWords = (text: string): string[] =>
  [...text.matchAll(/[A-Za-z]{2,}/gu)]
    .map(([word]) => word)
    .filter((word) => !SAME_EVERYWHERE.has(word));

/** The places of a message, sorted. */
export const placesOf = (text: string): string[] =>
  [...text.matchAll(/\{\w+\}/gu)].map(([place]) => place).sort();

export const MARK = '◇';

/** A catalogue whose every value is one mark and the message's own places. */
export const MARKED = Object.fromEntries(
  Object.entries(EN_MESSAGES).map(([key, text]) => [key, MARK + placesOf(text).join('')]),
) as Record<MessageKey, string> satisfies Messages;

/** `document` with every name and text a person gave made of digits. */
export function withDigits(document: DocumentV8): DocumentV8 {
  const digits = new Map<string, string>();
  const digit = (word: string) => {
    if (!digits.has(word)) digits.set(word, String(1000 + digits.size));
    return digits.get(word)!;
  };
  const visit = (value: unknown, key: string): unknown => {
    if (typeof value === 'string') return key === 'name' || key === 'text' ? digit(value) : value;
    if (Array.isArray(value)) return value.map((entry) => visit(entry, key));
    if (value === null || typeof value !== 'object') return value;
    const entries = Object.entries(value);
    return key === 'variant'
      ? Object.fromEntries(entries.map(([name, choice]) => [digit(name), digit(String(choice))]))
      : Object.fromEntries(entries.map(([name, entry]) => [name, visit(entry, name)]));
  };
  // A reference to a text property is an ID under the key `text`, as are the values of instances.
  const kept = JSON.stringify(document, (key, value: unknown) =>
    key === 'propertyRefs' ? Object.entries(value as object) : value,
  );
  return JSON.parse(JSON.stringify(visit(JSON.parse(kept), '')), (key, value: unknown) =>
    key === 'propertyRefs' ? Object.fromEntries(value as [string, unknown][]) : value,
  ) as DocumentV8;
}

/** What a person reads or hears in `html`: the text and the attributes of V162-L3. */
export function heard(html: string): string[] {
  const spoken = html.matchAll(
    / (?:aria-label|aria-description|aria-valuetext|title|placeholder|alt|label)="([^"]*)"/gu,
  );
  const text = html.replace(/<style[^>]*>.*?<\/style>/gsu, '').split(/<[^>]*>/u);
  return [...text, ...[...spoken].map((match) => match[1]!)].filter((part) => part.trim() !== '');
}

/** A place, quotes or brackets that close after it, then a Korean particle (V162-L7). */
export const PARTICLE =
  /\}["'”’」』)\]]*(?:은|는|이|가|을|를|과|와|로|으로|의|에|에서|에게|에는|에서는|도|만|까지|부터|보다|처럼|이나|나|이라|라|이라는|라는|으로는|로는|와의|과의|까지는|에도)(?![가-힣(])/u;
