# V-50: how to turn on graphics acceleration when WebGPU has no adapter

Status: done (#614). Tier: full (user-visible editor behaviour). Requested by the user on 2026-12-23, after their Chrome had graphics acceleration off and the studio showed only `WebGpuUnavailableError: WebGPU is not available: No WebGPU adapter is available.` in the status bar over an empty grey canvas. They asked for a guide per browser that gets them to the setting as directly as possible.

## 1. Constraint

A web page cannot open a browser's settings page: Chromium refuses a navigation from a page to `chrome://` or `edge://`, by link or by script, and Firefox does the same for `about:preferences`. The shortest working path is a button that copies the address, which the person pastes into the address bar.

## 2. Design

The change is a panel in next-host's studio layout, plus one sentence in the message of `WebGpuUnavailableError`. No export, prop, error code or type changes. The M8 layout is unchanged except for that sentence.

- **When.** The panel shows when the renderer factory fails with `WebGpuUnavailableError`, and goes away when a later attempt (the canvas retries when its size changes) succeeds or fails for a different reason. Other renderer errors (for example the geometry kernel's) stay in the status bar as today.
- **Where.** It is a sibling of the canvas host inside `.vs-canvas`, not a child, so presses, text selection and the browser's own context menu on it never reach the canvas's handlers. It covers the canvas cell, above the canvas, rulers and artboard labels, because nothing can be drawn there. The bars and side panels stay usable, so the document can still be saved. The card scrolls inside the cell when the cell is small.
- **Status bar.** The error leaves the status bar. The panel ends with its diagnostic code and message in a small line, for a bug report.

What it says depends on `diagnostic.code`:

| Code | Panel |
| --- | --- |
| `capability.adapter-unavailable` | "Turn on graphics acceleration", with the browser's steps (below) |
| `capability.insecure-context` | The page's address is not secure: open it over `https://`, or from `http://localhost` or `http://127.0.0.1` on the same machine. No acceleration steps |
| `capability.api-unavailable` | This browser does not offer WebGPU: use a current Chrome or Edge on a computer. No acceleration steps |
| Any other (no canvas context; a failed adapter request, device request or surface configuration) | WebGPU could not start: reload, then update the browser and the graphics driver. No acceleration steps |

The steps for a missing adapter:

1. Copy the settings address with the **Copy address** button and paste it into the address bar of a new tab.
2. Turn on the named setting.
3. Restart the browser, after saving your work, and open this page again.

A line below says that if the setting is already on, the graphics driver needs an update, or another browser may work. The address is also shown as text that a click selects. The button says "Copied" for 2 s after a copy; when the clipboard refuses, the address is selected instead and the button says "Press Ctrl+C" ("Press ⌘C" on a Mac).

| Browser | Address | Setting |
| --- | --- | --- |
| Chrome, and any other Chromium browser | `chrome://settings/system` | Use graphics acceleration when available (Korean: 가능한 경우 그래픽 가속 사용) |
| Edge | `edge://settings/system/manageSystem` | Use graphics acceleration when available (Korean: 사용 가능한 경우 그래픽 가속 사용) |
| Brave | `brave://settings/system` | Use graphics acceleration when available |
| Whale, Opera | `whale://settings`, `opera://settings` | search the settings for "acceleration" |
| Firefox | `about:preferences` | search for "performance", clear "Use recommended performance settings", then check "Use hardware acceleration when available" |
| Safari, phones and tablets | none | no such setting: use a current Chrome or Edge on a computer |

The browser is read from the user agent, and Brave from `navigator.brave`. Whale and Opera get the settings' first page and a search, because no source or test here confirms a deeper address for them. A browser that reports itself as Chrome, such as Vivaldi, gets Chrome's row. When `navigator.language` is Korean, Chrome's and Edge's setting is named in Korean after the English name, because the settings page then usually shows it in Korean.

`webGpuUnavailableMessage` gains a hint for `capability.adapter-unavailable`, as the insecure-context and missing-API codes have: turn on graphics (hardware) acceleration in the browser's settings and restart it, or update the graphics driver. It names no browser.

## 3. Acceptance criteria

| ID | Criterion | Method |
| --- | --- | --- |
| V50-A01 | Each browser row above is detected from a real user agent string, plus `navigator.brave` for Brave, and gives its address and setting, with the Korean name for Chrome and Edge only when the language is Korean; Edge, Whale, Opera and Brave are not taken for Chrome, and phones get no address | unit |
| V50-A02 | Only `capability.adapter-unavailable` gives acceleration steps; every other code in the table gives its own text. The error message has the hint for that code only | unit |
| V50-A03 | With no adapter, the studio shows the panel over the canvas cell with the browser's address, the button puts exactly that address on the clipboard, ends with the diagnostic code, and the error is not in the status bar. The address can be selected by pointer and right-clicked without the canvas or its context menu reacting | `test:v50-webgpu-guide` |
| V50-A04 | With the clipboard refused, the button selects the address and Ctrl+C then copies it | `test:v50-webgpu-guide` |
| V50-A05 | On an insecure page, and separately with no `navigator.gpu`, the panel shows without an address or button | `test:v50-webgpu-guide` |
| V50-A06 | With an adapter the panel never shows, a panel shown for a missing adapter goes away when a resize finds one, and the M8 layout never shows it | `test:v50-webgpu-guide` |
| V50-A07 | At a 1024 by 600 px window every part of the card can be reached, by scrolling if needed, and the top bar's Save file still takes a press | `test:v50-webgpu-guide` |
| V50-A08 | In installed Chrome and Edge, the address opens a page that shows the named setting, in English and in Korean | manual, main PC |

`test:v50-webgpu-guide` is a Playwright spec on `?test=1&layout=studio` in headed Chrome and Edge, with a headless smoke project as in V-46. It makes the adapter missing by replacing `navigator.gpu.requestAdapter`, the page insecure by overriding `isSecureContext`, the API missing by removing `navigator.gpu`, and the clipboard refuse by a rejecting `writeText`.

## 4. Limits

- The addresses belong to the browsers and can change. A08 covers Chrome and Edge on the main PC; the other rows follow the browsers' documentation and are UNVERIFIED unless the record says otherwise.
- A device lost after a successful start does not go through the factory, so it shows no panel.
- An Android tablet in desktop-site mode can report a desktop browser and then gets an address that does not help.
- The panel ignores a dropped file: use Import SVG or Open file. The canvas under it stays in the Tab order.
- A missing adapter can have causes other than the setting, such as a blocked driver. The page cannot tell them apart, which is why the line about the driver is always there.
- The panel is in next-host. An embedding host gets the longer message only; a reusable component in `@vector-studio/ui` is left for a host that needs it.

## 5. Documents to update with the change

`docs/requirements.md` (the studio's guide), `docs/host-api.md` (the message's hint) and the V-50 row in `docs/plans/d9-visualization-track.md`.

## 6. Review and record

- Contract review r1 (2026-12-23) NOT READY on one item, the missing `docs/requirements.md` line. Adopted, with its should-fix items: criteria for the message hint and for the panel going away, the test set-ups, the Korean names and the panel's place in the tree. Disposition: the Primary accepted the contract with these text changes and ordered no second contract review.
- V50-A08, main PC (DESKTOP-DKVUSAV), 2026-12-23, temporary profiles: met. Chrome 159.0.8154.113 shows the setting at `chrome://settings/system`. Edge 159.0.4402.78 shows it at `edge://settings/system/manageSystem`, and not at `edge://settings/system`, which the first draft named. Both were read in English and Korean. Whale and Firefox are not installed there: NOT RUN.
- Container run on `84bfb1b` plus this change (2026-12-23, Node 22.24.0, headless Chromium 159 with a software adapter): `test:v50-webgpu-guide` 7 of 7. Screenshot in a Korean browser at 1440 px: [guide](../evidence/v50/chrome-korean-1440.png).
- Other container results: V50-A01 and A02 unit tests pass; `test:unit` passes except the known Node 22 failure of `p3-b0r-identity`; `test:v46-topbar` 15 of 15, `test:v43-autosave` 5 of 5, `test:m8-next-host` 18 of 18, at `f9f0985`.
- Diff review r1 (2026-12-23) READY at `f9f0985`, no blocking item. Adopted: the copy result is announced by a status element beside the button, a file dropped on the panel no longer opens in the browser, and the tests check the panel's end and an Android tablet.
- Headed run on the main PC at `878268e`, 2026-12-23: `test:v50-webgpu-guide` 7 of 7 in Chrome and 7 of 7 in Edge. In temporary profiles with acceleration really turned off, the guide appeared in both with the right address and setting name; with it on, the guide did not appear. V50-A01 to A08 are met.
- Merged with `2cccb636` (V-51), headless in the container: `test:v50-webgpu-guide` 7, `test:v51-new-document` 6 and `test:v46-topbar` 16, all passing.
