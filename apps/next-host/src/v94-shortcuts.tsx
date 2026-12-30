import { useEditor } from '@vector-studio/react';
import { ShortcutList, clearInstanceFocus } from '@vector-studio/ui';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ignoreRepeat } from './v51-new-file-button';
import { useStudioMessages } from './v162-locale';

/**
 * V-94 contract, V94-U3: the studio's shortcut list. Returns its dialog and what opens it; the
 * `showShortcuts` key opens it too.
 */
export function useShortcutsDialog() {
  const editor = useEditor();
  const t = useStudioMessages();
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const title = useId();
  const show = useCallback(() => {
    if (document.querySelector('dialog[open]') !== null) return;
    // A focused instance layer would take the dialog's first Escape.
    clearInstanceFocus(editor);
    setOpen(true);
    dialog.current?.showModal();
  }, [editor]);
  useEffect(
    () =>
      editor.subscribe((event) => {
        // After the key's own handling: opening takes the focus, which the canvas reports back.
        if (event.type === 'request' && event.request === 'showShortcuts') queueMicrotask(show);
      }),
    [editor, show],
  );
  return {
    show,
    dialog: (
      <dialog
        ref={dialog}
        className="vs-dialog vs-shortcuts-dialog"
        data-testid="shortcuts-dialog"
        aria-labelledby={title}
        onKeyDown={ignoreRepeat}
        onClose={() => setOpen(false)}
      >
        <h2 id={title}>{t('shortcuts.title')}</h2>
        {/* First in the dialog, it takes the focus, so the arrow keys scroll it. */}
        <div className="vs-shortcuts-scroll" tabIndex={0} role="group" aria-labelledby={title}>
          {open && <ShortcutList />}
        </div>
        <div className="vs-dialog-actions">
          <button type="button" onClick={() => dialog.current?.close()}>
            {t('dialog.close')}
          </button>
        </div>
      </dialog>
    ),
  };
}
