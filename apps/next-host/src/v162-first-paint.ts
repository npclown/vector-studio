/**
 * V162-S3: a script of the page's head. The page is sent with a line of text that stands until the
 * studio mounts, and this makes the browser draw it on dark where the studio will be dark, so no
 * white page flashes first. It runs before any module is loaded, so it repeats the theme part of
 * `shownPreferences` (v162-preferences.ts) and `studioLayout` (v25-layout.ts);
 * tests/unit/v162-preferences.test.ts holds it to them.
 */
export const FIRST_PAINT = `(() => {
  const query = new URLSearchParams(location.search);
  const is = (name, value) => query.get(name) === value;
  const studio = is('test', '1')
    ? is('layout', 'studio')
    : !is('bench', '1') && !is('layout', 'legacy');
  const known = (theme) => (theme === 'light' || theme === 'dark' ? theme : undefined);
  const chosen = () => {
    try {
      const stored = JSON.parse(localStorage.getItem('vector-studio-next-host:preferences'));
      return stored?.version === 1 ? known(stored.theme) : undefined;
    } catch {
      return undefined;
    }
  };
  const theme =
    known(query.get('theme')) ??
    (is('test', '1') || is('bench', '1') || navigator.webdriver ? 'light' : chosen()) ??
    (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  if (studio && theme === 'dark') document.documentElement.style.colorScheme = 'dark';
})()`;
