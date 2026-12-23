import type { FullConfig, PlaywrightTestConfig } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, test, vi } from 'vitest';
import headedWasmSetup from '../support/headed-wasm-setup.js';

// V-61: headed next-host runs stop before the first browser when the geometry WASM is missing.

const config = (...uses: { headless?: boolean; baseURL?: string }[]) =>
  ({ projects: uses.map((use) => ({ use })) }) as unknown as FullConfig;
const headed = { headless: false, baseURL: 'http://127.0.0.1:4194' };
const answer = (body: BodyInit, status = 200) => {
  const fetch = vi.fn<(url: string) => Promise<Response>>(() =>
    Promise.resolve(new Response(body, { status })),
  );
  vi.stubGlobal('fetch', fetch);
  return fetch;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('headedWasmSetup', () => {
  test('passes when the server has the file, asking once per origin', async () => {
    const fetch = answer(new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]));
    await headedWasmSetup(config(headed, headed));
    expect(fetch.mock.calls).toEqual([['http://127.0.0.1:4194/geometry-kernel.wasm']]);
  });

  test('stops the run when the file is missing or is something else', async () => {
    answer('Geometry kernel WASM not found', 404);
    await expect(headedWasmSetup(config(headed))).rejects.toThrow(/HTTP 404.*pnpm test:geometry/u);
    answer('<!DOCTYPE html>');
    await expect(headedWasmSetup(config(headed))).rejects.toThrow(/not a WASM file/u);
    answer('');
    await expect(headedWasmSetup(config(headed))).rejects.toThrow(/not a WASM file/u);
  });

  test('asks nothing in a headless smoke run', async () => {
    const fetch = answer('', 404);
    await headedWasmSetup(config({ headless: true, baseURL: headed.baseURL }, {}));
    expect(fetch).not.toHaveBeenCalled();
  });

  test('skips a project that loads another server', async () => {
    const fetch = answer(new Uint8Array([0, 0x61, 0x73, 0x6d]));
    const mixed = config(headed, { headless: false, baseURL: 'http://127.0.0.1:4190' });
    Object.assign(mixed.projects[1]!, { metadata: { nextHost: false } });
    await headedWasmSetup(mixed);
    expect(fetch.mock.calls).toEqual([['http://127.0.0.1:4194/geometry-kernel.wasm']]);
  });

  test('every config that opens headed browsers on next-host uses it, for that server alone', async () => {
    // Without their `*_CHROMIUM` variables the configs are headed; some set variables themselves.
    const saved = { ...process.env };
    for (const name of Object.keys(process.env)) {
      if (name.endsWith('_CHROMIUM')) delete process.env[name];
    }
    const checked: string[] = [];
    try {
      for (const name of readdirSync('.')) {
        // Other configs may need variables of their own to load.
        if (!/^playwright\..*\.ts$/u.test(name)) continue;
        if (!readFileSync(name, 'utf8').includes('next start')) continue;
        const url = pathToFileURL(path.resolve(name)).href;
        const loaded = ((await import(url)) as { default: PlaywrightTestConfig }).default;
        const nextHost = [loaded.webServer ?? []]
          .flat()
          .filter((server) => server.command.includes('next start'))
          .map((server) => new URL(server.url!).origin);
        const uses = (loaded.projects ?? [])
          .map((project) => ({ ...project, use: { ...loaded.use, ...project.use } }))
          .filter((project) => project.use.headless === false);
        if (nextHost.length === 0 || uses.length === 0) continue;
        expect([loaded.globalSetup].flat(), name).toContain('./tests/support/headed-wasm-setup.ts');
        const fetch = answer(new Uint8Array([0, 0x61, 0x73, 0x6d]));
        await headedWasmSetup({ projects: uses } as unknown as FullConfig);
        const asked = fetch.mock.calls.map(([wasm]) => new URL(wasm).origin);
        expect(asked, name).toEqual(nextHost);
        checked.push(name);
      }
    } finally {
      process.env = saved;
    }
    expect(checked.length).toBeGreaterThan(30);
  });
});
