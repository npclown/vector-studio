import { defineConfig, devices, type Project } from '@playwright/test';
import { headedReporter, headedWorkers } from './tooling/headed-run.mjs';

// V-64 contract (docs/plans/viz-v64-staged-first-draw-contract.md), V64-A7: the studio a person opens
// (`/`, no test hook, so its pipelines are staged) with the later pipelines held back, in headed
// Chrome and Edge. Needs `pnpm build` and the geometry WASM. V64_CHROMIUM names a Chromium
// executable for one headless SwiftShader project instead (the flags of
// playwright.v35-swiftshader.config.ts).
const viewport = { width: 1280, height: 900 };
const chromium = process.env.V64_CHROMIUM;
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

const swiftshader: Project[] = [
  {
    name: 'swiftshader',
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
      },
    },
  },
];

export default defineConfig({
  testDir: './tests/v64-first-draw',
  outputDir: './test-results/v64-first-draw',
  globalSetup: './tests/support/headed-wasm-setup.ts',
  fullyParallel: false,
  workers: headedWorkers(),
  retries: 0,
  reporter: headedReporter,
  timeout: 90_000,
  use: {
    baseURL: 'http://127.0.0.1:4197',
    trace: 'retain-on-failure',
  },
  projects: chromium === undefined ? headed : swiftshader,
  webServer: {
    command: 'pnpm --filter @vector-studio/next-host exec next start -H 127.0.0.1 -p 4197',
    url: 'http://127.0.0.1:4197',
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
