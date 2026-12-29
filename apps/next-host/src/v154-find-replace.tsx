import { useEditor } from '@vector-studio/react';
import { FindReplace, clearInstanceFocus } from '@vector-studio/ui';
import { useCallback, useEffect, useState, type RefObject } from 'react';

/** Keeps the rest of a held Escape from the canvas, which has the focus once the panel is gone. */
function swallowHeldEscape(): void {
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    if (event.type === 'keydown' && event.repeat) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('keyup', onKey, true);
  };
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('keyup', onKey, true);
}

/**
 * V-154 contract, V154-U10: the studio's find and replace panel, over the canvas at its top right
 * while open; the `showFind` key opens it, or puts the focus in its "Find" field.
 */
export function useFindReplace(root: RefObject<HTMLElement | null>) {
  const editor = useEditor();
  const [open, setOpen] = useState(false);
  const show = useCallback(() => {
    if (document.querySelector('dialog[open]') !== null) return;
    if (editor.getSnapshot().textEdit !== null) editor.execute({ type: 'exitTextEdit' });
    clearInstanceFocus(editor);
    setOpen(true);
    const field = root.current?.querySelector<HTMLInputElement>('[data-testid="find-text"]');
    field?.focus();
    field?.select();
  }, [editor, root]);
  useEffect(
    () =>
      editor.subscribe((event) => {
        // After the key's own handling: opening takes the focus, which the canvas reports back.
        if (event.type === 'request' && event.request === 'showFind') queueMicrotask(show);
      }),
    [editor, show],
  );
  if (!open) return null;
  return (
    <div className="vs-find-box">
      <FindReplace
        onClose={() => {
          setOpen(false);
          swallowHeldEscape();
          root.current
            ?.querySelector<HTMLElement>('.vs-canvas canvas')
            ?.focus({ preventScroll: true });
        }}
      />
    </div>
  );
}
