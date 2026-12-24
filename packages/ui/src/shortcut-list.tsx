import { useEditorSelector } from '@vector-studio/react';
import { useMemo } from 'react';
import { shortcutGroups } from './shortcut-model.js';

/** Props of `ShortcutList`. */
export type ShortcutListProps = Readonly<{
  /** `EditorCanvas`'s prop of that name: whether Ctrl or Cmd+Shift+K places an image. */
  placeImageShortcut?: boolean;
  /** `EditorCanvas`'s prop of that name: whether Ctrl or Cmd+Shift+C copies as a PNG (V104-K2). */
  copyAsPngShortcut?: boolean;
}>;

/**
 * V-94 contract, V94-U1: every shortcut of the canvas, read from the editor's live keymap, so a
 * host's own bindings show too. It carries `vs-*` class names and no colours.
 */
export function ShortcutList({
  placeImageShortcut = true,
  copyAsPngShortcut = true,
}: ShortcutListProps = {}) {
  const keymap = useEditorSelector((snapshot) => snapshot.keymap);
  const groups = useMemo(
    () => shortcutGroups(keymap, placeImageShortcut, copyAsPngShortcut),
    [keymap, placeImageShortcut, copyAsPngShortcut],
  );
  return (
    <div className="vs-shortcuts" data-testid="shortcut-list">
      {groups.map(({ title, rows }) => (
        <section key={title} aria-label={title}>
          <h3>{title}</h3>
          <dl>
            {rows.map(({ label, chords }) => (
              <div key={label}>
                <dt>{label}</dt>
                {chords.map((chord) => (
                  <dd key={chord}>
                    <kbd>{chord}</kbd>
                  </dd>
                ))}
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}
