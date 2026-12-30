import { expect, test, type Page } from '@playwright/test';

// V-162 contract (docs/plans/viz-v162-korean-ui-dark-theme-contract.md), V162-A04: the Preferences
// dialog, what is kept, and what a test run sees. Runs in
// playwright.v162-theme.config.ts.

const KEY = 'vector-studio-next-host:preferences';

/** Makes the browser one that a person uses, as far as the page can tell. */
const asPerson = (page: Page) =>
  page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
  });
const studio = (page: Page) => page.getByTestId('studio');
const stored = (page: Page) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null') as unknown, KEY);
const store = (page: Page, theme: string) =>
  page.addInitScript(
    ([key, text]) => localStorage.setItem(key!, text!),
    [KEY, JSON.stringify({ version: 1, locale: 'ko', theme })],
  );
/** Expects the words of `ui` and the studio's own to be in one language. */
async function expectWords(page: Page, lang: 'en' | 'ko', at = '') {
  await expect(studio(page), at).toHaveAttribute('lang', lang);
  const button = page.getByTestId('studio-preferences');
  await expect(button, at).toHaveText(lang === 'ko' ? '환경설정' : 'Preferences');
  const tool = page.getByTestId('tool-rectangle');
  await expect(tool, at).toHaveAccessibleName(lang === 'ko' ? '사각형 (R)' : 'Rectangle (R)');
}
/** The colour the browser paints the empty page with. */
const pageScheme = (page: Page) => page.evaluate(() => document.documentElement.style.colorScheme);

test('V162-A04 a theme picked in the dialog applies at once and is kept', async ({ page }) => {
  await asPerson(page);
  await page.goto('/?persist=0');
  await expect(studio(page)).toHaveAttribute('data-theme', 'light');
  await page.getByTestId('studio-preferences').click();
  const dialog = page.getByRole('dialog', { name: 'Preferences' });
  await expect(dialog.getByRole('radio', { name: 'Same as system' })).toBeChecked();
  // The first group of the dialog is Language.
  await expect(dialog.getByRole('radio', { name: 'Same as browser' })).toBeFocused();
  await expect(page.getByTestId('theme-fixed')).toHaveCount(0);
  await dialog.getByRole('radio', { name: 'Dark' }).click();
  await expect(studio(page)).toHaveAttribute('data-theme', 'dark');
  await expect(studio(page)).toHaveCSS('background-color', 'rgb(31, 31, 31)');
  await expect(studio(page)).toHaveCSS('color-scheme', 'dark');
  expect(await stored(page)).toEqual({ version: 1, theme: 'dark' });

  await page.reload();
  await expect(studio(page)).toHaveAttribute('data-theme', 'dark');
  await page.getByTestId('studio-preferences').click();
  await expect(dialog.getByRole('radio', { name: 'Same as browser' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('radio', { name: 'Dark' })).toBeFocused();
  // By key, and back to no choice of one's own.
  await page.keyboard.press('ArrowUp');
  await expect(studio(page)).toHaveAttribute('data-theme', 'light');
  await page.keyboard.press('ArrowUp');
  expect(await stored(page)).toEqual({ version: 1 });
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('V162-A04 a language and a theme picked in the dialog are both kept', async ({ page }) => {
  await asPerson(page);
  await page.goto('/?persist=0');
  await expectWords(page, 'en');
  await page.getByTestId('studio-preferences').click();
  const dialog = page.getByTestId('preferences-dialog');
  await expect(page.getByTestId('language-fixed')).toHaveCount(0);
  await expect(dialog.getByRole('group')).toHaveCount(2);
  await dialog.getByRole('radio', { name: '한국어', exact: true }).click();
  // The open dialog is written again, stays open and keeps the focus.
  await expect(dialog).toHaveAccessibleName('환경설정');
  await expect(dialog.getByRole('group').first()).toHaveAccessibleName('언어');
  await expect(dialog.getByRole('radio', { name: '한국어', exact: true })).toBeFocused();
  await expectWords(page, 'ko');
  await page.getByTestId('theme-dark').click();
  expect(await stored(page)).toEqual({ version: 1, locale: 'ko', theme: 'dark' });

  await page.reload();
  await expectWords(page, 'ko');
  await expect(studio(page)).toHaveAttribute('data-theme', 'dark');
  // The name of a language is written in itself, so that a person finds it in any language.
  await page.getByTestId('studio-preferences').click();
  await dialog.getByRole('radio', { name: 'English', exact: true }).click();
  await expectWords(page, 'en');
  expect(await stored(page)).toEqual({ version: 1, locale: 'en', theme: 'dark' });
  await page.getByTestId('language-browser').click();
  expect(await stored(page)).toEqual({ version: 1, theme: 'dark' });
});

test.describe('in a Korean browser', () => {
  test.use({ locale: 'ko-KR' });

  test('V162-S2 without a choice the studio is Korean, and a choice of English is kept', async ({
    page,
  }) => {
    await asPerson(page);
    await page.goto('/?persist=0');
    await expectWords(page, 'ko');
    expect(await stored(page)).toBeNull();
    await page.getByTestId('studio-preferences').click();
    await expect(page.getByTestId('language-browser')).toBeChecked();
    await page.getByTestId('language-en').click();
    await page.reload();
    await expectWords(page, 'en');
    await page.goto('/?persist=0&lang=ko');
    await expectWords(page, 'ko');
  });

  test('V162-A04 a test run is English', async ({ page }) => {
    for (const address of ['/?persist=0', '/?test=1&layout=studio']) {
      await page.goto(address);
      await expectWords(page, 'en', address);
    }
  });
});

test('V162-S2 without a choice the studio follows the system while it is open', async ({
  page,
}) => {
  await asPerson(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/?persist=0');
  await expect(studio(page)).toHaveAttribute('data-theme', 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(studio(page)).toHaveAttribute('data-theme', 'light');
});

test('V162-S1 a choice in one tab reaches the other', async ({ page, context }) => {
  await asPerson(page);
  await page.goto('/?persist=0');
  await expect(studio(page)).toHaveAttribute('data-theme', 'light');
  const other = await context.newPage();
  await asPerson(other);
  await other.goto('/?persist=0');
  await other.getByTestId('studio-preferences').click();
  await other.getByRole('radio', { name: 'Dark' }).click();
  await expect(studio(page)).toHaveAttribute('data-theme', 'dark');
  await other.getByTestId('language-ko').click();
  await expectWords(page, 'ko');
});

test('V162-S4 the command search picks a theme', async ({ page }) => {
  await asPerson(page);
  await page.goto('/?persist=0');
  await page.getByTestId('commands').click();
  await page.getByTestId('command-search').getByRole('combobox').fill('dark');
  await page.keyboard.press('Enter');
  await expect(studio(page)).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByTestId('command-dialog')).toBeHidden();
});

test('V162-S4 the command search picks a language, by its name in either', async ({ page }) => {
  await asPerson(page);
  await page.goto('/?persist=0');
  const search = page.getByTestId('command-search').getByRole('combobox');
  for (const [words, lang] of [
    ['korean', 'ko'],
    ['language english', 'en'],
    ['한국어', 'ko'],
    ['영어', 'en'],
  ] as const) {
    await page.getByTestId('commands').click();
    await search.fill(words);
    await page.keyboard.press('Enter');
    await expectWords(page, lang, words);
  }
});

test('V162-S3 no light page shows before the dark studio', async ({ page }) => {
  await asPerson(page);
  await store(page, 'dark');
  // The page as it is sent: none of the modules that draw the studio arrives.
  await page.route('**/_next/static/**', (route) => route.abort());
  await page.goto('/', { waitUntil: 'commit' });
  await expect(page.getByTestId('host-pending')).toBeVisible();
  expect(await pageScheme(page)).toBe('dark');
  await page.goto('/?layout=legacy', { waitUntil: 'commit' });
  await expect(page.getByTestId('host-pending')).toBeVisible();
  expect(await pageScheme(page)).toBe('');
});

test('V162-A04 a test run is English and light, whatever is stored', async ({ page }) => {
  await store(page, 'dark');
  await page.emulateMedia({ colorScheme: 'dark' });
  for (const address of ['/?persist=0', '/', '/?test=1&layout=studio']) {
    await page.goto(address);
    await expect(studio(page), address).toHaveAttribute('data-theme', 'light');
    await expectWords(page, 'en', address);
    expect(await pageScheme(page), address).toBe('');
  }
  // A choice is kept for later, and the dialog says why nothing changes.
  await page.getByTestId('studio-preferences').click();
  await expect(page.getByRole('radio', { name: 'Dark' })).toBeChecked();
  await expect(page.getByTestId('theme-fixed')).toBeVisible();
  await expect(page.getByTestId('language-ko')).toBeChecked();
  await expect(page.getByTestId('language-fixed')).toBeVisible();
  await page.goto('/?test=1');
  await expect(page.getByTestId('property-panel')).toBeVisible();
  await expect(studio(page)).toHaveCount(0);
  await expect(page.getByTestId('studio-preferences')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'undo', exact: true })).toBeVisible();
});
