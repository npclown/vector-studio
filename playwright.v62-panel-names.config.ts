import { defineConfig, devices, type Project } from '@playwright/test';
import { headedReporter, headedWorkers } from './tooling/headed-run.mjs';

// V-62 contract (docs/plans/viz-v62-panel-names-contract.md), V62-A4 to A7: the property panel's
// names, the hidden demo panels and the eyedropper button, in headed Chrome and Edge at
// 1280 x 900. Needs `pnpm build`. M8_NEXT_HOST_CHROMIUM names a Chromium executable for two
// headless projects, with a classic and with an overlay scrollbar. V62_SHOTS names a directory for screenshots of the panel.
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

const smoke: Project[] = (['classic', 'overlay'] as const).map((scrollbar) => ({
  name: `smoke-${scrollbar}`,
  // The studio's rows are V-146's to hold at both widths; the M8 layout keeps its one run.
  ...(scrollbar === 'overlay' ? { grep: /V62-A6 .*\(studio\)/u } : {}),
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
      // Classic scrollbars, as on Windows: they narrow the panel's column (V62-A6).
      ...(scrollbar === 'classic' ? { ignoreDefaultArgs: ['--hide-scrollbars'] } : {}),
    },
  },
}));

export default defineConfig({
  testDir: './tests/v62-panel-names',
  outputDir: './test-results/v62-panel-names',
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
