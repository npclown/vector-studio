import { createContext, useContext, useMemo, type ReactNode } from 'react';
import {
  EN_MESSAGES,
  KO_MESSAGES,
  translateWith,
  type MessageKey,
  type Messages,
  type Translate,
} from './messages.js';

// V-162 contract, V162-L2: the words the components below a provider show.

/** The languages the package has words for (V162-L2). */
export const LOCALES = Object.freeze(['en', 'ko'] as const);

/** A language of the package: `en` or `ko`. */
export type Locale = (typeof LOCALES)[number];

/** Props of `UiLocaleProvider` (V162-L2). */
export type UiLocaleProviderProps = Readonly<{
  /** The language of the words; English by default. */
  locale?: Locale;
  /**
   * The host's own words, laid over those of `locale`. A key that is not a `MessageKey` is ignored.
   * An object made in the host's render is fine: only a change of its content counts.
   */
  messages?: Partial<Messages>;
  children?: ReactNode;
}>;

type Words = Readonly<{ messages: Messages; translate: Translate }>;

const wordsOf = (messages: Messages): Words =>
  Object.freeze({ messages, translate: translateWith(messages) });

const CATALOGUES: Readonly<Record<Locale, Words>> = {
  en: wordsOf(EN_MESSAGES),
  ko: wordsOf(KO_MESSAGES),
};

const WordsContext = createContext<Words>(CATALOGUES.en);

/**
 * Sets the language of the package's components below it (V162-L2): the words of `locale` with
 * `messages` over them. It renders no element. Without one the words are English; of two, the inner
 * one alone counts. Names stored in the document, refusal codes without a sentence, key names, units
 * and formats, exports and the words a host gives are the same in every language.
 */
export function UiLocaleProvider({ locale = 'en', messages, children }: UiLocaleProviderProps) {
  const own = JSON.stringify(
    Object.entries(messages ?? {})
      .filter(([key, text]) => Object.hasOwn(EN_MESSAGES, key) && typeof text === 'string')
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );
  const words = useMemo(() => {
    // A host without types can pass another language.
    const catalogue = Object.hasOwn(CATALOGUES, locale) ? CATALOGUES[locale] : CATALOGUES.en;
    const entries = JSON.parse(own) as [MessageKey, string][];
    return entries.length === 0
      ? catalogue
      : wordsOf(Object.freeze({ ...catalogue.messages, ...Object.fromEntries(entries) }));
  }, [locale, own]);
  return <WordsContext value={words}>{children}</WordsContext>;
}

/** The package's words in use, for a host's own panel: `t('action.undo')` (V162-L2). */
export function useMessages(): Translate {
  return useContext(WordsContext).translate;
}

/** The table of the words in use, for the functions that take one (V162-L4). */
export function useMessageTable(): Messages {
  return useContext(WordsContext).messages;
}
