import { LOCALES, type Locale, type ThemeName } from '@vector-studio/ui';
import { useSyncExternalStore } from 'react';

// V-162 contract (docs/plans/viz-v162-korean-ui-dark-theme-contract.md), V162-S1 and S2: the language
// and the theme a person chose for the studio, and what the page shows. The choice is kept per
// browser, never in a document.

/** What a person chose; a field that is not there means "as the browser" or "as the system". */
export type Preferences = Readonly<{ locale?: Locale; theme?: ThemeName }>;

export type Shown = Readonly<{
  locale: Locale;
  theme: ThemeName;
  /** What the address or a test run decides, so that a choice is stored only (V162-S4). */
  fixed: Readonly<{ locale: boolean; theme: boolean }>;
  /** What is chosen, whatever is shown. */
  chosen: Preferences;
}>;

export const PREFERENCES_KEY = 'vector-studio-next-host:preferences';

/**
 * Whether a person's choice and the browser's language decide the language. Off until unit L7, when
 * every part is translated (V162-S2, Q8); `?lang=ko` shows the parts done so far.
 */
const LANGUAGE_READY = false;

const localeOf = (value: unknown) => LOCALES.find((locale) => locale === value);
const themeOf = (value: unknown) =>
  (['light', 'dark'] as const satisfies readonly ThemeName[]).find((theme) => theme === value);

/** The known words of two values; an unknown one voids its own field only. */
function preferencesOf(locale: unknown, theme: unknown): Preferences {
  const known = { locale: localeOf(locale), theme: themeOf(theme) };
  return {
    ...(known.locale === undefined ? {} : { locale: known.locale }),
    ...(known.theme === undefined ? {} : { theme: known.theme }),
  };
}

/** The preferences a stored text holds; none for text that is not theirs (V162-S1). */
export function readPreferences(text: string | null): Preferences {
  try {
    const value = JSON.parse(text ?? 'null') as Readonly<Record<string, unknown>> | null;
    return value?.version === 1 ? preferencesOf(value.locale, value.theme) : {};
  } catch {
    return {};
  }
}

/** What V162-S2 decides from. */
export type ShownInput = Readonly<{
  /** The address's `?…` part. */
  search: string;
  /** `navigator.webdriver`: the browser is driven by automation. */
  automated: boolean;
  chosen: Preferences;
  /** The browser's first language. */
  language: string;
  /** Whether the system prefers a dark look. */
  dark: boolean;
}>;

/** What the page shows: the first of V162-S2's steps that applies. */
export function shownPreferences(
  { search, automated, chosen, language, dark }: ShownInput,
  languageReady = LANGUAGE_READY,
): Shown {
  const query = new URLSearchParams(search);
  const address = preferencesOf(query.get('lang'), query.get('theme'));
  const test = query.get('test') === '1' || query.get('bench') === '1' || automated;
  const spoken = chosen.locale ?? (/^ko\b/iu.test(language) ? 'ko' : 'en');
  return {
    locale: address.locale ?? (test || !languageReady ? 'en' : spoken),
    theme: address.theme ?? (test ? 'light' : (chosen.theme ?? (dark ? 'dark' : 'light'))),
    fixed: {
      locale: test || address.locale !== undefined,
      theme: test || address.theme !== undefined,
    },
    chosen,
  };
}

/** The part of a window the preferences read. */
export type PreferenceWindow = Pick<
  Window,
  'localStorage' | 'matchMedia' | 'addEventListener' | 'removeEventListener'
> &
  Readonly<{
    location: Pick<Location, 'search'>;
    navigator: Pick<Navigator, 'language' | 'webdriver'>;
  }>;

export type PreferenceStore = Readonly<{
  /** The same object until something changes. */
  get(): Shown;
  subscribe(listener: () => void): () => void;
  /** Stores a choice, undefined for "as the browser" or "as the system"; the other field stays. */
  choose<Field extends keyof Preferences>(field: Field, value: Preferences[Field]): void;
}>;

export function createPreferenceStore(view: PreferenceWindow): PreferenceStore {
  const system = view.matchMedia('(prefers-color-scheme: dark)');
  const listeners = new Set<() => void>();
  /** The stored preferences, or null where the storage cannot be read. */
  const stored = (): Preferences | null => {
    try {
      return readPreferences(view.localStorage.getItem(PREFERENCES_KEY));
    } catch {
      return null;
    }
  };
  let chosen = stored() ?? {};
  /** The last choice could not be stored, so it stands for this page alone. */
  let unsaved = false;
  const now = () =>
    shownPreferences({
      search: view.location.search,
      automated: view.navigator.webdriver,
      chosen,
      language: view.navigator.language,
      dark: system.matches,
    });
  let shown = now();
  const update = () => {
    shown = now();
    for (const listener of [...listeners]) listener();
  };
  /** Another tab chose, or the storage was emptied (a null key). */
  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== PREFERENCES_KEY) return;
    unsaved = false;
    chosen = stored() ?? chosen;
    update();
  };
  return {
    get: () => shown,
    subscribe: (listener) => {
      if (listeners.size === 0) {
        view.addEventListener('storage', onStorage);
        system.addEventListener('change', update);
      }
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size > 0) return;
        view.removeEventListener('storage', onStorage);
        system.removeEventListener('change', update);
      };
    },
    choose: (field, value) => {
      const { [field]: _old, ...others } = (unsaved ? null : stored()) ?? chosen;
      void _old;
      chosen = value === undefined ? others : { ...others, [field]: value };
      try {
        view.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ version: 1, ...chosen }));
        unsaved = false;
      } catch {
        unsaved = true;
      }
      update();
    },
  };
}

let page: PreferenceStore | undefined;

/** The preferences of this page; in the browser only. */
export const pagePreferences = (): PreferenceStore => (page ??= createPreferenceStore(window));

const SERVER: Shown = {
  locale: 'en',
  theme: 'light',
  fixed: { locale: false, theme: false },
  chosen: {},
};

/** What the page shows, followed while it is open. */
export const useShownPreferences = (): Shown =>
  useSyncExternalStore(
    (listener) => pagePreferences().subscribe(listener),
    () => pagePreferences().get(),
    () => SERVER,
  );
