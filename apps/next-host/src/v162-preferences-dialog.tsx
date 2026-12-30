import { useEditor } from '@vector-studio/react';
import { clearInstanceFocus, type HostCommand } from '@vector-studio/ui';
import { useCallback, useId, useRef } from 'react';
import { ignoreRepeat } from './v51-new-file-button';
import { useStudioWords } from './v162-locale';
import { pagePreferences, useShownPreferences, type Preferences } from './v162-preferences';
import {
  englishKeywords,
  STUDIO_EN,
  type StudioMessageKey,
  type StudioMessages,
} from './v162-studio-messages';

// V-162 contract (docs/plans/viz-v162-korean-ui-dark-theme-contract.md), V162-S4: where a person
// picks the studio's language and look.

/** What a person can pick for one preference, in the dialog's order. */
type Group<Field extends 'locale' | 'theme'> = Readonly<{
  field: Field;
  /** Starts the test IDs and the commands' IDs. */
  id: string;
  title: StudioMessageKey;
  /** Said while the address or a test run decides (V162-S2). */
  fixed: StudioMessageKey;
  choices: readonly Readonly<{
    id: string;
    /** Undefined is no preference of one's own. */
    value: Preferences[Field];
    /** The choice's name: a message, or for a language its name in itself. */
    name: StudioMessageKey | Readonly<{ itself: string }>;
    /** What else the command search finds it by. */
    keywords?: readonly string[];
  }>[];
}>;

const LANGUAGE: Group<'locale'> = {
  field: 'locale',
  id: 'language',
  title: 'preferences.language',
  fixed: 'preferences.languageFixed',
  choices: [
    { id: 'browser', value: undefined, name: 'preferences.browser' },
    { id: 'en', value: 'en', name: { itself: 'English' }, keywords: ['영어'] },
    { id: 'ko', value: 'ko', name: { itself: '한국어' }, keywords: ['Korean'] },
  ],
};
const THEME: Group<'theme'> = {
  field: 'theme',
  id: 'theme',
  title: 'preferences.theme',
  fixed: 'preferences.themeFixed',
  choices: [
    { id: 'system', value: undefined, name: 'preferences.system' },
    { id: 'light', value: 'light', name: 'preferences.light' },
    { id: 'dark', value: 'dark', name: 'preferences.dark' },
  ],
};

const nameIn = (messages: StudioMessages, name: Group<'theme'>['choices'][number]['name']) =>
  typeof name === 'string' ? messages[name] : name.itself;

function commandsOf<Field extends 'locale' | 'theme'>(
  { field, id, title, choices }: Group<Field>,
  messages: StudioMessages,
): HostCommand[] {
  return choices.map((choice) => {
    const label = (words: StudioMessages) => `${words[title]}: ${nameIn(words, choice.name)}`;
    const keywords = [
      ...(choice.keywords ?? []),
      ...(englishKeywords(messages, label(STUDIO_EN)).keywords ?? []),
    ];
    return {
      id: `${id}-${choice.id}`,
      group: messages['preferences.title'],
      label: label(messages),
      ...(keywords.length === 0 ? {} : { keywords }),
      run: () => pagePreferences().choose(field, choice.value),
    };
  });
}

/** The same choices as commands of the command search. */
export const preferenceCommands = (messages: StudioMessages = STUDIO_EN): HostCommand[] => [
  ...commandsOf(LANGUAGE, messages),
  ...commandsOf(THEME, messages),
];

function Choices<Field extends 'locale' | 'theme'>({ group }: Readonly<{ group: Group<Field> }>) {
  const { t, messages } = useStudioWords();
  const { chosen, fixed } = useShownPreferences();
  const name = useId();
  const { field, id, choices } = group;
  return (
    <>
      <fieldset>
        <legend>{t(group.title)}</legend>
        {choices.map((choice) => (
          <label key={choice.id} lang={typeof choice.name === 'string' ? undefined : choice.value}>
            <input
              type="radio"
              name={name}
              data-testid={`${id}-${choice.id}`}
              checked={chosen[field] === choice.value}
              onChange={() => pagePreferences().choose(field, choice.value)}
            />
            {nameIn(messages, choice.name)}
          </label>
        ))}
      </fieldset>
      {fixed[field] && <p data-testid={`${id}-fixed`}>{t(group.fixed)}</p>}
    </>
  );
}

/** The studio's Preferences dialog, and what opens it. */
export function usePreferencesDialog() {
  const editor = useEditor();
  const { t } = useStudioWords();
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const show = useCallback(() => {
    if (document.querySelector('dialog[open]') !== null) return;
    // A focused instance layer would take the dialog's first Escape.
    clearInstanceFocus(editor);
    dialog.current?.showModal();
    // The browser gives the focus to the first choice, also when another one is picked.
    dialog.current?.querySelector<HTMLElement>('input:checked')?.focus();
  }, [editor]);
  return {
    show,
    dialog: (
      <dialog
        ref={dialog}
        className="vs-dialog vs-preferences-dialog"
        data-testid="preferences-dialog"
        aria-labelledby={title}
        onKeyDown={ignoreRepeat}
      >
        <h2 id={title}>{t('preferences.title')}</h2>
        <Choices group={LANGUAGE} />
        <Choices group={THEME} />
        <div className="vs-dialog-actions">
          <button type="button" onClick={() => dialog.current?.close()}>
            {t('dialog.close')}
          </button>
        </div>
      </dialog>
    ),
  };
}
