# V-162 contract: Korean screens and a dark theme

Status: APPROVED 2026-12-29 (KST) under the standing rule (independent reviews r1 NOT READY, r2 READY WITH FOLLOW-UPS, all applied; record in section 11). Full tier (user-visible behavior, a product requirement, new public exports of `@vector-studio/ui`). Planning only: this file is the contract, and each unit of section 8 is implemented in its own thread from it. Visualization-track item [V-162](d9-visualization-track.md#status-index), item 17 of the ranked gap audit of 2026-12-28, taken by the coordinator under the user's standing instruction of 2026-12-25 to keep going with the next item; the user did not type this request.

The editor's interface is in English and has one light look. This item lets a host show the interface of `@vector-studio/ui` in Korean, or in words of its own, and gives the studio (`apps/next-host`) a dark look and a place where a person picks the language and the look. **Nothing in the document changes**: no document key, value or node type, no command, query or event of `editor-core`, `FORMAT_REVISION`, `packages/contracts` and the persistence packages stay as they are, and **no dependency is added** (section 2, L1).

One contract holds both subjects because they share the decisions of sections 4 and 5 (what a host sets, where the choice is kept, what a test run sees). Their code is separate: the theme units (T) and the language units (L) of section 8 are separate chains that merge between other work in the order of section 8.

## 1. What is there today (read in the code at main cf7130c)

- **Words.** Every word on screen is an English literal in the code of `packages/ui/src` (about 80 source files) and of `apps/next-host`: JSX text, `aria-label` (about 150 places in `ui`), `title`, `caption` and `names` of the panel fields (V-62), `placeholder`, and tables in the model files (`label: '…'`, `ACTION_NAMES`, the context menu and command search models). There is no catalogue and no provider for words. In all, roughly 600 strings in `ui` and 60 in `next-host`.
- **Refusals.** Three places turn a refused command into words: `refusalText` of `property-model.ts` (a sentence from `booleanNotice`, `componentNotice`, `effectNotice` or `outlineNotice`, else the code and path, such as `editor.locked nodes[3]`), a second `refusalText` in `context-menu.tsx` (no path, no effect notice) and inline forms in `editor-toolbar.tsx`, `toolbar.tsx`, `layers.tsx`, `appearance-panel.tsx` and `find-replace.tsx`. Many unit tests call model functions (`commandEntries`, `contextMenuItems`, `shortcutGroups`, `refusalText`) and assert their English answers.
- **Words stored in documents.** `editor-core` and some panels name new things in English (`Rectangle`, `Page 2`, `Color 1`, `Component`); these names are document content.
- **Colours.** `ui` components carry inline layout styles, `vs-*` class names and, by the host guide, no colours, "so the host styles them". In fact about 25 colour literals remain in `ui` (`#b00` for refusals, `#767676` and `rgba(128, 128, 128, …)` borders, `#0d99ff`, `#8883`, shadows, five `var(--vs-…, fallback)` uses). The studio's look is `STUDIO_CSS` in `apps/next-host/src/v25-studio.tsx`, scoped under `.vs-studio`, with nine custom properties (`--vs-bg`, `--vs-canvas-bg`, `--vs-border`, `--vs-text`, `--vs-muted`, `--vs-hover`, `--vs-accent`, `--vs-accent-soft`, `--vs-danger`) and about 20 literals beside them (`#c4c4c4`, the menu's `#1e1e1e`, `#fff`, `#3a3a3a`, `#6b6b6b`, the danger and guide buttons' `#fff`, `#a32420` and `#444`, the dialog backdrop, shadows of alpha 0.2, 0.24 and 0.16), and the rulers have four constants of their own (`v38-rulers.tsx`); its comment says "Light theme only in this slice". `v149-colour-picker-css.ts` and the other next-host files use the same properties with light fallbacks. The marks drawn over the page (`overlay.tsx`, handles, guides, distances) have fixed colours with white edges (V-65, V-74) because they lie on the page's own colours.
- **Finding controls.** The Playwright suites (169 spec files) find controls by English words: 234 `getByRole(… name)`, 189 `getByLabel`, 414 `aria-label` selectors and 421 text assertions, beside 1,331 test IDs. The user's hand checks name the words on screen. `STUDIO_CSS` itself selects on `aria-label` in five rules (`[aria-label='pages']`, `[aria-label='arrange']`) and `M8_LIST_CSS` (`m8-layout.tsx`) in a sixth. `tests/unit/m8-u3-ui-api.test.ts` fixes the exact export lists of `ui`.
- **Choices kept in the browser.** `v66-file-records.ts` keeps file names and views in `localStorage`. Nothing keeps a preference of the person. Playwright runs with the locale `en-US` and the light colour scheme unless a test asks otherwise.
- **The page's options** are read from the address (`?test=1`, `?layout=`, `?debug=1`, `?bench=1`, `?persist=`). `?test=1` alone shows the M8 layout; `?test=1&layout=studio` and a plain address show the studio (`v25-layout.ts`). `v50-webgpu-guide-model.ts` reads `navigator.language` to quote a browser setting in Korean.

## 2. Words: the mechanism (`@vector-studio/ui`)

**V162-L1 the catalogue.** A new module of `ui` holds `EN_MESSAGES`, one frozen object from a message key to an English string, and `KO_MESSAGES` of the type `Messages = Readonly<Record<MessageKey, string>>` with `MessageKey = keyof typeof EN_MESSAGES`, so a key without a Korean string does not compile. A string may hold places `{name}` that `formatMessage(template: string, values?: Readonly<Record<string, string | number>>): string` fills; a place without a value stays as written. A message that depends on a number has two keys ending `.one` and `.other`, and the code picks `.one` for exactly 1. This is plain TypeScript in the package: no dependency, no ICU syntax, no loading at run time (both catalogues are in the bundle; Q3).

**V162-L2 the provider.** `UiLocaleProvider` takes `UiLocaleProviderProps = Readonly<{ locale?: Locale; messages?: Partial<Messages>; children?: ReactNode }>` with `Locale = 'en' | 'ko'` (default `'en'`). The words in use are the catalogue of `locale` with the host's `messages` laid over it; a key that is not a `MessageKey` is ignored. It renders no element. Without a provider every component shows `EN_MESSAGES`, so a host and a test that do nothing see exactly today's words. `useMessages(): Translate` gives `Translate = (key: MessageKey, values?) => string` for the package's words in a host's own panel, and `LOCALES` is the frozen `['en', 'ko']`. The provider's value changes only when `locale` or the content of `messages` changes. The provider carries the package's keys only; a host's own words are the host's (S5).

**V162-L3 what goes through it.** Every string of `ui` that a person reads or hears: text, `aria-label`, `aria-description`, `aria-valuetext`, `title`, `placeholder`, `alt`, option words, captions, group names, notices and the sentences of the refusal forms of section 1 (each with the unit of its file). With the English catalogue each is, character for character, what it is today (A01). Not through it, and the same in every language:

- names stored in the document (layer, page, style, variable, component and property names, also the default names that `editor-core` or a panel gives: Q4). An artboard preset's name ("Desktop") is shown translated in the list and stored in English as the frame's name;
- refusal codes and paths where no sentence exists today;
- key names in shortcuts (`Ctrl`, `Shift`, `Alt`, `Enter`), units and format names (`px`, `%`, `PNG`, `JPEG`, `SVG`, `PDF`, `CSS`, `Hex`, `RGB`, `HSL`, `HSB`), font family names and font weight names ("Semibold 600"), and what an export writes (file content, the comments of "Copy as CSS");
- test IDs, class names, `role` values and `data-*` attributes;
- words a host gives: `HostCommand.label` and `group`, extension tool names and panel titles.

**V162-L4 functions that answer words.** An internal or exported function that answers English words today (`commandEntries`, `contextMenuItems`, `shortcutGroups`, the `refusalText`s and notices, `importMessages` and the like) takes the messages as an optional last argument that defaults to `EN_MESSAGES`, and keeps the shape of its answer; the package's components pass the messages of the provider. A module-level table of words becomes a function of the messages or a table of keys. `shortcutFor` and `withShortcut` do not change.

**V162-L5 search.** `CommandSearch` finds an entry by the words shown and also by its English name, so "align" still finds the "정렬" entries. For a host's commands the public type `HostCommand` gains the optional `keywords?: readonly string[]`, searched like the label and never shown; a match by English name or keyword ranks after every match by the words shown. `FindReplace` and the layer search look at document text and are not affected.

**V162-L6 no word in a selector.** No stylesheet of `ui` or `next-host` and no code path selects an element by `aria-label`, `title` or text; the six rules of section 1 get class names or `data-*` attributes first (unit L1). Likewise no code path branches on a shown word or builds a test ID, key or command from one: such a place gets an identifier of its own in the unit that converts it (the `prefix` of `appearance-panel.tsx`, which today decides fill or stroke by `startsWith('Fill')`; the status rule of `StudioStatus`; the preset test IDs of `v25-artboards.tsx`).

**V162-L7 the Korean words.** Korean strings follow the glossary of section 3 and are written as an interface writes them: nouns for names and menu items without a final period, the polite `-습니다` form for sentences. No particle follows a `{place}` that holds a name (reword the sentence, or write `을(를)`). A Korean string equal to its English one is allowed only for the kinds listed in L3 and for the product name.

**V162-L8 the exports added to `index.ts`**, all of them: values `EN_MESSAGES`, `KO_MESSAGES`, `LOCALES`, `UiLocaleProvider`, `useMessages`, `formatMessage`, `VS_THEMES`, `VS_THEME_TOKENS`; types `Messages`, `MessageKey`, `Locale`, `Translate`, `UiLocaleProviderProps`, `ThemeName` (`'light' | 'dark'`), `ThemeToken` (a token name of section 4) and `ThemeValues` (`Readonly<Record<ThemeToken, string>>`). `HostCommand.keywords` and the optional last arguments of L4 are the only changes to existing exports.

## 3. Glossary (decides the Korean of the recurring terms)

| English | Korean | English | Korean |
| --- | --- | --- | --- |
| Layer / Layers | 레이어 | Page / Pages | 페이지 |
| Frame | 프레임 | Group / Ungroup (commands) | 그룹 만들기 / 그룹 해제 |
| Component / Instance | 컴포넌트 / 인스턴스 | Variant / Property | 배리언트 / 속성 |
| Fill / Stroke | 채우기 / 윤곽선 | Effects | 효과 |
| Drop shadow / Inner shadow | 그림자 / 내부 그림자 | Layer blur / Background blur | 레이어 흐림 / 배경 흐림 |
| Opacity | 불투명도 | Blend mode | 혼합 모드 |
| Corner radius | 모서리 반경 | Rotation | 회전 |
| Auto layout | 자동 레이아웃 | Gap / Padding | 간격 / 안쪽 여백 |
| Constraints | 제약 조건 | Fixed / Hug / Fill (sizing) | 고정 / 내용에 맞춤 / 컨테이너 채우기 |
| Align / Distribute | 정렬 / 균등 배치 | Tidy up / Justify | 정돈 / 양쪽 정렬 |
| Text style / Colour style | 텍스트 스타일 / 색상 스타일 | Variable / Mode | 변수 / 모드 |
| Line height / Letter spacing | 줄 높이 / 자간 | Font / Weight | 글꼴 / 굵기 |
| Mask / Layout grid | 마스크 / 레이아웃 그리드 | Boolean: Union, Subtract, Intersect, Exclude | 합치기, 빼기, 교차하기, 제외하기 |
| Export / Import | 내보내기 / 가져오기 | Artboard | 아트보드 |
| Undo / Redo | 실행 취소 / 다시 실행 | Duplicate / Delete | 복제 / 삭제 |
| Lock / Unlock | 잠그기 / 잠금 해제 | Hide / Show | 숨기기 / 보이기 |
| Shortcuts / Commands | 단축키 / 명령 | Version history / Rename | 버전 기록 / 이름 바꾸기 |
| Select / Scale / Hand / Pen / Pencil / Eyedropper | 선택 / 크기 조절 / 손 / 펜 / 연필 / 스포이트 | Rectangle / Ellipse / Polygon / Star / Line / Text | 사각형 / 타원 / 다각형 / 별 / 선 / 텍스트 |

A term not listed is chosen by the unit that first needs it and added to the record of section 11, so later units use the same word. The user may change any word; a change is one line of `KO_MESSAGES` per place.

## 4. Colours: the theme

**V162-T1 the tokens.** The look of `ui` components and of the studio is decided by custom properties, which a host sets on any ancestor. The nine of today keep their names and light values. Eighteen are added (27 in all); the light value of each is the literal it replaces today:

| Token | Used for | Light value |
| --- | --- | --- |
| `--vs-disabled` | text of a disabled control | `#c4c4c4` |
| `--vs-border-strong` | field border on hover; minor ruler ticks | `#c4c4c4` |
| `--vs-edge` | edges of colour wells, swatches and the package's pop-up lists | `rgba(128, 128, 128, 0.6)` |
| `--vs-selected` | the selected entry of a list in `ui` and in the colour picker | `rgba(13, 153, 255, 0.12)` |
| `--vs-menu-bg`, `--vs-menu-text` | menus and the context menu | `#1e1e1e`, `#ffffff` |
| `--vs-menu-muted`, `--vs-menu-border` | a disabled menu item; the separator | `#6b6b6b`, `#3a3a3a` |
| `--vs-on-accent` | text on the accent colour (a hovered menu item) | `#ffffff` |
| `--vs-on-danger`, `--vs-danger-hover` | text on a danger button; that button hovered | `#ffffff`, `#a32420` |
| `--vs-inverse-bg`, `--vs-inverse-text`, `--vs-inverse-hover` | the filled button of the WebGPU guide | `#1e1e1e`, `#ffffff`, `#444444` |
| `--vs-backdrop` | behind a modal dialog | `rgba(0, 0, 0, 0.32)` |
| `--vs-shadow` | the shadow colour of menus, lists, dialogs and the find box | `rgba(0, 0, 0, 0.2)` |
| `--vs-ruler-bg`, `--vs-ruler-shade` | the ruler bands; the selection's span on them | `#f5f5f5`, `rgba(13, 153, 255, 0.18)` |

The rulers' numbers and major ticks use `--vs-muted` (`#737373`, as today), their minor ticks and edges `--vs-border-strong`, and the numbers of the selection's extent `--vs-accent` (`#0d99ff`, as today).

**V162-T2 `ui`.** Every colour literal of `ui` that is interface becomes `var(--vs-<token>, <today's literal>)`, so a host that sets nothing sees today's pixels. Not interface, and left as literals: a colour shown as data (swatches, the checkerboard, the hue and alpha bars, the palette, the picker's thumb ring, the cover of a well without one colour, the backdrop of an image thumbnail), and `ui` has no marks over the page. `ui` exports `VS_THEMES`, a frozen `{ light, dark }` of `ThemeValues`, and `VS_THEME_TOKENS`, the 27 names. It ships no stylesheet and sets no property itself: a host applies a theme by setting the properties, and the native controls by `color-scheme`.

**V162-T3 light changes accepted (the only ones).** Where the studio sets a token, `ui`'s fallback no longer applies there, so three things change in the light studio and nowhere else: a refusal line of `ui` or of the sample Star panel goes from `#b00` to `--vs-danger` (`#c4302b`); the colour well's edge (`#767676`) and the pop-up lists' borders (`rgba(128, 128, 128, 0.5)`) become `--vs-edge`; the shadows of the dialogs (alpha 0.24) and of the find box (0.16) become `--vs-shadow` (0.2). Everything else in the light studio has the computed colours of today (A05).

**V162-T4 the dark values.** `VS_THEMES.dark` is chosen in unit T1 and judged by numbers. Each pair has a WCAG 2 contrast ratio of at least 4.5, a translucent token first laid over `--vs-bg`: `--vs-text` on `--vs-bg`, `--vs-hover`, `--vs-accent-soft`, `--vs-selected` and `--vs-ruler-bg`; `--vs-muted` on the same five; `--vs-accent` on `--vs-bg`, `--vs-hover`, `--vs-accent-soft` and `--vs-ruler-shade` over `--vs-ruler-bg`; `--vs-muted` on that shade too (added in T2); `--vs-on-accent` at opacity 0.6 on `--vs-accent` and `--vs-menu-text` at 0.6 on `--vs-menu-bg` (a menu's shortcut); `--vs-danger` on `--vs-bg`; `--vs-menu-text` on `--vs-menu-bg`; `--vs-on-accent` on `--vs-accent`; `--vs-on-danger` on `--vs-danger` and `--vs-danger-hover`; `--vs-inverse-text` on `--vs-inverse-bg` and `--vs-inverse-hover`. `--vs-border` on `--vs-bg` is at least 1.3, and `--vs-disabled` and `--vs-menu-muted` on their backgrounds at least 2. A06 measures the screen with the same thresholds and may find a pair not listed here; the values then change, not the threshold. `VS_THEMES.light` is exactly today's values; its ratios are recorded and not judged (Q9).

**V162-T5 what a theme does not touch.** The page and what is drawn on it, the page background (document content, V-41), every exported file, colours shown as data, and the marks over the page: selection, handles, guides and their colour, the guides on the rulers, distances, gradient, corner, arc and spacing handles, cursors, and the artboard labels, which lie on the page's colour and get today's light values as fixed colours. The ruler bands and the pasteboard (`--vs-canvas-bg`) follow the theme.

## 5. The studio (`apps/next-host`)

**V162-S1 the choice.** The studio holds two preferences: language (`en`, `ko` or none, meaning "as the browser") and theme (`light`, `dark` or none, meaning "as the system"). They are kept in `localStorage` under the one key `vector-studio-next-host:preferences` as JSON `{ "version": 1, "locale"?: …, "theme"?: … }`: per browser, for every file, never in a document, a saved file or a version. Text that is not such an object or has another `version` counts as no preference at all; an unknown word voids its own field only. A choice rewrites the object and keeps the other field. Another tab of the studio follows a change through the `storage` event. Storage that cannot be read or written leaves the choice working for the open page. One module (`v162-preferences.ts`) holds this and S2 for both preferences; the first of the units T2 and L1 to merge writes it whole.

**V162-S2 what is shown**, the first that applies:

1. the address: `?lang=en|ko`, `?theme=light|dark` (never stored; another value is ignored);
2. a test run, which is `?test=1`, `?bench=1` or a browser driven by automation (`navigator.webdriver` is true): `en` and `light`, whatever is stored or set in the browser. Every existing suite, also one that opens `/` or `/?persist=0`, therefore sees today's screen;
3. the stored preference;
4. the browser: a first language (`navigator.language`) that starts with `ko` gives Korean and anything else English; `prefers-color-scheme: dark` gives dark, followed while the page is open.

Until unit L7, steps 3 and 4 give `en` for the language, so a person meets Korean only when every part is translated; `?lang=ko` shows the parts done so far. `tooling/measure-first-draw.mjs` adds `lang=en&theme=light` to its address.

**V162-S3 applying it.** The studio wraps its tree in `UiLocaleProvider`, sets `lang` on `.vs-studio`, and sets `data-theme="light|dark"` there; `STUDIO_CSS` has the light values on `.vs-studio` and a block `.vs-studio[data-theme='dark']` written from `VS_THEMES.dark`, with `color-scheme` to match. Every interface colour literal of `STUDIO_CSS`, `v149-colour-picker-css.ts`, the rulers and the studio's components becomes a token (T5 lists what is not interface). Both preferences are read before the first render (the studio mounts in the browser only), so no light screen flashes first. The M8 layout (`?layout=legacy`, or `?test=1` without `layout=studio`) takes the language of S2 through the provider, has no theme, no Preferences button, and keeps its own few words (status and error lines of `page.tsx`) in English.

**V162-S4 the control.** The status bar gets a button "Preferences" (test ID `studio-preferences`) that opens a small dialog with two groups of radio buttons: "Language": "Same as browser", "English", "한국어" (each language named in itself); "Theme": "Same as system", "Light", "Dark". A choice is stored and applies at once; while the address or a test run decides (S2 steps 1 and 2) it is stored only, and the dialog says that this page's address sets it. The command search lists the six as `HostCommand`s of their own whose `run` sets the preference; `STUDIO_CONTROLS` of `v106-studio-commands.ts` and its test stay as they are. Unit T2 adds the dialog with the Theme group; unit L7 adds the Language group.

**V162-S5 the studio's own words** (file controls, version history, WebGPU guide, artboards and presets, status bar, dialogs, notices, the sample Star panel and the path data box) come from a catalogue of next-host built like the package's (`STUDIO_EN`, `STUDIO_KO` of one key type, filled by `formatMessage`) and read with next-host's own `useStudioMessages()`, which follows the language of S2 inside the studio's wrapper and gives `STUDIO_EN` outside it; a next-host function that answers words takes the messages as an optional last argument that defaults to `STUDIO_EN` (so its unit tests stay English on any PC). They do not pass through `UiLocaleProvider`. Default names that the studio stores (`Untitled`, `Untitled version`, `Before restoring “…”`) are stored in English, like Q4's. Its `HostCommand`s give their English labels as `keywords`. A date is written with the browser's own locale when its language is the one shown, else with the language shown. The WebGPU guide's sentences follow the language shown; the browser setting it quotes stays in the browser's language, as today. A notice already on screen keeps its language until it is next written.

## 6. What a host can set

T1 and L1 put this into `docs/host-api.md` (and reword its "no colours, so the host styles them" sentences to name the properties), and add to `docs/requirements.md` a section "Interface language and theme": *the UI package shows its words in English or Korean, or in words the host supplies, as the host chooses; its interface colours are custom properties with a light and a dark set of values; the document, the commands and every export are the same in every language and theme.* T2 and L7 add the studio's behavior (S1 to S4) to the guide.

- The language: `locale` on `UiLocaleProvider`. No provider means English.
- Its own words, for a part or for a whole other language: `messages`, over the catalogue of `locale`. During the alpha a key may be renamed or removed between versions, which a TypeScript host sees as a compile error and another host as that message falling back to the catalogue.
- The look: the 27 properties, with `VS_THEMES.light` and `VS_THEMES.dark` as ready sets and `color-scheme` for native controls. Setting none gives today's light look.
- Where the choice is kept and how a person changes it is the host's; the package stores nothing.
- The editor (`editor-core`) knows no language and no theme.

## 7. Acceptance

- **A01 English is unchanged.** With no provider and with `locale="en"`, every existing unit and Playwright suite passes with no change to an existing test file other than the export lists of `m8-u3-ui-api.test.ts`. A unit that needs to edit an existing assertion about words stops and reports.
- **A02 nothing bare is left.** (1) A source test reads each converted file (a list in the test, extended per unit by the files of section 8) with the TypeScript parser and fails on JSX text and on a string literal or template given to one of L3's attributes or to `caption`, `names` or `label`, that holds two or more Latin letters in a row, outside a fixed list of the kinds of L3. (2) A render test, for each component whose files are all converted (the list of `v145-component-words.test.ts` with its selections, and the menu, shortcut and command models called directly; a component joins in the unit that converts the last of its files, whichever merges last), renders under a catalogue whose every value is one marker character followed by the string's own places, with fixture names made of digits, and fails on a run of two or more Latin letters in what a person reads or hears (L3's attributes included) outside the same list. (3) A catalogue test fails when a Korean string equals its English one outside that list, when the places of a Korean string differ from its English one, and when a particle follows a place (L7).
- **A03 Korean fits.** In the studio with `?lang=ko` at 1280 x 720 and 1920 x 1080, for the selections of the V-146 panel suite: no element with a visible name in the sidebars, the top bar, the status bar or an open menu is cut (`scrollWidth <= clientWidth`), leaving out those whose computed `text-overflow` is `ellipsis`; the top bar keeps its V-46 heights at its breakpoints; the right panel has no horizontal scroll bar. It is judged in the headed run on the main PC (Windows fonts); the cloud run is informative. Screenshots of both themes in Korean go with the PR.
- **A04 the choice.** Unit tests of the preference module for every step of S2 and every case of S1. A Playwright spec with `navigator.webdriver` overridden to false that picks Korean and Dark in the dialog, reloads and finds both kept; and, without the override, that `/`, `/?test=1` and `/?test=1&layout=studio` show English, and the two studio addresses light, with that preference stored. T2 runs it for the theme, L7 for both.
- **A05 light is unchanged.** A unit test asserts that each `var(--vs-…, fallback)` of `ui` has the fallback of T1's table, compared as colours (or, for T3's three cases, the literal it replaced, and for `DROP_COLOR` the system colour `Highlight` it has today) and that `VS_THEMES.light` equals the 27 light values written out in the test. A Playwright spec written against main before the unit's change records, in the light studio, the computed `color`, `background-color`, `border-color`, `outline-color` and `box-shadow`, and `fill` and `stroke` of SVG elements, of every element of the surfaces of A06 that exists on main, as a committed list keyed by test ID and path, and passes unchanged after it (elements the unit adds are left out), except for T3's three cases, which it lists. The existing suites pass (M8-N3 included).
- **A06 dark is whole.** T4's ratios as a unit test over `VS_THEMES.dark`. A Playwright spec with `?theme=dark` goes over the sidebars, top bar, status bar, rulers, an open menu and context menu, the colour picker, the shortcut list, the command search, the Preferences and version history dialogs, the find panel and the WebGPU guide, at rest and with one layer row hovered, one selected, one menu item hovered, one toolbar button pressed and one refusal shown. For every element with text it composites `opacity` and translucent backgrounds down to the nearest opaque one and fails below 4.5 (below 2 for a disabled control or menu item), and fails where a background equals the light value of `--vs-bg`, `--vs-hover` or `--vs-accent-soft`, leaving out colours shown as data (T2) and what T5 lists. Text of an SVG element is read by its `fill`. Artboard labels are left out (T5). A static test fails on a colour literal outside `var()` in the stylesheets and inline styles of `ui` and next-host's studio files, outside a fixed list (T2 and T5, and `page.tsx`'s M8 layout).
- **A07 nothing else moved.** `git diff` of each unit touches no file of `packages/contracts`, `editor-core`, `model`, `persistence-idb`, the renderers or a `package.json` dependency; `FORMAT_REVISION` is unchanged.
- **Hand check (user), after T2 and after L7:** use the dark studio for a while, and read the Korean screen for wrong or awkward words; written step by step from an empty canvas with the words on screen in the language used.

Headed runs on the main PC: `pnpm test:headed --tier 2` ([validation](../validation.md)), with the unit's new specs and any next-host suite that command leaves out, after T2 and after L7 (A01, A03, A05, A06); the other units run the next-host suites they touch in the cloud and state `NOT RUN` for headed.

## 8. Units

Each unit is its own thread and PR. T1, T2, L1 and L7 change the public surface or what a person sees and are full tier: this contract is their contract, and each gets an independent review of its evidence. L2 to L6 move words without changing the English screen or any export (the two changes to existing exports are L1's) and are light tier with one independent review of the diff. An L unit moves the strings of its files to the catalogue in both languages and adds the files to A02.

| Unit | Needs | Scope | Checks |
| --- | --- | --- | --- |
| T1 | none | `ui`: T1 to T4, `VS_THEMES`, `VS_THEME_TOKENS`, the theme types; guide and requirement (section 6) | A05, A06 (ratios, static test for `ui`), A07 |
| T2 | T1 | next-host: literals to tokens, rulers, dark block, preference module, Preferences dialog with Theme and its commands; guide | A04 to A07, headed, hand check |
| L1 | none | `ui`: catalogue, provider, `useMessages`, `formatMessage`, types, A02's three tests; `editor-toolbar*`, `toolbar*`, `icons.tsx`, `fields.tsx`, `spacing-field.tsx`, `label-drag.tsx`, the refusal forms and four notices, `ACTION_NAMES`, `HostCommand.keywords` with its search (L5), the optional last argument of `importMessages`; L6's six selectors; `?lang=` (S2 steps 1 and 2); guide and requirement | A01, A02, A04 (module), A07 |
| L2 | L1 | `layers.tsx`, `layer-model.ts`, `layer-command-model.ts`, `nested-layers.ts`, `component-list.tsx`, `component-model.ts`, `context-menu*.ts(x)`, `select-same-model.ts` | A01, A02 |
| L3 | L1 | `shortcut-list.tsx`, `shortcut-model.ts`, `command-search*.ts(x)` | A01, A02 |
| L4 | L1 | `property-panel.tsx` without its Text section, `property-model.ts`, `align-*`, `shape-*`, `layout-model.ts`, `layout-grid-*`, `canvas-*`, `component-properties.tsx`, `component-property-model.ts`, `variant-model.ts`, `boolean-model.ts`, `path-model.ts`, `flip-model.ts`, `mode-model.ts`, `effects-model.ts`, `effect-fields.tsx`, `export-*`, `import-*` (it only passes the messages to `importMessages`), `panels.tsx`, `zip.ts` | A01, A02 |
| L5 | L1 | `appearance-*`, `color-controls.tsx`, `colour-picker.tsx`, `colour-lists.ts`, `picker-host.tsx`, `style-controls.tsx`, `styles-*`, `selection-colours.tsx`, `image-adjust.tsx`, `image-choice.ts`, `fill-model.ts`, `stroke-model.ts`, `gradient-model.ts` | A01, A02 |
| L6 | L1 | the Text section of `property-panel.tsx`, `font-*`, `spacing-units.ts`, `find-*` | A01, A02 |
| L7 | T2, L1 to L6 | next-host's own words (S5), Language in the dialog and its commands, the browser's language followed (S2), A03, guide, the record | A01 to A04, A07, headed, hand check |

A file of `ui` not named here that holds words belongs to the unit whose component renders it, and the unit records it. L2 to L6 merge in any order; `property-panel.tsx` joins A02's source list with the later of L4 and L6, and `PropertyPanel` and `StylesPanel` join the render test with the last of L4, L5 and L6.

**Working beside other items.** A converted file is one in A02's source list. Whoever adds or changes a word in a converted file, in any thread, adds the key in both catalogues; A02 and the type of `KO_MESSAGES` fail otherwise. A file not yet converted takes English literals as before, and its L unit picks them up. L6 touches what V-161's units touch (the Text section): it starts when no V-161 unit has an open PR, and a V-161 unit that merges after it adds its words to both catalogues. L4 and L5 rebase over panel work rather than hold it up; converting a string is mechanical, so the other change wins a conflict and the L unit converts the new line.

## 9. Decisions (추천안 자동 채택, 2026-12-29, under the user's standing rule of 2026-10-24)

- **Q1 one contract or two:** (a) one contract, two unit chains. (b) two contracts would repeat sections 5 and 6.
- **Q2 the default language of the studio:** (a) the stored choice, else the browser's first language (Korean for `ko`, else English). (b) English until chosen. (a) is what a Korean reader expects; it changes the words on the user's screen once L7 merges, so hand checks written before then name English words and stay valid with Language set to English.
- **Q3 a library for messages:** (a) none; typed objects and `{place}` filling. (b) an i18n library (a new runtime dependency, which needs approval) buys plural rules and lazy loading that two languages of about 700 short strings do not need.
- **Q4 default names stored in documents** (`Rectangle 1`, `Page 2`, `Color 1`): (a) stay English in every language, so a document does not depend on who drew it and `editor-core` is untouched. (b) Korean names need an `editor-core` option and are backlog.
- **Q5 accessible names:** (a) translated with the visible words; tests keep working because English is what a test run shows (S2). (b) English `aria-label`s forever would keep selectors safe at the cost of Korean screen reader users.
- **Q6 the default theme:** (a) the stored choice, else the system's setting. (b) light until chosen.
- **Q7 where the theme lives:** (a) the package names the tokens and gives two value sets; the host applies them (as today, the package has no stylesheet). (b) a stylesheet shipped by `ui` changes the package's stance and is not needed for the studio.
- **Q8 partial Korean:** (a) hidden from the default until L7 (S2). (b) shown as it grows.
- **Q9 the light look:** (a) unchanged but for T3's three cases, even where a light pair misses 4.5 (recorded in T1). (b) fixing light contrast changes the look the user knows and is backlog.
- **Q10 a test run:** (a) English and light for `?test=1`, `?bench=1` and an automated browser. (b) relying on Playwright's defaults alone leaves a run outside the test runner to the PC's settings.

Hard to undo once hosts use them: the names of L8, the token names and the storage key. Everything else is a value or a string.

## 10. Limits and backlog

- Two languages. A host can supply another through `messages`, but only with the `.one` / `.other` pair for numbers and left-to-right text; right-to-left layout, more plural forms and catalogues loaded on demand are backlog.
- Default names in documents, refusal codes without a sentence, font weight names, export output, the M8 layout's own lines, the name of the canvas's hidden text input (`packages/react`) and the console stay English.
- The M8 layout has no theme; the marks over the page and the artboard labels do not follow the theme (T5); a high-contrast theme is backlog.
- Words that appear only after an interaction that A02's render test does not reach are caught by its source test where they are JSX text or one of the named attributes in a converted file; a sentence in a table or a return value is caught by the render test, by review or by the hand check.
- Korean wording is judged by the user's reading; no automated check knows a good word.

## 11. Record

- 2026-12-29 (KST): written from main cf7130c. Independent contract review r1 NOT READY (6 blocking: the studio's words through the provider, light changes hidden by the studio's tokens, missing tokens and conflicting dark thresholds, A01 against the export-list test, the public surface not listed, tier and requirement order); all blocking and should-fix findings applied in this text. r2 (fresh reviewer) READY WITH FOLLOW-UPS: 14 text fixes (tier of the two changed exports, when `PropertyPanel` joins A02, data colours in A06, the headed command, pairs T4 missed, code that branches on words, next-host defaults, `Highlight`, four uncovered literals, A05's properties, a choice under an address option, A04 per unit, stored default names, the reach of A02's source test) and six nits, all applied; no review after these edits.
- 2026-12-29 (KST), T1: the properties, `VS_THEMES`, `VS_THEME_TOKENS` and the types ([evidence](../evidence/v162/record.md)). Two existing test files changed beside the export list of `m8-u3-ui-api.test.ts`, neither about words: the second list of the same exports in `m8-u6-host-api.test.ts`, and the markup of the plain Appearance aside in `tests/fixtures/v62-panel/`, where the borders of the swatches are now written as `var()` with the colour they had. The review was READY WITH FOLLOW-UPS, all applied. For T2: the row of a hidden layer is dimmed to 0.5, which falls below A06's 4.5 in the dark set.
- 2026-12-29 (KST), L1: the catalogues (`messages-en.ts`, `messages-ko.ts`), the provider, the files of the unit's row, and the whole of `v162-preferences.ts` with the language held at English until L7 (`LANGUAGE_READY`) ([evidence](../evidence/v162/record.md#l1-the-words-mechanism-of-ui-cloud-2026-12-29-kst)). 추천안 자동 채택 2026-12-29:
  - The page list's group has no class name: its opening tag is fixed by an existing test (`m8-u4-ui-layers.test.ts`), so the studio's rules find it as the group that holds `[data-testid='pages']` (`:has()`, in every Chrome and Edge the studio supports). The arrange toolbar has the class `vs-arrange`.
  - `svgOmissionNote` of `export-model.ts` (L4's file) takes the messages already, because the toolbar's copy notice ends with it. Refusals are translated in the panels of L2, L4 and L5 too, which pass the messages to `refusalText`.
  - `TOOL_NAMES` and `ACTION_NAMES` stay as English tables for `shortcut-model.ts` and `command-search-model.ts`; L3 replaces their uses with `nameOf`.
  - The search ranks a keyword as a name, after every match by the words shown. L3 gives the package's own entries their English names as `keywords`.
  - Beside `m8-u3-ui-api.test.ts` one existing test file changed, the second list of the same exports in `m8-u6-host-api.test.ts`, as in T1.
  - S2's "starts with `ko`" is read as the language `ko`, with or without a region: Konkani (`kok`) is not Korean.
  - A refusal shown outside the toolbars follows a language change once its unit converts the file (L2, L4, L5; [list](../evidence/v162/record.md#limits-1)).
  - Terms chosen: Group as a layer's kind 그룹 (the command stays 그룹 만들기), mixed (a field with several values) 여러 값, path 패스, Boolean 부울, Outline stroke 윤곽선을 패스로 바꾸기, Outlines (the view) 외곽선 보기, Pixel grid 픽셀 그리드, Use as mask 마스크로 사용, Detach instance 인스턴스 분리, Zoom in / Zoom out 확대 / 축소, Zoom to fit 화면에 맞추기, Zoom to selection 선택 항목에 맞추기, Place image 이미지 넣기, Sides 변 개수, Copied as X: X 형식으로 복사했습니다, Skipped 건너뜀, percent 퍼센트.
- 2026-12-29 (KST), T2: the studio's colours as theme properties, the dark set, and the Preferences dialog with the theme ([evidence](../evidence/v162/record.md#t2-the-dark-studio-cloud-2026-12-29-kst)). One value of `VS_THEMES.dark` changed: `--vs-ruler-shade` has an alpha of 0.14, so that the ruler's ordinary numbers read on the selection's span, a pair T4 does not list. 추천안 자동 채택 2026-12-29:
  - The row of a hidden layer keeps its half opacity in the light look (T3). In the dark studio the row is opaque and its name takes `--vs-muted`, as its kind has: opacity would have to rise to about 0.9 to pass 4.5, which no longer looks hidden.
  - The link "Open" and the placeholders take `--vs-accent` and `--vs-muted` in the dark studio only. In the light one they keep the browser's colours, since T3 names every light change.
  - S3's "no light screen flashes first" also covers the line of text the page is sent with, before the studio mounts: a script in the page's head (`v162-first-paint.ts`) sets `color-scheme` there. It repeats S2's theme steps, and a unit test compares the two.
  - A refusal of the canvas's context menu lies on the page, so the dark studio gives it a box; the light one shows it as before (T3).
  - The six commands of S4 stand in the group "Preferences", named "Theme: Dark" and so on, so that "dark" and "theme" both find them. T2 has the three of the theme.
- 2026-12-30 (KST), L2: the eight files of the unit's row that L1 had not converted ([evidence](../evidence/v162/record.md#l2-the-lists-and-the-context-menus-cloud-2026-12-30-kst)). 추천안 자동 채택 2026-12-30:
  - Words that the menus and the layer list take from L4's files (`booleanActions`, `booleanSign`, `flipActions`, `combineAction`, `autoLayoutMenuAction`) come from the catalogue already, by the optional last argument; the property panel passes its messages in L4, and `BOOLEAN_OPS` stays an English table until then. `SAME_LABELS` stays one for the command search until L3.
  - An item that is also a toolbar action has the action's key (`action.group`), and a tooltip that is also a menu item the menu's (`menu.lock`), so a host changes such a word once.
  - Two terms of L1 change, since a menu of a layer does not say that they are about the view: Zoom to fit 화면에 맞게 확대/축소, Zoom to selection 선택 항목에 맞게 확대/축소.
  - Terms chosen: Arrange 배치, Bring to front / Bring forward / Send backward / Send to back 맨 앞으로 가져오기 / 앞으로 가져오기 / 뒤로 보내기 / 맨 뒤로 보내기, Flip horizontal / vertical 좌우 / 상하 뒤집기, Rotate 90° right 오른쪽으로 90° 회전, Resize to fit 내용에 맞게 크기 조절, Flatten 패스로 병합, Simplify path 패스 단순화, Frame selection 프레임으로 감싸기, Select same 같은 항목 선택, Select same X 같은 X 선택, Copy/Paste as 복사/붙여넣기 옵션, Image fill (the mark of a row) 이미지로 채워짐, Paste to replace 붙여넣어 바꾸기, Combine as variants 배리언트로 결합, Component set 컴포넌트 세트, Main component 메인 컴포넌트, Mask group 마스크 그룹, custom (a layer's kind) 사용자 지정, points (of a path) 점, Insert X: X 넣기, Expand / Collapse 펼치기 / 접기, Search 검색, N found: N개 찾음.
