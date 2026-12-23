import { defineConfig, devices, type Project } from '@playwright/test';
import { headedReporter, headedWorkers } from './tooling/headed-run.mjs';

// V-49 contract (docs/plans/viz-v49-text-styles-contract.md), V49-A7: bold, italic and underline by
// key and button in the studio (`?test=1&layout=studio`), in headed Chrome and Edge at 1280 × 900.
// Needs `pnpm build`. M8_NEXT_HOST_CHROMIUM names a Chromium executable for one headless smoke
// project, which checks the PNG export but not the WebGPU canvas.
const viewport = { width: 1280, height: 900 };
const chromium = process.env.M8_NEXT_HOST_CHROMIUM;
const webGpuArguments = ['--enable-unsafe-webgpu'];

// The shader check needs an adapter, which the headless run takes in software.
const softwareGpu = ['--use-webgpu-adapter=swiftshader', '--enable-features=Vulkan'];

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
      launchOptions: { executablePath: chromium, args: [...webGpuArguments, ...softwareGpu] },
    },
  },
];

export default defineConfig({
  testDir: './tests/v49-text-styles',
  outputDir: './test-results/v49-text-styles',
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
