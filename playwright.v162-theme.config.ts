import { defineConfig, devices, type Project } from '@playwright/test';
import { headedReporter, headedWorkers } from './tooling/headed-run.mjs';

// V-162 contract (docs/plans/viz-v162-korean-ui-dark-theme-contract.md), V162-A05: the computed colours
// of the light studio, in headed Chrome and Edge. Needs `pnpm build`. The spec reads styles, not
// pixels, and touches no clipboard. words.spec.ts beside it changes the language of a mounted toolbar
// and opens the studio with `?lang=`.
// M8_NEXT_HOST_CHROMIUM names a Chromium executable for one headless smoke project. V162_RECORD=1
// writes the list again (tests/v162-theme/light-colours.json); only a deliberate change of the look
// does that.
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
      },
    },
  },
];

export default defineConfig({
  testDir: './tests/v162-theme',
  outputDir: './test-results/v162-theme',
  globalSetup: './tests/support/headed-wasm-setup.ts',
  fullyParallel: false,
  workers: headedWorkers(),
  retries: 0,
  reporter: headedReporter,
  timeout: 90_000,
  use: {
    baseURL: 'http://127.0.0.1:4206',
    trace: 'retain-on-failure',
  },
  projects: chromium === undefined ? headed : smoke,
  webServer: {
    command: 'pnpm --filter @vector-studio/next-host exec next start -H 127.0.0.1 -p 4206',
    url: 'http://127.0.0.1:4206',
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
