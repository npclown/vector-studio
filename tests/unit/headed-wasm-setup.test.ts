import type { FullConfig } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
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

  test('every config that starts next-host and opens headed browsers uses it', () => {
    const configs = readdirSync('.')
      .filter((name) => /^playwright\..*\.ts$/u.test(name))
      .map((name) => [name, readFileSync(name, 'utf8')] as const)
      .filter(([, text]) => text.includes('next start') && text.includes('headless: false'));
    expect(configs.length).toBeGreaterThan(30);
    const without = configs.filter(
      ([, text]) => !/globalSetup: .*'\.\/tests\/support\/headed-wasm-setup\.ts'/u.test(text),
    );
    expect(without.map(([name]) => name)).toEqual([]);
  });
});
