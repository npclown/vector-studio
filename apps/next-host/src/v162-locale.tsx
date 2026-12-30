import { UiLocaleProvider, type Locale, type UiExtension } from '@vector-studio/ui';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { STAR_PANEL, StarWords } from './m8-star-panel';
import { studioLayout } from './v25-layout';
import { useShownPreferences } from './v162-preferences';
import {
  STUDIO_EN,
  STUDIO_KO,
  studioTranslate,
  type StudioMessages,
  type StudioTranslate,
} from './v162-studio-messages';

type StudioWords = Readonly<{ locale: Locale; messages: StudioMessages; t: StudioTranslate }>;

const wordsOf = (locale: Locale, messages: StudioMessages): StudioWords =>
  Object.freeze({ locale, messages, t: studioTranslate(messages) });
const WORDS: Readonly<Record<Locale, StudioWords>> = {
  en: wordsOf('en', STUDIO_EN),
  ko: wordsOf('ko', STUDIO_KO),
};

const WordsContext = createContext<StudioWords>(WORDS.en);

/** The studio's own words in use; English outside the studio, as in the M8 layout (V162-S5). */
export const useStudioMessages = (): StudioTranslate => useContext(WordsContext).t;

/** The table of those words and their language, for the functions that take one. */
export const useStudioWords = (): StudioWords => useContext(WordsContext);

/** The words of this page, above its `PageLocale`: the M8 layout keeps its own in English. */
function usePageWords(): StudioWords {
  const { locale } = useShownPreferences();
  return WORDS[studioLayout(window.location.search) ? locale : 'en'];
}

/** V162-S3: the language of the package's panels, in the studio and in the M8 layout. */
export function PageLocale({ children }: Readonly<{ children: ReactNode }>) {
  const words = usePageWords();
  const { t } = words;
  const star = useMemo(
    () => ({
      points: t('star.points'),
      innerRatio: t('star.innerRatio'),
      cornerRadius: t('star.cornerRadius'),
      group: t('star.group'),
      none: t('star.none'),
      create: t('star.create'),
    }),
    [t],
  );
  return (
    <UiLocaleProvider locale={useShownPreferences().locale}>
      <WordsContext value={words}>
        <StarWords value={star}>{children}</StarWords>
      </WordsContext>
    </UiLocaleProvider>
  );
}

/** `contributions` with the title of the star panel in the page's words. */
export function useTitledPanels(contributions: readonly UiExtension[]): readonly UiExtension[] {
  const title = usePageWords().t('star.title');
  return useMemo(
    () =>
      contributions.map((entry) => ({
        ...entry,
        panels: entry.panels.map((panel) =>
          panel.id === STAR_PANEL.id ? { ...panel, title } : panel,
        ),
      })),
    [contributions, title],
  );
}
