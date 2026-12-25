import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

// V-122 unit U1: what one edit of a source and one gesture update cost with 100 instances on the
// page, in the built `editor-core` alone (no renderer, no browser). An observation, no claim.
// `nested` is 100 instances of the card of tests/fixtures/v122/three-levels.json (a card holds a
// button, which holds two icons), and edits the icon; `flat` is 100 instances of the icon. The
// model refuses a nested document until unit U3, so the script calls the edit functions on it
// directly, with one expansion cache as the editor has. Usage, after `pnpm build`:
//   node tooling/v122-nested-cost.mjs [--dist <editor-core/dist>] [--only flat]
// Prints one JSON document.
const option = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? fallback : process.argv[at + 1];
};
const root = path.resolve(import.meta.dirname, '..');
const dist = path.resolve(option('dist', path.join(root, 'packages/editor-core/dist')));
const load = (file) => import(pathToFileURL(path.join(dist, file)).href);
const { applyEdit } = await load('edits.js');
const { ExpansionCache } = await load('expansion.js');
const fixture = JSON.parse(
  readFileSync(path.join(root, 'tests/fixtures/v122/three-levels.json'), 'utf8'),
);
const INSTANCES = 100;
const RUNS = 5;
const EDITS = 100;

/** The fixture's sources and 100 instances of `symbol`, every other one twice the size. */
function page(symbol) {
  const { width, height } = fixture.nodes[symbol].frame;
  const sources = ['icon', 'button', 'card'];
  const nodes = Object.fromEntries(
    Object.entries(fixture.nodes).filter(
      ([, node]) => node.parent !== 'page-1' || sources.includes(node.id),
    ),
  );
  if (symbol === 'icon') {
    for (const id of Object.keys(nodes)) if (!id.startsWith('icon')) delete nodes[id];
  }
  const tops = sources.filter((id) => Object.hasOwn(nodes, id));
  for (let index = 0; index < INSTANCES; index += 1) {
    const id = `i-${index}`;
    const scale = 1 + (index % 2);
    const frame = { x: index * 500, y: 500, width: width * scale, height: height * scale };
    nodes[id] = { ...fixture.nodes.equal, id, name: id, symbol, frame };
    tops.push(id);
  }
  return { ...fixture, pages: [{ ...fixture.pages[0], children: tops }], nodes };
}

const context = { ids: () => 'new', activePage: 'page-1' };
const move = (x) => ({
  type: 'setFrames',
  frames: [{ id: 'icon-dot', frame: { x, y: 4, width: 10, height: 6 } }],
});
const scenarios = {
  'source-edit': { command: (step) => move(2 + (step % 7)), gesture: false },
  'gesture-update': { command: (step) => move(2 + (step % 7)), gesture: true },
  'instance-move': {
    command: (step, document) => ({
      type: 'setFrames',
      frames: [{ id: 'i-0', frame: { ...document.nodes['i-0'].frame, x: 1 + (step % 7) } }],
    }),
    gesture: false,
  },
};

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const rows = [];
for (const [name, symbol] of [
  ['flat', 'icon'],
  ['nested', 'card'],
]) {
  if (option('only', name) !== name) continue;
  for (const [scenario, { command, gesture }] of Object.entries(scenarios)) {
    const base = page(symbol);
    const expansions = new ExpansionCache();
    let document = base;
    let step = 0;
    const run = () => {
      for (let index = 0; index < EDITS; index += 1) {
        const options = gesture ? { refit: false, resizeBase: base } : {};
        const result = applyEdit(document, command((step += 1), document), {
          ...context,
          ...options,
          expansions,
        });
        if (!result.ok) throw new Error(`${scenario}: ${result.code} at ${result.path}`);
        document = result.document;
      }
    };
    run(); // Untimed, so the timed runs use compiled code.
    const msPerEdit = [];
    for (let index = 0; index < RUNS; index += 1) {
      const start = performance.now();
      run();
      msPerEdit.push((performance.now() - start) / EDITS);
    }
    const count = expansions.count(document, symbol);
    rows.push({
      page: name,
      scenario,
      sceneNodes: INSTANCES * count,
      median: median(msPerEdit),
      msPerEdit,
    });
  }
}
console.log(
  JSON.stringify(
    { node: process.version, cpu: os.cpus()[0]?.model, instances: INSTANCES, edits: EDITS, rows },
    null,
    2,
  ),
);
