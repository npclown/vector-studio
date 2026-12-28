import { expect, type Locator, type Page } from '@playwright/test';

/** V-149: opens `well`'s colour picker, types `hex` in it and closes it with Escape. */
export async function pickHex(page: Page, well: Locator, hex: string): Promise<void> {
  await well.click();
  const picker = page.getByRole('dialog', { name: /^Colour picker: / });
  const field = picker.getByLabel('Hex', { exact: true });
  await field.fill(hex);
  await field.press('Enter');
  await field.press('Escape');
  await expect(picker).toHaveCount(0);
}
