import type { DocumentV8 } from '@vector-studio/react';
import {
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
} from 'react';
import { useFieldKeys } from './field-keys.js';
import { Captioned, FieldOwner } from './fields.js';
import { useMessages } from './locale.js';
import {
  canListInstalled,
  createCanDraw,
  installedAllowed,
  installedFamilies,
  loadInstalled,
  webFamilies,
} from './font-access.js';
import {
  cssFamily,
  documentFamilies,
  foldName,
  fontList,
  matchFonts,
  typedFont,
  type FontEntry,
  type FontList,
} from './font-model.js';
import { menuPlacement } from './style-controls.js';
import { inTextEditFocus } from './text-edit-focus.js';

// V-69 contract (docs/plans/viz-v69-font-list-contract.md): the Text section's Font family field,
// a text field with a list of fonts under it (an ARIA combobox: focus stays in the field).

const LIST_WIDTH = 240;
const ROW_HEIGHT = 26;

type Option =
  | Readonly<{ kind: 'font'; entry: FontEntry }>
  | Readonly<{ kind: 'use'; family: string }>
  | Readonly<{ kind: 'installed' }>;

/** `used` and `all` have a heading; `rows` are the matches of a typed text, or the last row alone. */
type Group = Readonly<{ kind: 'used' | 'all' | 'rows'; options: readonly Option[] }>;

const fonts = (entries: readonly FontEntry[]): Option[] =>
  entries.map((entry) => ({ kind: 'font', entry }));

/** Letters drawn in a font to show how it looks, the same in every language. */
const FONT_SAMPLE = 'Aa가';

const ROW_STYLE: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  height: ROW_HEIGHT,
  boxSizing: 'border-box',
  padding: '0 8px',
  whiteSpace: 'nowrap',
  cursor: 'default',
  // Rows outside the visible part are not drawn, so hundreds of fonts do not load at once.
  contentVisibility: 'auto',
};

/** No row's key. */
const NO_ROW = '';

const rowKey = (group: Group, option: Option): string =>
  option.kind === 'font' ? `${group.kind} ${foldName(option.entry.family)}` : `# ${option.kind}`;

/** What the browser and the document offered when the list opened (V69-F2). */
type Offer = Readonly<{
  list: FontList;
  canDraw: (family: string) => boolean;
  /** The browser can still be asked for the installed fonts. */
  askable: boolean;
}>;

export function FontField({
  label,
  caption,
  value,
  identity,
  disabled,
  document,
  commit,
  onLeaveTextEdit,
}: {
  label: string;
  /** V62-N1: the visible name above the field, a part of `label`. */
  caption: string;
  /** The shown family, or null when mixed. */
  value: string | null;
  /** What the field edits, as `TextField`'s. */
  identity: string;
  disabled: boolean;
  document: DocumentV8;
  commit: (family: string) => boolean;
  /**
   * M8-R4: given for a field of the text run being edited, as `TextField`'s: called when focus leaves
   * the field and its button for outside the text edit target.
   */
  onLeaveTextEdit?: () => void;
}) {
  const t = useMessages();
  const shown = value ?? '';
  // The typed text, or null for the document's value, as `TextField`'s.
  const [own, setOwn] = useState<string | null>(null);
  const draft = own ?? shown;
  const [invalid, setInvalid] = useState(false);
  const [offer, setOffer] = useState<Offer | null>(null);
  /**
   * The key of the highlighted row when it does not follow the text: the arrow keys moved there, or
   * the list was read again (`NO_ROW` when it had no highlight then). Null: the text's own row.
   */
  const [moved, setMoved] = useState<string | null>(null);
  const [note, setNote] = useState<'blocked' | 'failed' | null>(null);
  const [place, setPlace] = useState<CSSProperties | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  /** Where the field was when the list was placed. */
  const fieldTop = useRef(0);
  /** A choice moves focus to the button; that blur is not the user leaving the field. */
  const choosing = useRef(false);
  const id = useId();

  // As `TextField`: a new value or target replaces the draft, during render. A new target, or a
  // field that became disabled, also closes the list.
  const owner = useContext(FieldOwner);
  const [source, setSource] = useState({ shown, identity, owner });
  const retargeted = source.identity !== identity || source.owner !== owner;
  if (source.shown !== shown || retargeted) {
    setSource({ shown, identity, owner });
    setOwn(null);
    setInvalid(false);
    setMoved(null);
    if (retargeted) setOffer(null);
  }
  if (disabled && offer !== null) setOffer(null);

  const open = offer !== null;
  const text = draft.trim();
  const filtering = draft !== shown && text !== '';
  const groups = useMemo((): readonly Group[] => {
    if (offer === null) return [];
    const { list, canDraw, askable } = offer;
    const installed: Option[] = askable ? [{ kind: 'installed' }] : [];
    if (!filtering) {
      return [
        { kind: 'used' as const, options: fonts(list.used) },
        { kind: 'all' as const, options: fonts(list.all) },
        { kind: 'rows' as const, options: installed },
      ].filter((group) => group.options.length > 0);
    }
    const typed = typedFont(text, list, canDraw);
    const use: Option[] = typed.kind === 'search' ? [{ kind: 'use', family: text }] : [];
    return [{ kind: 'rows', options: [...fonts(matchFonts(list, text)), ...use, ...installed] }];
  }, [offer, filtering, text]);
  const options = groups.flatMap((group) => group.options);
  // Rows by key, so a list that is read again keeps the highlight on the same row.
  const keys = groups.flatMap((group) => group.options.map((option) => rowKey(group, option)));

  /** The row that stands for the field's text: the current family, or what Enter would take. */
  const typedRow = (): number => {
    if (offer === null) return -1;
    if (text === '') return -1;
    let family = shown;
    if (filtering) {
      const typed = typedFont(text, offer.list, offer.canDraw);
      if (typed.kind === 'empty') return -1;
      family = typed.kind === 'search' ? typed.first : typed.family;
    }
    const wanted = foldName(family);
    return options.findIndex(
      (option) => option.kind === 'font' && foldName(option.entry.family) === wanted,
    );
  };
  const movedTo = moved === null ? -1 : keys.indexOf(moved);
  // A highlighted row that a new list no longer has leaves no highlight: Enter must not take a row
  // that the user did not choose.
  const active = moved === null ? typedRow() : movedTo;

  /** Reads the browser's fonts again. */
  const read = (): Offer | null => {
    const page = input.current?.ownerDocument;
    if (page === undefined) return null;
    const canDraw = createCanDraw(page);
    const list = fontList({
      used: documentFamilies(document),
      web: webFamilies(page),
      installed: installedFamilies(),
      canDraw,
    });
    return { list, canDraw, askable: canListInstalled() && installedFamilies() === null };
  };
  const openList = () => {
    setOffer(read());
    setMoved(null);
    setNote(null);
  };
  const close = () => {
    setOffer(null);
    setMoved(null);
  };

  const latest = useRef(read);
  const isOpen = useRef(open);
  const highlighted = useRef(NO_ROW);
  useEffect(() => {
    latest.current = read;
    isOpen.current = open;
    highlighted.current = moved ?? keys[active] ?? NO_ROW;
  });
  /** Reads the fonts again while the list is open. Enter goes on taking what is highlighted now. */
  const readAgain = useRef(() => {
    setMoved(highlighted.current);
    setOffer(latest.current());
  });
  // While open: a web font that loads, and an earlier permission, change the list; a scroll of
  // the panel or a resize would leave it away from its field.
  useEffect(() => {
    if (!open) return;
    let live = true;
    const page = input.current!.ownerDocument;
    const refresh = () => {
      if (live) readAgain.current();
    };
    const scrolled = () => {
      // Another scroller, the list itself, or a scroll that ended before the opening.
      if (input.current?.getBoundingClientRect().top !== fieldTop.current) close();
    };
    page.fonts?.addEventListener('loadingdone', refresh);
    window.addEventListener('scroll', scrolled, true);
    window.addEventListener('resize', close);
    if (canListInstalled() && installedFamilies() === null) {
      void installedAllowed()
        .then((allowed) => (allowed && live ? loadInstalled() : null))
        .then((result) => {
          if (result === 'loaded') refresh();
        });
    }
    return () => {
      live = false;
      page.fonts?.removeEventListener('loadingdone', refresh);
      window.removeEventListener('scroll', scrolled, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  // Placed under the field on every render while open, since a render can move the field.
  useLayoutEffect(() => {
    if (!open) return;
    const rect = input.current!.getBoundingClientRect();
    fieldTop.current = rect.top;
    const root = input.current!.ownerDocument.documentElement;
    const next = {
      ...menuPlacement(rect, { width: root.clientWidth, height: root.clientHeight }),
      right: Math.max(0, root.clientWidth - rect.left - LIST_WIDTH),
    };
    setPlace((last) => (JSON.stringify(last) === JSON.stringify(next) ? last : next));
  });
  // Keeps the active row in view without scrolling the panel.
  useLayoutEffect(() => {
    const list = popup.current;
    const row = active < 0 ? null : list?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    if (list == null || row == null) return;
    const top = row.offsetTop;
    if (top < list.scrollTop) list.scrollTop = top - ROW_HEIGHT;
    else if (top + ROW_HEIGHT > list.scrollTop + list.clientHeight) {
      list.scrollTop = top + ROW_HEIGHT - list.clientHeight;
    }
  }, [active, offer, place, text]);

  const send = (family: string) => {
    close();
    const ok = family === shown || commit(family);
    // V164-U2: an accepted name leaves the document's value.
    setOwn(ok ? null : family);
    setInvalid(!ok);
  };
  /** Takes a row, by pointer or by Enter. */
  const choose = (option: Option, byPointer: boolean) => {
    if (option.kind === 'installed') {
      setNote(null);
      void loadInstalled().then((result) => {
        if (result !== 'loaded') setNote(result);
        // Closed meanwhile: the next opening reads the new fonts.
        else if (isOpen.current) readAgain.current();
      });
      return;
    }
    send(option.kind === 'use' ? option.family : option.entry.family);
    if (byPointer) {
      choosing.current = true;
      trigger.current?.focus();
      choosing.current = false;
    }
  };

  const drop = () => {
    close();
    setOwn(null);
    setInvalid(false);
  };
  // As `TextField`'s (V164-U1).
  const mixed = value === null;
  const unaccepted = draft !== shown || invalid || (mixed && own === '');
  const fieldKeys = useFieldKeys();
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Safari ends a composition with an Enter that only its key code (229) tells apart.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (fieldKeys.keyDown(event, { unaccepted, droppable: unaccepted || open, drop })) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        openList();
        if (!filtering) event.currentTarget.select();
      } else if (options.length > 0) {
        const step = event.key === 'ArrowDown' ? 1 : -1;
        const from = active < 0 && step < 0 ? 0 : active;
        setMoved(keys[(from + step + options.length) % options.length]!);
      }
    } else if (event.key === 'Escape' && (open || draft !== shown)) {
      // In a dialog, whose own Escape comes after the list's (V164-K8).
      event.stopPropagation();
      drop();
    } else if (event.key === 'Enter') {
      if (open && moved !== null) {
        if (movedTo >= 0) choose(options[movedTo]!, false);
        else if (draft === shown) close();
        else if (moved === NO_ROW) {
          // Text that stood for itself, unless the new fonts made it a search.
          const typed = typedFont(draft, offer.list, offer.canDraw);
          if (typed.kind === 'name') send(typed.family);
          else setInvalid(typed.kind === 'empty');
        }
        return;
      }
      if (draft === shown) {
        close();
        setOwn(null);
        setInvalid(false);
        return;
      }
      const { list, canDraw } = offer ?? read()!;
      const typed = typedFont(draft, list, canDraw);
      if (typed.kind === 'name') send(typed.family);
      else if (typed.kind === 'empty') setInvalid(true);
      else if (open) send(typed.first);
      else openList();
    }
  };
  const onBlur = (event: FocusEvent<HTMLInputElement>) => {
    // The window lost focus (another window, the permission prompt): the field still has it here.
    if (event.currentTarget.ownerDocument.activeElement === event.currentTarget) return;
    fieldKeys.blur();
    if (choosing.current) return;
    if (draft === shown) {
      close();
      setOwn(null);
      setInvalid(false);
    } else {
      const { list, canDraw } = offer ?? read()!;
      const typed = typedFont(draft, list, canDraw);
      if (typed.kind === 'name') send(typed.family);
      else {
        close();
        if (typed.kind === 'search') setOwn(null);
        setInvalid(typed.kind === 'empty');
      }
    }
    if (onLeaveTextEdit !== undefined && !inTextEditFocus(event.relatedTarget)) onLeaveTextEdit();
  };

  let index = -1;
  const textEditFocus = onLeaveTextEdit === undefined ? undefined : '';
  return (
    <Captioned caption={caption}>
      <span style={{ display: 'flex' }}>
        <input
          ref={input}
          type="text"
          role="combobox"
          aria-label={label}
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined}
          aria-invalid={invalid}
          autoComplete="off"
          spellCheck={false}
          data-mixed={mixed ? 'true' : undefined}
          placeholder={mixed ? t('field.mixed') : undefined}
          value={draft}
          disabled={disabled}
          size={8}
          style={{ flex: '1 1 0', minWidth: 0, boxSizing: 'border-box' }}
          onChange={(event) => {
            const text = event.currentTarget.value;
            const back = text === shown;
            setOwn(back && !mixed ? null : text);
            if (back) setInvalid(false);
            setMoved(null);
            if (!open) openList();
          }}
          onKeyDown={onKeyDown}
          onBlur={onBlur}
          data-text-edit-focus={textEditFocus}
        />
        <button
          ref={trigger}
          type="button"
          tabIndex={-1}
          aria-label={t('font.show')}
          title={t('font.show')}
          aria-expanded={open}
          aria-controls={`${id}-list`}
          data-testid="font-list-button"
          disabled={disabled}
          // The press never takes focus: opening gives it to the field.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            input.current?.focus({ preventScroll: true });
            if (open) {
              close();
              return;
            }
            openList();
            input.current?.select();
          }}
          onBlur={(event) => {
            if (onLeaveTextEdit !== undefined && !inTextEditFocus(event.relatedTarget)) {
              onLeaveTextEdit();
            }
          }}
          data-text-edit-focus={textEditFocus}
          style={{
            flex: 'none',
            width: 16,
            padding: 0,
            display: 'grid',
            placeItems: 'center',
            border: 'none',
            background: 'none',
          }}
        >
          <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true">
            <path d="M1 2.5 L4 5.5 L7 2.5" fill="none" stroke="currentColor" strokeWidth="1.2" />
          </svg>
        </button>
        {open && (
          <div
            ref={popup}
            data-testid="font-list"
            // A press in the list, its scrollbar included, leaves focus in the field.
            onMouseDown={(event) => event.preventDefault()}
            // The caption's `<label>` must not move the focus of a choice back to it.
            onClick={(event) => event.preventDefault()}
            style={{
              ...(place ?? { position: 'fixed', visibility: 'hidden' }),
              zIndex: 1000,
              width: LIST_WIDTH,
              boxSizing: 'border-box',
              overflowY: 'auto',
              overscrollBehavior: 'contain',
              padding: '4px 0',
              background: 'var(--vs-bg, #fff)',
              border: '1px solid var(--vs-edge, rgba(128, 128, 128, 0.5))',
              borderRadius: 6,
              boxShadow: '0 4px 12px var(--vs-shadow, rgba(0, 0, 0, 0.2))',
            }}
          >
            <div role="listbox" id={`${id}-list`} aria-label={t('font.list')}>
              {groups.map((group) => (
                <div
                  key={group.kind}
                  role={group.kind === 'rows' ? 'presentation' : 'group'}
                  aria-label={group.kind === 'rows' ? undefined : t(`font.${group.kind}`)}
                >
                  {group.kind !== 'rows' && (
                    <div aria-hidden="true" style={{ padding: '4px 8px', opacity: 0.7 }}>
                      {t(`font.${group.kind}`)}
                    </div>
                  )}
                  {group.options.map((option) => {
                    index += 1;
                    const at = index;
                    const family = option.kind === 'font' ? option.entry.family : null;
                    const current =
                      value !== null && family !== null && foldName(family) === foldName(value);
                    return (
                      <div
                        key={option.kind === 'font' ? `font ${option.entry.family}` : option.kind}
                        id={`${id}-${at}`}
                        role="option"
                        aria-selected={current}
                        data-index={at}
                        data-active={at === active ? '' : undefined}
                        data-family={family ?? undefined}
                        data-testid={option.kind === 'font' ? 'font-option' : `font-${option.kind}`}
                        title={family ?? undefined}
                        onClick={() => choose(option, true)}
                        style={{
                          ...ROW_STYLE,
                          ...(at === active ? { background: 'var(--vs-hover, #f0f0f0)' } : {}),
                          ...(current ? { fontWeight: 600 } : {}),
                        }}
                      >
                        <OptionText option={option} />
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
            <p
              role="status"
              data-testid="font-note"
              style={{ margin: 0, padding: note === null ? 0 : '4px 8px' }}
            >
              {note === null ? '' : t(`font.${note}`)}
            </p>
          </div>
        )}
      </span>
    </Captioned>
  );
}

function OptionText({ option }: { option: Option }) {
  const t = useMessages();
  if (option.kind === 'use') return <span>{t('font.use', { family: option.family })}</span>;
  if (option.kind === 'installed') return <span>{t('font.installed')}</span>;
  const { family, missing } = option.entry;
  return (
    <>
      <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
        {family}
      </span>
      {missing ? (
        <span style={{ opacity: 0.7, fontWeight: 400 }}>{t('font.missing')}</span>
      ) : (
        <span
          aria-hidden="true"
          style={{
            fontFamily: `${cssFamily(family)}, "Malgun Gothic", "Apple SD Gothic Neo", sans-serif`,
            fontSize: 15,
            fontWeight: 400,
          }}
        >
          {FONT_SAMPLE}
        </span>
      )}
    </>
  );
}
