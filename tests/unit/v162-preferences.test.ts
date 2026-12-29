import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  PREFERENCES_KEY,
  createPreferenceStore,
  readPreferences,
  shownPreferences,
  type PreferenceWindow,
  type ShownInput,
} from '../../apps/next-host/src/v162-preferences.js';
import { FIRST_PAINT } from '../../apps/next-host/src/v162-first-paint.js';
import { studioLayout } from '../../apps/next-host/src/v25-layout.js';

// V-162 contract, V162-S1, S2 and V162-A04: the studio's language and theme.

describe('V162-S1 what is stored', () => {
  it('reads its own object and nothing else', () => {
    const read = (value: unknown) => readPreferences(JSON.stringify(value));
    expect(read({ version: 1, locale: 'ko', theme: 'dark' })).toEqual({
      locale: 'ko',
      theme: 'dark',
    });
    expect(read({ version: 1 })).toEqual({});
    // An unknown word voids its own field only.
    expect(read({ version: 1, locale: 'fr', theme: 'dark' })).toEqual({ theme: 'dark' });
    expect(read({ version: 1, locale: 'en', theme: 7 })).toEqual({ locale: 'en' });
    for (const other of [{ version: 2, locale: 'ko' }, { locale: 'ko' }, null, 'ko', 3, []]) {
      expect(read(other)).toEqual({});
    }
    expect(readPreferences('{')).toEqual({});
    expect(readPreferences(null)).toEqual({});
  });
});

describe('V162-S2 what is shown', () => {
  const input: ShownInput = {
    ...{ search: '', automated: false, chosen: {}, language: 'en-US', dark: false },
  };
  const shown = (change: Partial<ShownInput>, ready = true) => {
    const { locale, theme, fixed } = shownPreferences({ ...input, ...change }, ready);
    return [locale, theme, fixed.locale, fixed.theme];
  };
  const all = { chosen: { locale: 'ko', theme: 'dark' }, language: 'ko', dark: true } as const;

  it('1: the address first, also in a test run', () => {
    expect(shown({ ...all, search: '?lang=en&theme=light' })).toEqual(['en', 'light', true, true]);
    expect(shown({ search: '?test=1&lang=ko', automated: true })).toEqual([
      ...['ko', 'light', true, true],
    ]);
    expect(shown({ ...all, search: '?theme=light' })).toEqual(['ko', 'light', false, true]);
    expect(shown({ ...all, search: '?lang=fr&theme=blue' })).toEqual(['ko', 'dark', false, false]);
  });

  it('2: English and light in a test run', () => {
    for (const run of [{ search: '?test=1' }, { search: '?bench=1' }, { automated: true }]) {
      expect(shown({ ...all, ...run })).toEqual(['en', 'light', true, true]);
    }
    expect(shown({ ...all, search: '?test=0' })).toEqual(['ko', 'dark', false, false]);
  });

  it('3: the choice, each field by itself', () => {
    expect(shown({ chosen: { locale: 'ko', theme: 'dark' } })).toEqual([
      ...['ko', 'dark', false, false],
    ]);
    expect(shown({ ...all, chosen: { locale: 'en' } })).toEqual(['en', 'dark', false, false]);
    expect(shown({ ...all, chosen: { theme: 'light' } })).toEqual(['ko', 'light', false, false]);
  });

  it('4: the browser and the system', () => {
    for (const language of ['ko', 'ko-KR', 'KO-kr']) expect(shown({ language })[0]).toBe('ko');
    for (const language of ['en', 'kok-IN', 'ja', '']) expect(shown({ language })[0]).toBe('en');
    expect(shown({ dark: true })[1]).toBe('dark');
  });

  it('until unit L7 only the address gives Korean', () => {
    const today = (change: Partial<ShownInput>) => shownPreferences({ ...input, ...change }).locale;
    expect(today(all)).toBe('en');
    expect(today({ search: '?lang=ko' })).toBe('ko');
    expect(shownPreferences({ ...input, ...all }).theme).toBe('dark');
  });
});

/** A window with a storage that can refuse; `emit` calls the listeners of an event. */
function fakeWindow({ search = '', text = null as string | null, blocked = false } = {}) {
  const state = { text, blocked, readable: true, dark: false };
  const heard = new Map<string, Set<(event: never) => void>>();
  const listen = {
    addEventListener: (type: string, run: (event: never) => void) =>
      void heard.set(type, (heard.get(type) ?? new Set()).add(run)),
    removeEventListener: (type: string, run: (event: never) => void) =>
      void heard.get(type)?.delete(run),
  };
  const view = {
    ...listen,
    location: { search },
    navigator: { language: 'en-US', webdriver: false },
    matchMedia: () => ({
      ...listen,
      get matches() {
        return state.dark;
      },
    }),
    get localStorage() {
      if (!state.readable) throw new Error('blocked');
      return {
        getItem: (key: string) => (key === PREFERENCES_KEY ? state.text : null),
        setItem: (key: string, value: string) => {
          if (state.blocked) throw new Error('full');
          expect(key).toBe(PREFERENCES_KEY);
          state.text = value;
        },
      };
    },
  };
  return {
    state,
    view: view as unknown as PreferenceWindow,
    emit: (type: string, event: object) =>
      [...(heard.get(type) ?? [])].forEach((run) => run(event as never)),
    count: () => [...heard.values()].reduce((sum, runs) => sum + runs.size, 0),
  };
}

describe('V162-S1 the store', () => {
  const stored = (locale?: string, theme?: string) => JSON.stringify({ version: 1, locale, theme });

  it('keeps the other field, as another tab last wrote it', () => {
    const page = fakeWindow({ text: stored('ko') });
    const store = createPreferenceStore(page.view);
    let calls = 0;
    store.subscribe(() => (calls += 1));
    store.choose('theme', 'dark');
    expect(JSON.parse(page.state.text!)).toEqual({ version: 1, locale: 'ko', theme: 'dark' });
    expect(store.get()).toMatchObject({ theme: 'dark', chosen: { locale: 'ko', theme: 'dark' } });
    expect(store.get()).toBe(store.get());
    expect(calls).toBe(1);
    page.state.text = stored('en', 'dark');
    store.choose('theme', undefined);
    expect(JSON.parse(page.state.text)).toEqual({ version: 1, locale: 'en' });
  });

  it('writes over what is no preference', () => {
    const page = fakeWindow({ text: '{"version":2,"locale":"ko"}' });
    const store = createPreferenceStore(page.view);
    expect(store.get().chosen).toEqual({});
    store.choose('theme', 'light');
    expect(JSON.parse(page.state.text!)).toEqual({ version: 1, theme: 'light' });
  });

  it('follows another tab and the system while something listens', () => {
    const page = fakeWindow();
    const store = createPreferenceStore(page.view);
    const leave = store.subscribe(() => undefined);
    page.state.text = stored(undefined, 'dark');
    page.emit('storage', { key: 'another' });
    expect(store.get().theme).toBe('light');
    page.emit('storage', { key: PREFERENCES_KEY });
    expect(store.get().theme).toBe('dark');
    page.state.text = null;
    page.emit('storage', { key: null });
    expect(store.get().theme).toBe('light');
    page.state.dark = true;
    page.emit('change', {});
    expect(store.get().theme).toBe('dark');
    leave();
    expect(page.count()).toBe(0);
  });

  it('works for the open page where the storage refuses', () => {
    const page = fakeWindow({ text: stored('ko'), blocked: true });
    const store = createPreferenceStore(page.view);
    store.choose('theme', 'dark');
    store.choose('locale', 'en');
    expect(store.get().chosen).toEqual({ locale: 'en', theme: 'dark' });
    expect(page.state.text).toBe(stored('ko'));
    page.state.readable = false;
    const blind = createPreferenceStore(page.view);
    expect(blind.get().chosen).toEqual({});
    blind.choose('theme', 'dark');
    expect(blind.get().theme).toBe('dark');
  });

  it('stores a choice that the address keeps from showing', () => {
    const page = fakeWindow({ search: '?theme=light' });
    const store = createPreferenceStore(page.view);
    store.choose('theme', 'dark');
    expect(store.get()).toMatchObject({ theme: 'light', fixed: { theme: true, locale: false } });
    expect(page.state.text).toBe(stored(undefined, 'dark'));
  });
});

describe('V162-S3 the first paint', () => {
  /** The scheme the page's head script sets for this address, storage and browser. */
  const painted = (
    search: string,
    read: () => string | null,
    automated: boolean,
    dark: boolean,
  ) => {
    const style: { colorScheme?: string } = {};
    const getItem = (key: string) => (key === PREFERENCES_KEY ? read() : null);
    runInNewContext(FIRST_PAINT, {
      URLSearchParams,
      location: { search },
      localStorage: { getItem },
      navigator: { webdriver: automated },
      matchMedia: () => ({ matches: dark }),
      document: { documentElement: { style } },
    });
    return style.colorScheme;
  };

  it('is dark exactly where the studio will be', () => {
    const seen = new Set<string | undefined>();
    const layouts = ['', '&test=1', '&test=1&layout=studio', '&bench=1', '&layout=legacy'];
    const texts = [
      ...[null, 'no JSON', 'null', '7', '{"version":2,"theme":"dark"}', '{"version":1}'],
      ...['{"version":1,"theme":"dark"}', '{"version":1,"theme":"light"}'],
      ...['{"version":1,"theme":"blue"}', '{"theme":"dark"}'],
    ];
    for (const layout of layouts) {
      for (const theme of ['', '&theme=dark', '&theme=light', '&theme=blue']) {
        for (const text of texts) {
          for (const automated of [false, true]) {
            for (const dark of [false, true]) {
              const search = `?x=1${layout}${theme}`;
              const chosen = readPreferences(text);
              const shown = shownPreferences({ search, automated, chosen, language: 'en', dark });
              const wanted = studioLayout(search) && shown.theme === 'dark' ? 'dark' : undefined;
              const colour = painted(search, () => text, automated, dark);
              expect(colour, `${search} ${text} ${automated} ${dark}`).toBe(wanted);
              seen.add(colour);
            }
          }
        }
      }
    }
    expect(seen.size).toBe(2);
  });

  it('is left to the system where the storage cannot be read', () => {
    const refuse = () => {
      throw new Error('no storage');
    };
    expect(painted('', refuse, false, true)).toBe('dark');
    expect(painted('', refuse, false, false)).toBeUndefined();
  });
});
