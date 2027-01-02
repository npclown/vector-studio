import { defineConfig, devices, type Project } from '@playwright/test';
import { headedReporter, headedWorkers } from './tooling/headed-run.mjs';

// V-182 contract (docs/plans/viz-v182-file-previews-contract.md), V182-A6: the pictures in the list
// of files, in headed Chrome and Edge. Needs `pnpm build`. Each test gets a fresh browser context,
// so it starts from an empty IndexedDB. The spec needs no renderer: M8_NEXT_HOST_CHROMIUM names a
// Chromium executable for one headless smoke project.
const viewport = { width: 1280, height: 900 };
const chromium = process.env.M8_NEXT_HOST_CHROMIUM;
const webGpuArguments = ['--enable-unsafe-webgpu'];

const headed: Project[] = [
  {
    name: 'chrome',
    use: {
      ...devices['Desktop Chrome'],
      viewport,
      channel: 'chrome',
      headless: false,
      launchOptions: { args: webGpuArguments },
    },
  },
  {
    name: 'edge',
    use: {
      ...devices['Desktop Edge'],
      viewport,
      channel: 'msedge',
      headless: false,
      launchOptions: { args: webGpuArguments },
    },
  },
];

const smoke: Project[] = [
  {
    name: 'smoke',
    use: {
      ...devices['Desktop Chrome'],
      viewport,
      headless: true,
      launchOptions: {
        executablePath: chromium,
        args: webGpuArguments,
        // Without a UTF-8 locale, Chromium on Linux drops a download name that is not ASCII.
        env: { ...process.env, LC_ALL: 'C.UTF-8' } as Record<string, string>,
      },
    },
  },
];

export default defineConfig({
  testDir: './tests/v182-file-previews',
  outputDir: './test-results/v182-file-previews',
  globalSetup: './tests/support/headed-wasm-setup.ts',
  fullyParallel: false,
  workers: headedWorkers(),
  retries: 0,
  reporter: headedReporter,
  timeout: 90_000,
  use: {
    baseURL: 'http://127.0.0.1:4263',
    trace: 'retain-on-failure',
  },
  projects: chromium === undefined ? headed : smoke,
  webServer: {
    command: 'pnpm --filter @vector-studio/next-host exec next start -H 127.0.0.1 -p 4263',
    url: 'http://127.0.0.1:4263',
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
