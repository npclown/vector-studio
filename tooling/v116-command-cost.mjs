import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import os from 'node:os';
import { performance } from 'node:perf_hooks';
import process from 'node:process';
import { createCounterIdSource, createEditor } from '@vector-studio/editor-core';

// V-116: what one document command costs as a page grows, in the built `editor-core` alone (no
// renderer, no browser). A page of N rectangles is loaded as data; each repetition times a run
// of one command and keeps the mean per command. Usage, after `pnpm build`:
//   node tooling/v116-command-cost.mjs [--sizes 500,2000,8000] [--commands 300]
//     [--repetitions 5] [--output <new file>.json]
// Prints one JSON document; `--output` also writes it and refuses to replace a file.
const option = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? fallback : process.argv[at + 1];
};
const sizes = option('sizes', '500,2000,8000').split(',').map(Number);
const commands = Number(option('commands', '300'));
const repetitions = Number(option('repetitions', '5'));
const output = option('output', null);
const frame = { x: 10, y: 20, width: 30, height: 40 };

function ok(editor, command) {
  const result = editor.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code}`);
  return result;
}

function page(count) {
  const editor = createEditor({ ids: createCounterIdSource('n') });
  const first = ok(editor, { type: 'createRectangle', frame, name: 'Item' }).ids[0];
  const { document, activePage } = editor.getSnapshot();
  const source = document.nodes[first];
  const ids = Array.from({ length: count }, (_, index) => `copy-${index}`);
  ok(editor, {
    type: 'loadDocument',
    document: {
      ...document,
      pages: document.pages.map((entry) =>
        entry.id === activePage ? { ...entry, children: ids } : entry,
      ),
      nodes: Object.fromEntries(ids.map((id) => [id, { ...source, id }])),
    },
  });
  return { editor, ids };
}

// Each returns the command of step `index`; every one changes the document.
const scenarios = {
  'move-one-layer': (ids, index) => ({
    type: 'setFrames',
    frames: [{ id: ids[5], frame: { ...frame, x: 11 + (index % 1000) * 0.5 + (index % 2) } }],
  }),
  'style-one-layer': (ids, index) => ({
    type: 'setStyle',
    ids: [ids[index % ids.length]],
    // Each visit of a layer flips its opacity, also when the count is even.
    style: { opacity: 0.25 + ((index + Math.floor(index / ids.length)) % 2) * 0.5 },
  }),
};

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const rows = [];
for (const count of sizes) {
  for (const [scenario, commandAt] of Object.entries(scenarios)) {
    const { editor, ids } = page(count);
    let step = 0;
    // One untimed run first, so the timed ones run compiled code.
    for (let index = 0; index < commands; index += 1) ok(editor, commandAt(ids, (step += 1)));
    const msPerCommand = [];
    for (let repetition = 0; repetition < repetitions; repetition += 1) {
      const start = performance.now();
      for (let index = 0; index < commands; index += 1) ok(editor, commandAt(ids, (step += 1)));
      msPerCommand.push((performance.now() - start) / commands);
    }
    rows.push({
      scenario,
      layers: count,
      msPerCommand,
      median: median(msPerCommand),
      min: Math.min(...msPerCommand),
      max: Math.max(...msPerCommand),
    });
  }
}

const git = (...args) => {
  try {
    return execFileSync('git', args, { encoding: 'utf8' }).trim();
  } catch {
    return 'unavailable';
  }
};
const record = {
  schemaVersion: 1,
  scenario: 'v116-command-cost/v1',
  configuration: { sizes, commands, repetitions, warmUpCommands: commands, frame },
  metric: 'mean wall time of one `execute` over a run, ms (performance.now)',
  commit: git('rev-parse', 'HEAD'),
  dirty: git('status', '--porcelain') !== '',
  observedAt: new Date().toISOString(),
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  machine: {
    host: os.hostname(),
    os: `${os.type()} ${os.release()}`,
    cpu: os.cpus()[0]?.model ?? 'unavailable',
    logicalCores: os.cpus().length,
    memoryBytes: os.totalmem(),
  },
  node: process.version,
  build: 'tsc output of packages/editor-core (dist)',
  rows,
};
const text = `${JSON.stringify(record, null, 2)}\n`;
if (output !== null) writeFileSync(output, text, { flag: 'wx' });
process.stdout.write(text);
