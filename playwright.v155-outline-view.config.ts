import { defineConfig, devices, type Project } from '@playwright/test';
import { headedReporter, headedWorkers } from './tooling/headed-run.mjs';

// V-155 contract (docs/plans/viz-v155-outline-view-pixel-grid-contract.md), V155-A05 to A07: the
// outline view and the pixel grid, in the studio (`?test=1&layout=studio`), in headed Chrome and Edge.
// Needs `pnpm build`. M8_NEXT_HOST_CHROMIUM names a Chromium executable for one headless smoke project.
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
      // SwiftShader WebGPU (the flags of playwright.e41-swiftshader.config.ts).
      launchOptions: {
        executablePath: chromium,
        args: [
          ...webGpuArguments,
          '--use-vulkan=swiftshader',
          '--use-angle=swiftshader',
          '--enable-unsafe-swiftshader',
          '--enable-features=Vulkan',
        ],
      },
    },
  },
];

export default defineConfig({
  testDir: './tests/v155-outline-view',
  outputDir: './test-results/v155-outline-view',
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
