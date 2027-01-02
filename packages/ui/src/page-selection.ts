/**
 * V181-R1: clears the page's text selection for a press that can become a drag. The browser would
 * otherwise drag that text from here and cancel the press, as on the canvas (V44-I7). The selection
 * of a text field reads as collapsed here and stays.
 */
export function clearPageSelection({ ownerDocument }: Element): void {
  const selected = ownerDocument.getSelection();
  if (selected?.isCollapsed === false) selected.removeAllRanges();
}
