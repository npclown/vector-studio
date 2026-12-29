import { KO_WORDS } from './messages-ko.js';
import { EN_WORDS } from './messages-en.js';

// V-162 contract (docs/plans/viz-v162-korean-ui-dark-theme-contract.md), section 2: the words of the
// package. The components read them through `UiLocaleProvider` (locale.tsx); a function that answers
// words takes a `Messages` as its last argument, English by default (V162-L4).

/** The key of one message of the package, such as `tool.select` (V162-L1). */
export type MessageKey = keyof typeof EN_WORDS;

/**
 * A word or sentence for every message of the package. One may hold places such as `{name}`, which
 * `formatMessage` fills. Of a pair of keys ending `.one` and `.other`, the first is for exactly 1.
 */
export type Messages = Readonly<Record<MessageKey, string>>;

/** The English words of the package, which every component shows without a `UiLocaleProvider`. */
export const EN_MESSAGES: Messages = Object.freeze({ ...EN_WORDS });

/** The Korean words of the package. */
export const KO_MESSAGES: Messages = Object.freeze({ ...KO_WORDS });

/** The values for the places of a message. */
type Values = Readonly<Record<string, string | number>>;

/** Gives the words of a message in use, its places filled with `values`. */
export type Translate = (
  key: MessageKey,
  values?: Readonly<Record<string, string | number>>,
) => string;

/** Fills the places `{name}` of `template`; one without a value in `values` stays as written. */
export function formatMessage(
  template: string,
  values: Readonly<Record<string, string | number>> = {},
): string {
  return template.replace(/\{(\w+)\}/gu, (place, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : place,
  );
}

/** `Translate` over a table of messages; a key it has not, from a host without types, is its text. */
export const translateWith =
  (messages: Messages): Translate =>
  (key: MessageKey, values?: Values) =>
    formatMessage(Object.hasOwn(messages, key) ? messages[key] : key, values);

/** The name of a tool or action: the message `<group>.<id>`, or `id` when there is none. */
export function nameOf(
  messages: Messages,
  group: 'tool' | 'action' | 'row.tool',
  id: string,
): string {
  const key = `${group}.${id}`;
  return Object.hasOwn(messages, key) ? messages[key as MessageKey] : id;
}

/** The messages `<group>.<id>` of `ids`, as the names of a menu's options. */
export const optionNames = <G extends string, I extends string>(
  messages: NoInfer<Readonly<Record<`${G}.${I}`, string>>>,
  group: G,
  ids: readonly I[],
): Readonly<Record<I, string>> =>
  Object.fromEntries(ids.map((id) => [id, messages[`${group}.${id}` as const]])) as Record<
    I,
    string
  >;
