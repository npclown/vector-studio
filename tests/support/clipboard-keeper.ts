import { test as base, type Page } from '@playwright/test';

// V-104 contract (docs/plans/viz-v104-copy-as-contract.md), V104-T1: a spec that writes to the
// system clipboard runs on a person's machine in the headed projects, so what the clipboard
// held is read before the test and written back after it, also when the test fails. The web
// clipboard API reads and writes plain text, HTML and PNG images only: copied files and other
// applications' own formats are not kept, and HTML comes back as the browser sanitized it.
//
// The content never leaves the keeper page: it stays in a variable of that page, and only the
// types and sizes come back to the test process, so no trace, log or report holds it.

const KEEPER_PATH = '/__clipboard-keeper';

/** How long the restore keeps trying: the Windows clipboard can be briefly locked. */
const RESTORE_MS = 10_000;

/** How long an empty first read is read again before it is believed. */
const EMPTY_READ_MS = 2000;

type KeeperWindow = Window & { __keptClipboard?: Record<string, Blob>[] };

/**
 * Reads the clipboard into a variable of `page` and returns the kept types with their sizes,
 * such as `text/plain (12 bytes)`. Types the web API cannot read, or reads as empty, are left out.
 */
export async function keepClipboard(page: Page): Promise<readonly string[]> {
  return page.evaluate(async (limit) => {
    const end = performance.now() + limit;
    for (;;) {
      const kept: Record<string, Blob>[] = [];
      const summary: string[] = [];
      let hollow = false;
      for (const item of await navigator.clipboard.read()) {
        const entry: Record<string, Blob> = {};
        for (const type of item.types) {
          if (!ClipboardItem.supports(type)) continue;
          const blob = await item.getType(type);
          if (blob.size === 0) {
            hollow = true;
            continue;
          }
          entry[type] = blob;
          summary.push(`${type} (${blob.size} bytes)`);
        }
        if (Object.keys(entry).length > 0) kept.push(entry);
      }
      // Nothing, or an entry without bytes, may be a clipboard another program holds for a
      // moment: read again for a while before taking it as what the clipboard holds.
      if ((kept.length > 0 && !hollow) || performance.now() > end) {
        (window as KeeperWindow).__keptClipboard = kept;
        return summary;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }, EMPTY_READ_MS);
}

/**
 * Writes back what `keepClipboard` read in `page`, trying again for up to 10 s when the
 * clipboard refuses. When nothing was kept it writes nothing: on a locked Windows screen a full
 * clipboard reads as empty too, and an empty text would then wipe what its owner copied. What the
 * test copied can stay on the clipboard in that case.
 */
export async function restoreClipboard(page: Page): Promise<void> {
  await page.evaluate(async (limit) => {
    const kept = (window as KeeperWindow).__keptClipboard;
    if (kept === undefined) throw new Error('the clipboard was not kept in this page');
    if (kept.length === 0) return;
    const end = performance.now() + limit;
    for (;;) {
      try {
        await navigator.clipboard.write(kept.map((entry) => new ClipboardItem(entry)));
        return;
      } catch (error) {
        if (performance.now() > end) throw error;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }
  }, RESTORE_MS);
}

/**
 * How the system clipboard's text compares with `expected`, judged in `page`: what it holds can be
 * its owner's, so it does not come back to the test process, whose failures are printed.
 */
export function clipboardText(page: Page, expected: string): Promise<'same' | 'empty' | 'other'> {
  return page.evaluate(async (wanted) => {
    const text = await navigator.clipboard.readText();
    if (text === wanted) return 'same';
    return text === '' ? 'empty' : 'other';
  }, expected);
}

/**
 * `test` with clipboard permissions for the base URL and the system clipboard kept: a second
 * page of the context reads it before the test and writes it back after it. Before the restore
 * every other page of the context is closed, so no copy still pending in the page under test
 * can land after it. The test's result does not change the restore; a restore that fails fails
 * the test.
 */
export const test = base.extend<{ keptClipboard: void }>({
  keptClipboard: [
    async ({ context, baseURL }, use) => {
      await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseURL! });
      const keeper = await context.newPage();
      await keeper.route(`**${KEEPER_PATH}`, (route) =>
        route.fulfill({ contentType: 'text/html', body: '<title>clipboard keeper</title>' }),
      );
      await keeper.goto(KEEPER_PATH);
      await keeper.bringToFront();
      const summary = await keepClipboard(keeper);
      console.log(`clipboard kept: ${summary.join(', ') || 'empty or unreadable'}`);
      try {
        await use();
      } finally {
        for (const other of context.pages()) {
          if (other !== keeper) await other.close().catch(() => undefined);
        }
        // Best effort: the restore is tried also when the page cannot come to the front.
        await keeper.bringToFront().catch(() => undefined);
        await restoreClipboard(keeper);
        await keeper.close();
      }
    },
    { auto: true },
  ],
});

export { expect } from '@playwright/test';
