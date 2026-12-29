import { useEditor } from '@vector-studio/react';
import { clearInstanceFocus, type HostCommand, type ThemeName } from '@vector-studio/ui';
import { useCallback, useId, useRef } from 'react';
import { ignoreRepeat } from './v51-new-file-button';
import { pagePreferences, useShownPreferences } from './v162-preferences';

// V-162 contract (docs/plans/viz-v162-korean-ui-dark-theme-contract.md), V162-S4: where a person
// picks the studio's look. Unit L7 adds the language.

/** The choices, in the dialog's order; undefined is no preference of one's own. */
const THEMES: readonly Readonly<{ id: string; theme: ThemeName | undefined; label: string }>[] = [
  { id: 'system', theme: undefined, label: 'Same as system' },
  { id: 'light', theme: 'light', label: 'Light' },
  { id: 'dark', theme: 'dark', label: 'Dark' },
];

/** The same choices as commands of the command search. */
export const themeCommands = (): HostCommand[] =>
  THEMES.map(({ id, theme, label }) => ({
    id: `theme-${id}`,
    group: 'Preferences',
    label: `Theme: ${label}`,
    run: () => pagePreferences().choose('theme', theme),
  }));

function ThemeChoice() {
  const { chosen, fixed } = useShownPreferences();
  const name = useId();
  return (
    <>
      <fieldset>
        <legend>Theme</legend>
        {THEMES.map(({ id, theme, label }) => (
          <label key={id}>
            <input
              type="radio"
              name={name}
              data-testid={`theme-${id}`}
              checked={chosen.theme === theme}
              onChange={() => pagePreferences().choose('theme', theme)}
            />
            {label}
          </label>
        ))}
      </fieldset>
      {fixed.theme && (
        <p data-testid="theme-fixed">
          The address of this page sets its theme. Your choice is saved and shows when you open the
          studio without it.
        </p>
      )}
    </>
  );
}

/** The studio's Preferences dialog, and what opens it. */
export function usePreferencesDialog() {
  const editor = useEditor();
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
        <h2 id={title}>Preferences</h2>
        <ThemeChoice />
        <div className="vs-dialog-actions">
          <button type="button" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </div>
      </dialog>
    ),
  };
}
