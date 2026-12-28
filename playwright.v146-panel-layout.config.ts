import { defineConfig, devices, type Project } from '@playwright/test';
import { headedReporter, headedWorkers } from './tooling/headed-run.mjs';

// V-146 contract (docs/plans/viz-v146-panel-order-contract.md), section 7: the property panel's order
// and heights in the studio, in headed Chrome and Edge at 1280 x 900. Needs `pnpm build`.
// M8_NEXT_HOST_CHROMIUM names a Chromium executable for two headless projects, with an overlay and
// with a classic scrollbar. V146_SHOTS names a directory for screenshots of the four panels.
// V146_RECORD=1 writes the project's heights to tests/v146-panel-layout/base-heights/ (at the base
// commit only).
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

const smoke: Project[] = (['overlay', 'classic'] as const).map((scrollbar) => ({
  name: `smoke-${scrollbar}`,
  use: {
    ...devices['Desktop Chrome'],
    viewport,
    headless: true,
    launchOptions: {
      executablePath: chromium,
      args: [
        ...webGpuArguments,
        '--use-vulkan=swiftshader',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--enable-features=Vulkan',
      ],
      ...(scrollbar === 'classic' ? { ignoreDefaultArgs: ['--hide-scrollbars'] } : {}),
    },
  },
}));

export default defineConfig({
  testDir: './tests/v146-panel-layout',
  outputDir: './test-results/v146-panel-layout',
  globalSetup: './tests/support/headed-wasm-setup.ts',
  fullyParallel: false,
  workers: headedWorkers(),
  retries: 0,
  reporter: headedReporter,
  timeout: 90_000,
  use: {
    baseURL: 'http://127.0.0.1:4194',
    trace: 'retain-on-failure',
  },
  projects: chromium === undefined ? headed : smoke,
  webServer: {
    command: 'pnpm --filter @vector-studio/next-host exec next start -H 127.0.0.1 -p 4194',
    url: 'http://127.0.0.1:4194',
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
