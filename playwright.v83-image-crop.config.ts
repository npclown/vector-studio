import { defineConfig, devices, type Project } from '@playwright/test';
import { headedReporter, headedWorkers } from './tooling/headed-run.mjs';

// V-83 contract (docs/plans/viz-v83-image-crop-contract.md), V83-A08: cropping an image fill
// in the studio (`?test=1&layout=studio&persist=1`), in headed Chrome and Edge
// at 1280 × 900. Needs `pnpm build` and the geometry kernel WASM. The spec reads the presented
// canvas. M8_NEXT_HOST_CHROMIUM names a Chromium executable for one headless smoke project, which
// draws on SwiftShader.
const viewport = { width: 1280, height: 900 };
const chromium = process.env.M8_NEXT_HOST_CHROMIUM;
const webGpuArguments = ['--enable-unsafe-webgpu'];
const softwareArguments = [
  ...webGpuArguments,
  '--use-vulkan=swiftshader',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--enable-features=Vulkan',
];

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
      launchOptions: { executablePath: chromium, args: softwareArguments },
    },
  },
];

export default defineConfig({
  testDir: './tests/v83-image-crop',
  outputDir: './test-results/v83-image-crop',
  globalSetup: './tests/support/headed-wasm-setup.ts',
  fullyParallel: false,
  workers: headedWorkers(),
  retries: 0,
  reporter: headedReporter,
  timeout: 90_000,
  use: {
    baseURL: 'http://127.0.0.1:4212',
    trace: 'retain-on-failure',
  },
  projects: chromium === undefined ? headed : smoke,
  webServer: {
    command: 'pnpm --filter @vector-studio/next-host exec next start -H 127.0.0.1 -p 4212',
    url: 'http://127.0.0.1:4212',
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
