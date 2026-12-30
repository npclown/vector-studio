import { useEditor } from '@vector-studio/react';
import { CommandSearch, clearInstanceFocus, type HostCommand } from '@vector-studio/ui';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { studioCommands } from './v106-studio-commands';
import { useStudioWords } from './v162-locale';
import { preferenceCommands } from './v162-preferences-dialog';

/**
 * V-98 contract, V98-U5: the studio's command search. Returns its dialog and what opens it; the
 * `showCommands` key opens it too.
 */
export function useCommandSearchDialog() {
  const editor = useEditor();
  const { t, messages } = useStudioWords();
  const dialog = useRef<HTMLDialogElement>(null);
  // V106-U3: the studio's own commands, read from its controls when the box opens; null while closed.
  const [commands, setCommands] = useState<readonly HostCommand[] | null>(null);
  const show = useCallback(() => {
    if (document.querySelector('dialog[open]') !== null) return;
    // A focused instance layer would take the dialog's first Escape.
    clearInstanceFocus(editor);
    const studio = dialog.current?.closest('.vs-studio');
    setCommands([
      ...(studio == null ? [] : studioCommands(studio, messages)),
      ...preferenceCommands(messages),
    ]);
    dialog.current?.showModal();
  }, [editor, messages]);
  useEffect(
    () =>
      editor.subscribe((event) => {
        // After the key's own handling: opening takes the focus, which the canvas reports back.
        if (event.type === 'request' && event.request === 'showCommands') queueMicrotask(show);
      }),
    [editor, show],
  );
  // The field goes at once, so the rest of a held Enter or Escape does not reach the canvas (V58-R1).
  const close = () => {
    setCommands(null);
    dialog.current?.close();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (!event.repeat) close();
  };
  return {
    show,
    dialog: (
      <dialog
        ref={dialog}
        className="vs-dialog vs-command-dialog"
        data-testid="command-dialog"
        aria-label={t('commands.title')}
        onKeyDown={onKeyDown}
        // A press on the box's edge would take the focus from the field.
        onMouseDown={(event) => {
          if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
        }}
        // A busy page can deliver this after the next opening: it then says nothing about that one.
        onClose={() => {
          if (dialog.current?.open !== true) setCommands(null);
        }}
      >
        {commands !== null && (
          <CommandSearch
            commands={commands}
            onRun={() => {
              close();
              // Also when the button was pressed by key, so the command's shortcuts follow.
              dialog.current
                ?.closest('.vs-studio')
                ?.querySelector<HTMLElement>('.vs-canvas canvas')
                ?.focus({ preventScroll: true });
            }}
          />
        )}
      </dialog>
    ),
  };
}
