import {
  useActivePage,
  useEditor,
  useEditorQuery,
  useEditorSelector,
  type DocumentV8,
  type TextMatch,
} from '@vector-studio/react';
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import {
  chordOf,
  countText,
  currentIndex,
  endText,
  fieldWords,
  firstReplaceable,
  matchBehind,
  matchMarks,
  replacedText,
  stepMatch,
  wordsAround,
} from './find-model.js';
import { Icon } from './icons.js';
import { useMessages, useMessageTable } from './locale.js';
import type { Messages } from './messages.js';

/** Props of `FindReplace`. */
export type FindReplaceProps = Readonly<{
  /** Called on Escape and "Close": the host takes the panel away and gives the focus back. */
  onClose: () => void;
}>;

/** What the last replacement said, shown while the document is the one it left (V154-U6). */
type Notice = Readonly<{ text: (messages: Messages) => string; document: DocumentV8 }>;

const NO_NOTICE: Notice | null = null;

/**
 * V-154 contract, section 4: a panel that finds words in the document's texts and replaces them.
 * It carries `vs-*` class names and no colours, and no box of its own: the host places it over the
 * canvas. Its "Find" field takes the focus when it appears.
 */
export function FindReplace({ onClose }: FindReplaceProps) {
  const editor = useEditor();
  const page = useActivePage();
  const t = useMessages();
  const messages = useMessageTable();
  const document = useEditorSelector((snapshot) => snapshot.document);
  const keymap = useEditorSelector((snapshot) => snapshot.keymap);
  const [find, setFind] = useState('');
  const [replacement, setReplacement] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [everywhere, setEverywhere] = useState(false);
  const [current, setCurrent] = useState<TextMatch | null>(null);
  /** The place in the list of the last current match. */
  const [last, setLast] = useState(0);
  const [notice, setNotice] = useState(NO_NOTICE);
  // Gone for good once the document changes: a redo brings the same document back.
  if (notice !== null && notice.document !== document) setNotice(null);
  const query = { type: 'findText', find, matchCase, ...(everywhere ? {} : { page }) } as const;
  const matches = useEditorQuery(query);
  const index = currentIndex(matches, current);
  const shown = matches[index] ?? null;

  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);
  /** Whether a pointer, not a key, was used last in the panel. */
  const pointer = useRef(false);
  /** V154-U9: the documents before and after each replacement since the last typing. */
  const steps = useRef<{ before: DocumentV8; after: DocumentV8 }[]>([]);

  const forget = () => {
    setCurrent(null);
    setLast(0);
    setNotice(null);
  };
  const say = (text: Notice['text']) =>
    setNotice({ text, document: editor.getSnapshot().document });

  const goTo = (list: readonly TextMatch[], to: number) => {
    const match = list[to];
    setNotice(null);
    if (match === undefined) return;
    setCurrent(match);
    setLast(to);
    if (editor.getSnapshot().activePage !== match.page) {
      editor.execute({ type: 'setActivePage', id: match.page });
    }
    editor.execute({ type: 'setSelection', ids: [match.id] });
    editor.execute({ type: 'zoomTo', target: 'reveal' });
  };
  /** V154-U8: a typed text is committed first, which can change the matches. */
  const latest = (): readonly TextMatch[] => {
    if (editor.getSnapshot().textEdit !== null) editor.execute({ type: 'exitTextEdit' });
    return editor.query(query);
  };
  const step = (by: 1 | -1) => {
    const list = latest();
    goTo(list, stepMatch(list.length, currentIndex(list, current), last, by));
  };

  /** Replaces `match`, or every match; false when the editor refused. */
  const replace = (match: TextMatch | null): boolean => {
    const before = editor.getSnapshot().document;
    const { type: _type, ...where } = query;
    void _type;
    const result = editor.execute({
      type: 'replaceText',
      ...where,
      with: replacement,
      ...(match === null ? {} : { match }),
    });
    if (!result.ok) {
      say(() => `${result.code} ${result.path ?? ''}`.trimEnd());
      return false;
    }
    const after = editor.getSnapshot().document;
    if (after !== before) steps.current.push({ before, after });
    return true;
  };
  const canReplaceAll = firstReplaceable(matches) >= 0;
  const canReplace = canReplaceAll && (shown === null || shown.blocked === null);
  const replaceOne = () => {
    const list = latest();
    const at = currentIndex(list, current);
    if (at < 0) return goTo(list, firstReplaceable(list));
    const match = list[at]!;
    if (match.blocked !== null || !replace(match)) return;
    const left = editor.query(query);
    const next = matchBehind(list, match, left);
    if (next >= 0) return goTo(left, next);
    forget();
    say((words) => endText(left.length, words));
  };
  const replaceAll = () => {
    const list = latest();
    if (firstReplaceable(list) < 0 || !replace(null)) return;
    forget();
    say((words) => replacedText(list, replacement, words));
  };

  const typed = (set: (value: string) => void) => (event: ChangeEvent<HTMLInputElement>) => {
    steps.current = [];
    set(fieldWords(event.target.value));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    pointer.current = false;
    const composing = event.nativeEvent.isComposing;
    const pressed = chordOf(event, composing);
    const again = keymap.some(({ action, chord }) => action === 'showFind' && chord === pressed);
    // A key that an input method takes, to choose a candidate or to confirm, is not ours; but the
    // browser's own search never opens over the panel.
    if (composing) {
      if (again) event.preventDefault();
      return;
    }
    const { target } = event;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!event.repeat) onClose();
    } else if (again) {
      event.preventDefault();
      if (event.repeat) return;
      field.current?.focus();
      field.current?.select();
    } else if (pressed === 'Ctrl+KeyZ' || pressed === 'Meta+KeyZ') {
      const done = steps.current.at(-1);
      if (done?.after !== editor.getSnapshot().document) return;
      event.preventDefault();
      if (editor.execute({ type: 'undo' }).ok) steps.current.pop();
    } else if (event.key === 'Enter' && !event.shiftKey && target === field.current) {
      event.preventDefault();
      step(1);
    } else if (event.key === 'Enter' && target === field.current) {
      event.preventDefault();
      step(-1);
    } else if (event.key === 'Enter' && event.repeat) {
      // A held Enter would press a button, or replace, again and again.
      event.preventDefault();
    } else if (
      event.key === 'Enter' &&
      target instanceof HTMLInputElement &&
      target.type === 'text'
    ) {
      event.preventDefault();
      if (canReplace) replaceOne();
    }
  };
  // V154-U9: after a pointer press the focus is in a field, so a following Enter is the panel's.
  const isField = (target: EventTarget) =>
    target instanceof HTMLElement && target.closest('input[type="text"], select') !== null;
  const onMouseDown = (event: MouseEvent) => {
    if (!isField(event.target)) event.preventDefault();
  };
  const onClick = (event: MouseEvent) => {
    if (event.detail > 0 && !isField(event.target)) field.current?.focus();
  };

  const status = notice?.text(messages) ?? countText(find, matches.length, index, messages);
  const around = shown === null ? null : wordsAround(shown);
  return (
    <div
      className="vs-find"
      role="search"
      aria-label={t('find.title')}
      data-testid="find-replace"
      onKeyDown={onKeyDown}
      onPointerDown={() => (pointer.current = true)}
      onMouseDown={onMouseDown}
      onClick={onClick}
    >
      <div className="vs-find-row">
        <input
          ref={field}
          type="text"
          data-testid="find-text"
          aria-label={t('find.find')}
          placeholder={t('find.find')}
          autoComplete="off"
          spellCheck={false}
          value={find}
          onChange={typed((value) => {
            setFind(value);
            forget();
          })}
        />
        <button
          type="button"
          data-testid="find-previous"
          aria-label={t('find.previous')}
          title={`${t('find.previous')} (Shift+Enter)`}
          aria-disabled={matches.length === 0}
          onClick={() => step(-1)}
        >
          <Icon name="chevron-up" />
        </button>
        <button
          type="button"
          data-testid="find-next"
          aria-label={t('find.next')}
          title={`${t('find.next')} (Enter)`}
          aria-disabled={matches.length === 0}
          onClick={() => step(1)}
        >
          <Icon name="chevron-down" />
        </button>
        <button
          type="button"
          data-testid="find-close"
          aria-label={t('find.close')}
          title={`${t('find.close')} (Esc)`}
          onClick={(event) => {
            // The host moves the focus; the panel's own press rule would take it back.
            event.stopPropagation();
            onClose();
          }}
        >
          <Icon name="close" />
        </button>
      </div>
      <div className="vs-find-row">
        <input
          type="text"
          data-testid="find-replacement"
          aria-label={t('find.replaceWith')}
          placeholder={t('find.replaceWith')}
          autoComplete="off"
          spellCheck={false}
          value={replacement}
          onChange={typed((value) => {
            setReplacement(value);
            setNotice(null);
          })}
        />
        <button
          type="button"
          data-testid="find-replace-one"
          aria-disabled={!canReplace}
          onClick={() => canReplace && replaceOne()}
        >
          {t('find.replace')}
        </button>
        <button
          type="button"
          data-testid="find-replace-all"
          aria-disabled={!canReplaceAll}
          onClick={replaceAll}
        >
          {t('find.replaceAll')}
        </button>
      </div>
      <div className="vs-find-row">
        <label>
          <input
            type="checkbox"
            data-testid="find-match-case"
            checked={matchCase}
            onChange={(event) => {
              setMatchCase(event.target.checked);
              forget();
            }}
          />
          {t('find.matchCase')}
        </label>
        <select
          data-testid="find-where"
          aria-label={t('find.where')}
          value={everywhere ? 'all' : 'page'}
          onChange={(event) => {
            setEverywhere(event.target.value === 'all');
            forget();
            if (pointer.current) field.current?.focus();
          }}
        >
          <option value="page">{t('find.thisPage')}</option>
          <option value="all">{t('find.allPages')}</option>
        </select>
      </div>
      {/* Always there, so that a screen reader says the text when it comes. */}
      <p className="vs-find-status" role="status" data-testid="find-status">
        {status}
      </p>
      {shown === null || around === null ? null : (
        <p className="vs-find-current" data-testid="find-current">
          <span className="vs-find-layer">{document.nodes[shown.id]?.name}</span>
          <span data-testid="find-words">
            {around.before}
            <mark>{around.match}</mark>
            {around.after}
          </span>
          {matchMarks(shown, messages).map((mark, at) => (
            <span key={at} className="vs-find-mark">
              {mark}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}
