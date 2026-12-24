// V-25: which layout the page shows, free of React so the persistence rule (V43-H1) can read it.

/**
 * Whether the page shows the studio layout: not under `?test=1`, `?bench=1` or `?layout=legacy`,
 * except `?test=1&layout=studio` (V-30's export spec).
 */
export function studioLayout(search: string): boolean {
  const query = new URLSearchParams(search);
  if (query.get('test') === '1' && query.get('layout') === 'studio') return true;
  return (
    query.get('test') !== '1' && query.get('bench') !== '1' && query.get('layout') !== 'legacy'
  );
}

/** V-62, V62-D1: `?debug=1` keeps the studio's sample Star panel and path data box in view. */
export function studioDebug(search: string): boolean {
  return new URLSearchParams(search).get('debug') === '1';
}
