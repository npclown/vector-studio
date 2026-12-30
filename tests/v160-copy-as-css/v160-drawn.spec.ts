import { paintOrder, type Command, type Editor } from '@vector-studio/editor-core';
import type { NodeV8 } from '@vector-studio/model';
import { expect, test, type Page } from '@playwright/test';
import {
  box,
  documentOf,
  drawnCases,
  IMAGES,
  laidOutCases,
  otherLayers,
  PICTURE,
  run,
  text,
  type Nodes,
} from '../support/v160-layers.js';
import { randomHolder } from '../support/v169-holders.js';

// V-160 contract (docs/plans/viz-v160-copy-as-css-contract.md): elements with the rules of "Copy
// as CSS" against the studio's own exported picture (V160-A4) and its own layout (V160-A5). The
// elements stand in a second page, nested as the layers are. No test here uses the clipboard.

/** Every property the query writes. */
const PROPERTIES = `
  -webkit-background-clip -webkit-box-orient -webkit-line-clamp align-content align-items
  align-self backdrop-filter background background-blend-mode background-clip
  background-origin border-color border-radius border-style border-width box-shadow box-sizing clip-path color
  display filter flex flex-direction flex-shrink
  flex-wrap font-family font-size font-style font-weight
  gap height isolation justify-content left
  letter-spacing line-height margin max-height max-width
  min-height min-width mix-blend-mode opacity outline
  outline-offset overflow overflow-wrap padding position
  text-align text-decoration text-transform top transform
  white-space width word-break z-index
`
  .trim()
  .split(/\s+/u);

type Hook = Readonly<{ editor: Editor }>;

async function studio(page: Page): Promise<void> {
  await page.goto('/?test=1&layout=studio');
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.getByTestId('export-panel')).toBeVisible();
}

async function ok(page: Page, command: Command): Promise<void> {
  const code = await page.evaluate((text: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = editor.execute(JSON.parse(text) as Command);
    return value.ok ? '' : `${value.code} ${JSON.stringify(value)}`;
  }, JSON.stringify(command));
  expect(code, command.type).toBe('');
}

/** What the page has of `ids`: the text, the frames in page space and the bounds of the first. */
async function readCss(page: Page, ids: readonly string[]) {
  return page.evaluate((list) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const css = editor.query({ type: 'exportCss', ids: list })!;
    const { nodes } = editor.getSnapshot().document;
    const at = (id: string): { x: number; y: number } => {
      const node = nodes[id];
      if (node === undefined) return { x: 0, y: 0 };
      const parent = at(node.parent);
      return { x: parent.x + node.frame.x, y: parent.y + node.frame.y };
    };
    return {
      ...css,
      bounds: editor.query({ type: 'exportScene', ids: [list[0]!] })?.bounds ?? null,
      frames: Object.fromEntries(list.map((id) => [id, { ...nodes[id]!.frame, ...at(id) }])),
    };
  }, ids);
}

/** Elements for the layers of `nodes`, nested as they are, each with the class of its name. */
function markup(nodes: Nodes, ids: readonly string[]): string {
  const inside = new Set(ids.flatMap((id) => nodes[id]!.children ?? []));
  const element = (id: string): string =>
    `<div class="${id}" id="${id}">${(nodes[id]!.children ?? []).map(element).join('')}</div>`;
  return ids
    .filter((id) => !inside.has(id))
    .map(element)
    .join('');
}

/** A blank page of this origin that answers `image-1.png` with the test's picture. */
async function blank(page: Page): Promise<Page> {
  const other = await page.context().newPage();
  await other.route('**/v160-blank*', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' }),
  );
  await other.route('**/image-1.png', (route) =>
    route.fulfill({ contentType: 'image/png', body: PICTURE.bytes }),
  );
  await other.goto('/v160-blank');
  return other;
}

async function show(other: Page, css: string, body: string): Promise<void> {
  await other.setContent(
    `<!doctype html><style>body{margin:0;background:#fff}</style><style>${css}</style>${body}`,
    { waitUntil: 'load' },
  );
}

async function exportPng(page: Page): Promise<Buffer> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-button').click(),
  ]);
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

/**
 * The greatest difference of a channel between two pictures over white, away from the edges of the
 * first: a pixel is left out when one within 2 px of it differs from a neighbour by more than 24,
 * or when it is within 2 px of the picture's own edge, where an edge of the layer can lie.
 */
async function difference(page: Page, expected: Buffer, actual: Buffer) {
  return page.evaluate(
    async (files) => {
      const read = async (data: string) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext('2d', { willReadFrequently: true })!;
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, canvas.width, canvas.height);
      };
      const [a, b] = [await read(files[0]!), await read(files[1]!)];
      const { width, height } = a;
      if (b.width !== width || b.height !== height) {
        return { most: 255, share: 0, at: `${b.width} × ${b.height}, not ${width} × ${height}` };
      }
      const apart = (p: ImageData, i: number, q: ImageData, j: number) =>
        Math.max(...[0, 1, 2].map((c) => Math.abs(p.data[i * 4 + c]! - q.data[j * 4 + c]!)));
      const edge = new Uint8Array(width * height);
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const i = y * width + x;
          if (
            (x + 1 < width && apart(a, i, a, i + 1) > 24) ||
            (y + 1 < height && apart(a, i, a, i + width) > 24)
          ) {
            for (let v = Math.max(0, y - 2); v <= Math.min(height - 1, y + 3); v += 1) {
              for (let u = Math.max(0, x - 2); u <= Math.min(width - 1, x + 3); u += 1) {
                edge[v * width + u] = 1;
              }
            }
          }
        }
      }
      let most = 0;
      let at = '';
      let compared = 0;
      for (let i = 0; i < edge.length; i += 1) {
        const [x, y] = [i % width, Math.floor(i / width)];
        if (edge[i] === 1 || Math.min(x, y, width - 1 - x, height - 1 - y) < 2) continue;
        compared += 1;
        const found = apart(a, i, b, i);
        if (found > most) {
          most = found;
          const pixel = (p: ImageData) => [...p.data.subarray(i * 4, i * 4 + 3)].join();
          at = `${i % width},${Math.floor(i / width)}: ${pixel(a)} and ${pixel(b)}`;
        }
      }
      return { most, share: compared / edge.length, at };
    },
    [expected.toString('base64'), actual.toString('base64')],
  );
}

test('V160-A3 the parser of the browser keeps every rule and declaration', async ({ page }) => {
  test.setTimeout(120_000);
  await studio(page);
  const other = otherLayers();
  const cases = [
    ...drawnCases().map(({ nodes }) => ({ nodes, more: IMAGES })),
    ...laidOutCases().map(({ nodes }) => ({ nodes, more: {} })),
    { nodes: other.nodes, more: other.more },
  ];
  const properties = new Set<string>();
  for (const { nodes, more } of cases) {
    await ok(page, { type: 'loadDocument', document: documentOf(nodes, more) });
    const { text } = await readCss(page, Object.keys(nodes));
    const found = await page.evaluate((css: string) => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      const written = css.split('\n').flatMap((line) => {
        const [, property, value] = /^ {2}([a-z-]+): (.*);$/u.exec(line) ?? [];
        return property === undefined ? [] : [{ property, value: value! }];
      });
      const refused = written.filter(({ property, value }) => {
        // A browser takes any value with a variable: judged is the one behind it.
        const plain = value.replace(/var\(--[^,()\s]+, ((?:[^()]|\([^()]*\))*)\)/gu, '$1');
        const probe = document.createElement('i').style;
        probe.setProperty(property, plain);
        return plain.includes('var(') || probe.length === 0;
      });
      return {
        properties: written.map(({ property }) => property),
        refused,
        read: [...sheet.cssRules].map((rule) => (rule as CSSStyleRule).selectorText),
        written: css.match(/^\..*(?= \{$)/gmu),
      };
    }, text);
    expect(found.refused).toEqual([]);
    expect(found.read).toEqual(found.written);
    expect(found.read).toHaveLength(Object.keys(nodes).length);
    for (const property of found.properties) properties.add(property);
  }
  // Every property the query can write was among them.
  expect([...properties].sort()).toEqual(PROPERTIES);
});

test('V160-A4 an element with the copied rule looks like the exported layer', async ({ page }) => {
  test.setTimeout(240_000);
  await studio(page);
  await page.getByLabel('Export format').selectOption('png');
  const other = await blank(page);
  const failures: string[] = [];
  for (const { name, nodes, ids, within } of drawnCases()) {
    await ok(page, { type: 'loadDocument', document: documentOf(nodes, IMAGES) });
    await ok(page, { type: 'setSelection', ids: [ids[0]!] });
    const { text, bounds } = await readCss(page, ids);
    // A layer on the page has no place of its own: a line's box is put by its middle.
    const { frame, points } = nodes[ids[0]!] as unknown as {
      frame: { x: number; y: number; width: number; height: number };
      points?: unknown;
    };
    const middle = `left:${frame.x - bounds!.x + frame.width / 2}px;top:${frame.y - bounds!.y + frame.height / 2}px;transform:translate(-50%,-50%)`;
    const corner = `left:${frame.x - bounds!.x}px;top:${frame.y - bounds!.y}px`;
    await show(
      other,
      text,
      `<div style="position:absolute;${points === undefined ? corner : middle}">${markup(nodes, ids)}</div>`,
    );
    const actual = await other.screenshot({
      clip: { x: 0, y: 0, width: bounds!.width, height: bounds!.height },
    });
    const { most, share, at } = await difference(page, await exportPng(page), actual);
    if (most > within) failures.push(`${name}: ${most} at ${at}\n${text}`);
    if (share < 0.3) failures.push(`${name}: only ${share} of the pixels compared`);
  }
  expect(failures.join('\n')).toBe('');
});

test('V160-A5 elements with the copied rules lie where the layers lie', async ({ page }) => {
  test.setTimeout(120_000);
  await studio(page);
  const other = await blank(page);
  const failures: string[] = [];
  for (const { name, nodes, layouts } of laidOutCases()) {
    await ok(page, { type: 'loadDocument', document: documentOf(nodes) });
    // A loaded document keeps its stored places; a changed gap lays the frame out.
    for (const [id, gap] of Object.entries(layouts)) {
      await ok(page, { type: 'setLayout', ids: [id], autoLayout: { gap: gap + 1 } });
      await ok(page, { type: 'setLayout', ids: [id], autoLayout: { gap } });
    }
    const ids = Object.keys(nodes);
    const { text, frames } = await readCss(page, ids);
    const { x, y } = frames.root!;
    await show(
      other,
      text,
      `<div style="position:absolute;left:${x}px;top:${y}px">${markup(nodes, ids)}</div>`,
    );
    const boxes = await other.evaluate(
      (list) =>
        Object.fromEntries(
          list.map((id) => {
            const { left, top, width, height } = document
              .getElementById(id)!
              .getBoundingClientRect();
            return [id, { x: left, y: top, width, height }];
          }),
        ),
      ids,
    );
    for (const id of ids) {
      // A line's box is as high as its stroke; its middle lies on the line.
      const thick = nodes[id]!.type === 'line' ? 4 : 0;
      const wanted = frames[id]!;
      const found = boxes[id]!;
      const off = [
        found.x - wanted.x,
        found.y + thick / 2 - wanted.y,
        found.width - wanted.width,
        found.height - thick - wanted.height,
      ];
      if (off.some((value) => Math.abs(value) > 0.5)) {
        failures.push(`${name} ${id}: ${JSON.stringify({ wanted, found })}\n${text}`);
      }
    }
    if (nodes.t !== undefined) {
      const over = await other.evaluate(() => {
        const { left, top, width, height } = document.getElementById('t')!.getBoundingClientRect();
        return document.elementFromPoint(left + width / 2, top + height / 2)?.id;
      });
      expect(over, 'the text is over the absolute child').toBe('t');
    }
  }
  expect(failures.join('\n')).toBe('');
});

/** The IDs of holder `root` of `nodes` and of all in it, each holder before what it holds. */
const within = (nodes: Nodes, root: string): string[] => [
  root,
  ...(nodes[root]!.children ?? []).flatMap((id) => within(nodes, id)),
];

test('V169-A08 random holders with the copied rules lie and stack as in the editor', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await studio(page);
  const other = await blank(page);
  const holders = Array.from({ length: 400 }, (_, seed) => randomHolder(seed + 1));
  const nodes = Object.assign({}, ...holders.map((holder) => holder.nodes)) as Nodes;
  await ok(page, { type: 'loadDocument', document: documentOf(nodes) });
  // The innermost first: a loaded document keeps its stored places, a changed gap lays out.
  const inner = holders
    .flatMap(({ root }) => within(nodes, root).reverse())
    .filter((id) => nodes[id]!.type === 'frame');
  const copied = await page.evaluate(
    ({ list, roots }) => {
      const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
      for (const id of list) {
        const { gap } = (editor.getSnapshot().document.nodes[id] as { autoLayout: { gap: number } })
          .autoLayout;
        for (const value of [gap + 1, gap]) {
          const done = editor.execute({
            type: 'setLayout',
            ids: [id],
            autoLayout: { gap: value },
          });
          if (!done.ok) throw new Error(`${id}: ${done.code}`);
        }
      }
      const placed = editor.getSnapshot().document.nodes;
      return roots.map((ids) => ({
        ...editor.query({ type: 'exportCss', ids })!,
        // In the space of the root.
        frames: Object.fromEntries(
          ids.map((id) => {
            let { x, y } = placed[id]!.frame;
            const { width, height } = placed[id]!.frame;
            if (id === ids[0]) [x, y] = [0, 0];
            for (let up = placed[id]!.parent; id !== ids[0] && up !== ids[0];) {
              x += placed[up]!.frame.x;
              y += placed[up]!.frame.y;
              up = placed[up]!.parent;
            }
            return [id, { x, y, width, height }];
          }),
        ),
      }));
    },
    { list: inner, roots: holders.map(({ root }) => within(nodes, root)) },
  );
  // A note says what a page does otherwise, so the places are compared without one.
  const compared = holders
    .map(({ root }, i) => ({ root, ids: within(nodes, root), ...copied[i]! }))
    .filter(({ notes }) => notes === 0);
  const layoutOf = (id: string) =>
    (nodes[id] as { autoLayout?: Record<string, unknown> }).autoLayout;
  const has = (check: (own: Record<string, unknown>) => boolean) =>
    compared.filter(({ ids }) => ids.some((id) => check(layoutOf(id) ?? {}))).length;
  expect(compared.length).toBeGreaterThanOrEqual(200);
  const settings = [
    (own: Record<string, unknown>) => own.counterAlign === 'baseline',
    (own: Record<string, unknown>) => own.strokesInLayout === true,
    (own: Record<string, unknown>) => own.firstOnTop === true,
  ];
  settings.forEach((one, i) => {
    const others = settings.filter((_, k) => k !== i);
    expect(has(one)).toBeGreaterThanOrEqual(40);
    expect(has((own) => one(own) && !others.some((check) => check(own)))).toBeGreaterThanOrEqual(
      40,
    );
  });

  const css = compared.map(({ text: rules }) => rules).join('\n');
  const body = compared
    .map(
      ({ root, ids }, i) =>
        `<div style="position:absolute;left:0;top:${i * 400}px">${markup(nodes, ids)}</div><!--${root}-->`,
    )
    .join('');
  await show(other, css, body);
  const read = () =>
    other.evaluate(
      (groups) =>
        groups.map((ids) => {
          const at = document.getElementById(ids[0]!)!.getBoundingClientRect();
          return ids.map((id) => {
            const element = document.getElementById(id)!;
            const { left, top, width, height } = element.getBoundingClientRect();
            const hidden = element.offsetParent === null;
            return hidden ? null : { x: left - at.left, y: top - at.top, width, height };
          });
        }),
      compared.map(({ ids }) => ids),
    );
  const failures: string[] = [];
  const found = await read();
  compared.forEach(({ ids, frames, text: rules }, i) => {
    ids.forEach((id, k) => {
      const wanted = frames[id]!;
      const lies = found[i]![k];
      if (lies === null || lies === undefined) return;
      const off = (['x', 'y', 'width', 'height'] as const).map((key) => lies[key] - wanted[key]);
      if (off.some((value) => Math.abs(value) > 0.5)) {
        failures.push(`${id}: ${JSON.stringify({ wanted, lies })}\n${rules}`);
      }
    });
  });
  expect(failures.slice(0, 3).join('\n'), `${failures.length} off`).toBe('');

  // Drawn over each other by the test, siblings meet the pointer in the editor's paint order.
  await other.addStyleTag({
    content: compared
      .flatMap(({ ids }) => ids.slice(1))
      .map((id) => `.${id} { margin: -9px !important }`)
      .join('\n'),
  });
  const orders = compared.flatMap(({ ids }) =>
    ids.flatMap((id) => {
      const node = nodes[id] as unknown as NodeV8;
      return nodes[id]!.children === undefined
        ? []
        : [paintOrder(node, (child) => nodes[child] as unknown as NodeV8)];
    }),
  );
  const stacked = await other.evaluate((lists) => {
    const wrong: string[] = [];
    let pairs = 0;
    for (const order of lists) {
      const elements = order
        .map((id) => document.getElementById(id)!)
        .filter((element) => element.offsetParent !== null);
      elements.forEach((over, i) => {
        for (const under of elements.slice(0, i)) {
          over.scrollIntoView();
          const [a, b] = [over.getBoundingClientRect(), under.getBoundingClientRect()];
          const [left, right] = [Math.max(a.left, b.left), Math.min(a.right, b.right)];
          const [top, bottom] = [Math.max(a.top, b.top), Math.min(a.bottom, b.bottom)];
          if (right - left < 2 || bottom - top < 2) continue;
          const hit = document.elementsFromPoint((left + right) / 2, (top + bottom) / 2);
          // A clipping holder can hide the place where they meet.
          if (!hit.includes(over) || !hit.includes(under)) continue;
          pairs += 1;
          if (hit.indexOf(over) > hit.indexOf(under)) wrong.push(`${under.id} over ${over.id}`);
        }
      });
    }
    return { wrong, pairs };
  }, orders);
  expect(stacked.wrong).toEqual([]);
  expect(stacked.pairs).toBeGreaterThan(200);
});

test('V161-A14 a justified text has its words where the editor has them', async ({ page }) => {
  await studio(page);
  const other = await blank(page);
  const words =
    'The quick brown fox jumps over the lazy dog while a slow cat sleeps in the warm sun';
  const nodes = {
    t: text(box(20, 30, 230, 160), [run(words, { family: 'Arial', size: 20 })], {
      align: 'justify',
    }),
  };
  await ok(page, { type: 'loadDocument', document: documentOf(nodes) });
  const { text: css } = await readCss(page, ['t']);
  const { lines, clusters } = await page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    return editor.query({ type: 'textLayout', id: 't' })!;
  });
  expect(lines).toHaveLength(4);
  const starts = [...words.matchAll(/\S+/gu)].map(({ index, 0: word }) => [
    index,
    index + word.length,
  ]);
  const wanted = starts.map(([start]) => {
    const { x, line } = clusters.find((cluster) => cluster.start === start)!;
    return { x, line };
  });
  await show(other, css, `<div class="t" id="t">${words}</div>`);
  const found = await other.evaluate((ranges) => {
    const element = document.getElementById('t')!;
    const { left } = element.getBoundingClientRect();
    return ranges.map(([start, end]) => {
      const range = document.createRange();
      range.setStart(element.firstChild!, start!);
      range.setEnd(element.firstChild!, end!);
      const rect = range.getBoundingClientRect();
      return { x: rect.left - left, top: rect.top };
    });
  }, starts);
  const tops = [...new Set(found.map(({ top }) => top))];
  found.forEach(({ x, top }, k) => {
    expect(tops.indexOf(top), `line of word ${k}`).toBe(wanted[k]!.line);
    expect(Math.abs(x - wanted[k]!.x), `word ${k}`).toBeLessThanOrEqual(1);
  });
});

test('V161-A14 a line height in px has its lines where the editor has them', async ({ page }) => {
  await studio(page);
  const other = await blank(page);
  const words =
    'The quick brown fox jumps over the lazy dog while a slow cat sleeps in the warm sun';
  const nodes = {
    t: text(box(20, 30, 230, 200), [run(words, { family: 'Arial', size: 20 })], {
      lineHeightPx: 37,
    }),
  };
  await ok(page, { type: 'loadDocument', document: documentOf(nodes) });
  const { text: css } = await readCss(page, ['t']);
  const lines = await page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const layout = editor.query({ type: 'textLayout', id: 't' })!;
    return layout.lines.map(({ start, top, height }) => ({ start, middle: top + height / 2 }));
  });
  expect(lines.length).toBeGreaterThan(3);
  await show(other, css, `<div class="t" id="t">${words}</div>`);
  const found = await other.evaluate(
    (starts) => {
      const element = document.getElementById('t')!;
      const { top } = element.getBoundingClientRect();
      return starts.map((start) => {
        const range = document.createRange();
        range.setStart(element.firstChild!, start);
        range.setEnd(element.firstChild!, start + 1);
        // The box of the characters stands around the middle of their line.
        const rect = range.getBoundingClientRect();
        return (rect.top + rect.bottom) / 2 - top;
      });
    },
    lines.map(({ start }) => start),
  );
  found.forEach((middle, k) => {
    expect(Math.abs(middle - lines[k]!.middle), `line ${k}`).toBeLessThanOrEqual(1);
  });
});
