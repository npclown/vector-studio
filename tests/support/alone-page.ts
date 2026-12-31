import path from 'node:path';
import { build, type Rolldown } from 'vite';

const ENTRY = 'virtual:alone';
const FILE = path.resolve('alone.js');

/** The page script of the module `source`, which may import the packages and React. */
export async function bundle(source: string): Promise<string> {
  const result = (await build({
    configFile: false,
    logLevel: 'error',
    root: path.resolve('.'),
    define: { 'process.env.NODE_ENV': '"development"' },
    plugins: [
      {
        name: 'alone',
        resolveId: (id) => (id === ENTRY ? FILE : null),
        load: (id) => (id === FILE ? source : null),
      },
    ],
    build: {
      write: false,
      minify: false,
      rollupOptions: { input: ENTRY, output: { format: 'iife' } },
    },
  })) as Rolldown.RolldownOutput;
  return result.output[0].code;
}
