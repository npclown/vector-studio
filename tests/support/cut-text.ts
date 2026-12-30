import type { Page } from '@playwright/test';

/** The visible parts of the interface that are cut: a text wider than its box, by test ID. */
export const cutIn = (page: Page, scope: string) =>
  page.locator(scope).evaluateAll((roots) => {
    const cut: string[] = [];
    for (const element of new Set(roots.flatMap((root) => [root, ...root.querySelectorAll('*')]))) {
      if (!(element instanceof HTMLElement) || element.closest('style') !== null) continue;
      if (!element.checkVisibility({ visibilityProperty: true })) continue;
      const style = getComputedStyle(element);
      const name = `${element.closest('[data-testid]')?.getAttribute('data-testid') ?? ''} ${element.localName}`;
      if (element instanceof HTMLSelectElement) {
        // A list's own width says nothing of its text, so the picked option is measured alone.
        const alone = element.cloneNode(false) as HTMLSelectElement;
        const option = document.createElement('option');
        option.textContent = element.selectedOptions[0]?.textContent ?? '';
        alone.append(option);
        alone.style.cssText += ';position:absolute;width:auto;min-width:0;max-width:none;flex:none';
        element.after(alone);
        const wanted = alone.getBoundingClientRect().width;
        alone.remove();
        const width = element.getBoundingClientRect().width;
        if (wanted > width + 0.5 && style.textOverflow !== 'ellipsis') {
          cut.push(`${name} "${option.textContent}": ${wanted.toFixed(1)} > ${width.toFixed(1)}`);
        }
        continue;
      }
      const text = element.textContent.trim();
      // One pixel wide is a name for a screen reader alone.
      if (text === '' || element.clientWidth <= 1 || style.textOverflow === 'ellipsis') continue;
      if (element.scrollWidth > element.clientWidth) {
        cut.push(`${name} "${text.slice(0, 40)}": ${element.scrollWidth} > ${element.clientWidth}`);
      }
    }
    return cut;
  });
