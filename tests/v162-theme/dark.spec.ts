import { expect, test, type Page } from '@playwright/test';
import { contrast, over, rgbaOf, type Rgba } from '../support/v162-colours.js';
import {
  BOX,
  content,
  enter,
  ok,
  open,
  rectangle,
  refuseNext,
  rest,
  select,
  settled,
  SURFACES,
  type Surface,
} from './surfaces.js';

// V-162 contract (docs/plans/viz-v162-korean-ui-dark-theme-contract.md), V162-A06: on the screen of the
// dark studio every text reads on what lies behind it, and no background is a light one. Runs in
// playwright.v162-theme.config.ts.

/** What one element paints, from the page's root down to the text's own element. */
type Painted = Readonly<{
  name: string;
  text: string;
  colour: string;
  disabled: boolean;
  layers: readonly Readonly<{ background: string; opacity: number }>[];
}>;

/** Colours that are data (V162-T2) or lie on the page (V162-T5): their backgrounds are not judged. */
const NOT_INTERFACE = [
  '.vs-colour-well *',
  '.vs-colour-swatch',
  '.vs-colour-thumb',
  '[data-testid$="-swatches"] *',
].join(', ');

/** The texts of `scope`, with what lies behind each, and the backgrounds of its elements. */
const readScreen = (page: Page, scope: string) =>
  page.locator(scope).evaluateAll((roots, notInterface) => {
    const texts: Painted[] = [];
    const backgrounds: { name: string; colour: string }[] = [];
    const nameOf = (element: Element) => {
      const near = element.closest('[data-testid]');
      const own = `${element.localName}.${element.getAttribute('class') ?? ''}`;
      return near === element
        ? near.getAttribute('data-testid')!
        : `${near?.getAttribute('data-testid') ?? ''} ${own}`;
    };
    const elements = new Set(roots.flatMap((root) => [root, ...root.querySelectorAll('*')]));
    for (const element of elements) {
      if (element.closest('style, option, .vs-artboard-labels') !== null) continue;
      if (!element.checkVisibility({ visibilityProperty: true })) continue;
      const style = getComputedStyle(element);
      if (!element.matches(notInterface)) {
        backgrounds.push({ name: nameOf(element), colour: style.backgroundColor });
      }
      let text = [...element.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.nodeValue ?? '')
        .join('')
        .trim();
      let colour = element instanceof SVGElement ? style.fill : style.color;
      if (element instanceof HTMLSelectElement) {
        text = element.selectedOptions[0]?.textContent ?? '';
      } else if (element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement) {
        const box = ['checkbox', 'radio', 'range', 'color', 'file'].includes(element.type);
        text = box ? '' : element.value;
        if (!box && text === '' && element.placeholder !== '') {
          text = element.placeholder;
          colour = getComputedStyle(element, '::placeholder').color;
        }
      }
      if (text === '') continue;
      const layers: { background: string; opacity: number }[] = [];
      for (let at: Element | null = element; at !== null; at = at.parentElement) {
        const { backgroundColor, opacity } = getComputedStyle(at);
        layers.unshift({ background: backgroundColor, opacity: Number(opacity) });
      }
      // The buttons of a layer row show on hover or focus only.
      if (layers.some(({ opacity }) => opacity === 0)) continue;
      const disabled = element.closest(':disabled, [aria-disabled="true"]') !== null;
      texts.push({ name: nameOf(element), text: text.slice(0, 40), colour, disabled, layers });
    }
    return { texts, backgrounds };
  }, NOT_INTERFACE);

/** The colour at a point of the last layer, with the text or without it, over `below`. */
function painted({ layers, colour }: Painted, withText: boolean, below: Rgba, at = 0): Rgba {
  const layer = layers[at]!;
  const back = over(rgbaOf(layer.background), below);
  const inside =
    at + 1 < layers.length
      ? painted({ layers, colour } as Painted, withText, back, at + 1)
      : withText
        ? over(rgbaOf(colour), back)
        : back;
  return over(inside, below, layer.opacity);
}

const WHITE: Rgba = [255, 255, 255, 1];
/** The light values of `--vs-bg`, `--vs-hover` and `--vs-accent-soft`. */
const LIGHT = ['#ffffff', '#f0f0f0', '#e5f4ff'].map((colour) => rgbaOf(colour).join());

/** What is wrong with the colours of `scope`, and how many texts were read. */
async function faults(page: Page, scope: string) {
  await settled(page);
  const { texts, backgrounds } = await readScreen(page, scope);
  const found = new Set<string>();
  for (const text of texts) {
    const ratio = contrast(painted(text, true, WHITE), painted(text, false, WHITE));
    const least = text.disabled ? 2 : 4.5;
    if (ratio < least) found.add(`${text.name} "${text.text}": ${ratio.toFixed(2)} < ${least}`);
  }
  for (const { name, colour } of backgrounds) {
    if (LIGHT.includes(rgbaOf(colour).join())) found.add(`${name}: background ${colour}`);
  }
  return { count: texts.length, found: [...found] };
}

/** The surfaces that only the dark check reads. */
const MORE: Readonly<Record<string, Surface>> = {
  'the Preferences dialog': async (page) => {
    await page.getByTestId('studio-preferences').click();
    await expect(page.getByTestId('theme-fixed')).toBeVisible();
    return '.vs-dialog[open]';
  },
  'hidden and locked layers': async (page) => {
    const { rect, frame, polygon } = await content(page);
    const [inner] = await ok(page, { type: 'createRectangle', frame: BOX, parent: frame });
    await ok(page, { type: 'setNodeProps', id: rect, props: { visible: false } });
    await ok(page, { type: 'setNodeProps', id: frame, props: { visible: false } });
    await ok(page, { type: 'setNodeProps', id: polygon, props: { locked: true } });
    await page.getByTestId(`layer-toggle-${frame}`).click();
    await select(page, [inner!]);
    // One hidden row selected, one hovered, one at rest.
    await expect(page.getByTestId(`layer-name-${inner!}`)).toBeVisible();
    await page.getByTestId(`layer-name-${rect}`).hover();
    return '.vs-left';
  },
  'a text with a link': async (page) => {
    await select(page, [(await content(page)).text]);
    // V163: an icon button, which the reading of the texts passes by. It has its neighbours' colours.
    const button = page.getByTestId('text-link-button');
    const colours = (target: typeof button) =>
      target.evaluate((element) => {
        const { color, backgroundColor } = getComputedStyle(element);
        return {
          color,
          backgroundColor,
          stroke: getComputedStyle(element.firstElementChild!).stroke,
        };
      });
    expect(await colours(button)).toEqual(await colours(page.getByTestId('text-numbered-list')));
    await button.click();
    await enter(page, 'Link', 'https://example.com');
    await expect(page.getByTestId('text-link-open')).toBeVisible();
    return '.vs-right';
  },
  'a found command and a disabled one': async (page) => {
    await page.getByTestId('commands').click();
    await page.getByTestId('command-search').getByRole('combobox').fill('group');
    await expect(page.getByRole('option', { disabled: true }).first()).toBeVisible();
    return '.vs-dialog[open]';
  },
  'an instance, the Components section and a notice': async (page) => {
    const { rect } = await content(page);
    const [symbol] = await ok(page, { type: 'createSymbol', ids: [rect] });
    await ok(page, { type: 'setOutlineView', enabled: true });
    await expect(page.locator('.vs-components')).toBeVisible();
    const [instance] = await ok(page, { type: 'createInstance', symbol: symbol! });
    await select(page, [instance!]);
    await refuseNext(page, ['ungroup', 'deleteNodes']);
    await page.getByTestId('delete').click();
    await expect(page.getByTestId('toolbar-refusal')).toBeVisible();
    return '.vs-studio';
  },
  'a refusal of the menu of the canvas': async (page) => {
    await content(page);
    await refuseNext(page, ['deleteNodes']);
    // The polygon's middle; the click picks it.
    await page.locator('.vs-canvas canvas').click({ button: 'right', position: { x: 300, y: 80 } });
    await page.getByTestId('context-menu').getByRole('menuitem', { name: 'Delete' }).click();
    const refusal = page.getByTestId('context-refusal');
    await expect(refusal).toBeVisible();
    // It lies on the page, whose colour a person chooses, so what is behind it does not count.
    await expect(refusal).toHaveCSS('background-color', 'rgb(31, 31, 31)');
    return '.vs-canvas';
  },
  'a selected component': async (page) => {
    const { rect } = await content(page);
    const [symbol] = await ok(page, { type: 'createSymbol', ids: [rect] });
    await select(page, [symbol!]);
    return '.vs-right';
  },
  'a layer being renamed': async (page) => {
    const { rect } = await content(page);
    await page.getByTestId(`layer-name-${rect}`).dblclick();
    await expect(page.getByRole('textbox', { name: 'layer name' })).toBeVisible();
    return '.vs-left';
  },
  'a hovered danger button': async (page, look) => {
    const scope = await SURFACES['the version history']!(page, look);
    await page.locator('.vs-dialog[open] .vs-dialog-danger').hover();
    return scope;
  },
  'a hovered button of the guide': async (page, look) => {
    const scope = await SURFACES['the WebGPU guide']!(page, look);
    await page.getByTestId('webgpu-guide-copy').hover();
    return scope;
  },
  'the Star panel with a refusal, and the path data': async (page, look) => {
    await open(page, `&debug=1${look}`);
    await rectangle(page);
    await page.getByRole('button', { name: 'Create star' }).click();
    await refuseNext(page, ['setNodeProps']);
    const points = page.getByRole('textbox', { name: 'Points', exact: true }).last();
    await points.fill('9');
    await points.press('Enter');
    await expect(page.getByTestId('star-refusal')).toBeVisible();
    return '.vs-right';
  },
};

for (const [name, prepare] of Object.entries({ ...SURFACES, ...MORE })) {
  test(`V162-A06 the dark colours of ${name}`, async ({ page }) => {
    await open(page, '&theme=dark');
    await rest(page);
    const scope = await prepare(page, '&theme=dark');
    const { count, found } = await faults(page, scope);
    expect(count, 'texts read').toBeGreaterThan(0);
    expect(found).toEqual([]);
  });
}

test('V162-A06 the check finds the faults of the light studio', async ({ page }) => {
  await open(page);
  await content(page);
  const { found } = await faults(page, '.vs-studio');
  expect(found).toContainEqual(expect.stringContaining('background rgb(255, 255, 255)'));
  expect(found).toContainEqual(expect.stringContaining('< 4.5'));
});

test('V162-T5 the dark theme leaves the marks and the labels on the page as they are', async ({
  page,
}) => {
  const read = async (look: string) => {
    await open(page, look);
    const { frame, polygon } = await content(page);
    await select(page, [polygon]);
    const label = page.getByTestId(`artboard-label-${frame}`);
    const colour = () => label.evaluate((element) => getComputedStyle(element).color);
    const atRest = await colour();
    await label.hover();
    const marks = await page.locator('.vs-canvas svg').evaluateAll((drawings) =>
      drawings
        .filter((drawing) => drawing.closest('[data-testid^="ruler-"]') === null)
        .flatMap((drawing) => [...drawing.querySelectorAll('*')])
        .map((mark) => `${getComputedStyle(mark).fill} ${getComputedStyle(mark).stroke}`),
    );
    return { atRest, hovered: await colour(), marks };
  };
  const light = await read('');
  expect(light.atRest).toBe('rgb(115, 115, 115)');
  expect(light.hovered).toBe('rgb(13, 153, 255)');
  expect(light.marks.length).toBeGreaterThan(3);
  expect(await read('&theme=dark')).toEqual(light);
});
