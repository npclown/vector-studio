import { test as base, type Page } from '@playwright/test';

// V-104 contract (docs/plans/viz-v104-copy-as-contract.md), V104-T1: a spec that writes to the
// system clipboard runs on a person's machine in the headed projects, so what the clipboard
// held is read before the test and written back after it, also when the test fails. The web
// clipboard API reads and writes plain text, HTML and PNG images only: copied files and other
// applications' own formats are not kept, and HTML comes back as the browser sanitized it.

export type Kept = readonly Readonly<Record<string, string>>[];

const KEEPER_PATH = '/__clipboard-keeper';

/** The clipboard's items, each type's bytes as base64; unreadable types are left out. */
export async function readClipboard(page: Page): Promise<Kept> {
  return page.evaluate(async () => {
    const out: Record<string, string>[] = [];
    for (const item of await navigator.clipboard.read()) {
      const entry: Record<string, string> = {};
      for (const type of item.types) {
        if (!ClipboardItem.supports(type)) continue;
        const bytes = new Uint8Array(await (await item.getType(type)).arrayBuffer());
        let binary = '';
        for (const byte of bytes) binary += String.fromCharCode(byte);
        entry[type] = btoa(binary);
      }
      if (Object.keys(entry).length > 0) out.push(entry);
    }
    return out;
  });
}

/** Writes `kept` back; an empty clipboard is restored as empty text. */
export async function writeClipboard(page: Page, kept: Kept): Promise<void> {
  await page.evaluate(async (items) => {
    if (items.length === 0) {
      await navigator.clipboard.writeText('');
      return;
    }
    await navigator.clipboard.write(
      items.map(
        (entry) =>
          new ClipboardItem(
            Object.fromEntries(
              Object.entries(entry).map(([type, data]) => [
                type,
                new Blob([Uint8Array.from(atob(data), (char) => char.charCodeAt(0))], { type }),
              ]),
            ),
          ),
      ),
    );
  }, kept);
}

/**
 * `test` with clipboard permissions for the base URL and the system clipboard kept: a second
 * page of the context reads it before the test and writes it back after it. The test's result
 * does not change the restore; a restore that fails fails the test.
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
      const kept = await readClipboard(keeper);
      // The types and sizes only: the content is the machine owner's.
      console.log(
        `clipboard kept: ${
          kept
            .flatMap((entry) => Object.entries(entry))
            .map(([type, data]) => `${type} (${Math.floor((data.length * 3) / 4)} bytes)`)
            .join(', ') || 'empty'
        }`,
      );
      try {
        await use();
      } finally {
        await keeper.bringToFront();
        await writeClipboard(keeper, kept);
        await keeper.close();
      }
    },
    { auto: true },
  ],
});

export { expect } from '@playwright/test';
