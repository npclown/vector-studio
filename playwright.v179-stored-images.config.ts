import { defineConfig, devices, type Project } from '@playwright/test';
import { headedReporter, headedWorkers } from './tooling/headed-run.mjs';

// V-179 contract (docs/plans/viz-v179-stored-images-contract.md), V179-A08 to A10 and A12: the images
// of a file kept apart in the browser, in headed Chrome and Edge. Needs `pnpm build`. Each test gets a
// fresh browser context, so it starts from an empty IndexedDB. The spec needs no renderer:
// M8_NEXT_HOST_CHROMIUM names a Chromium executable for one headless smoke project.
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
  testDir: './tests/v179-stored-images',
  outputDir: './test-results/v179-stored-images',
  globalSetup: './tests/support/headed-wasm-setup.ts',
  fullyParallel: false,
  workers: headedWorkers(),
  retries: 0,
  reporter: headedReporter,
  timeout: 90_000,
  use: {
    baseURL: 'http://127.0.0.1:4207',
    trace: 'retain-on-failure',
  },
  projects: chromium === undefined ? headed : smoke,
  webServer: {
    command: 'pnpm --filter @vector-studio/next-host exec next start -H 127.0.0.1 -p 4207',
    url: 'http://127.0.0.1:4207',
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
