import { defineConfig, devices, type Project } from '@playwright/test';
import { headedReporter, headedWorkers } from './tooling/headed-run.mjs';

// V-63 contract (docs/plans/viz-v63-canvas-resize-contract.md): the canvas keeps drawing while the
// window is resized, in the studio (`?test=1&layout=studio`), in headed Chrome and Edge.
// Needs `pnpm build`. M8_NEXT_HOST_CHROMIUM names a Chromium executable for one headless smoke
// project, which draws on SwiftShader.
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

const softwareArguments = [
  ...webGpuArguments,
  '--use-vulkan=swiftshader',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--enable-features=Vulkan',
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
  testDir: './tests/v63-canvas-resize',
  outputDir: './test-results/v63-canvas-resize',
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
  // V63-A5: every browser also at a device pixel ratio of 1.5.
  projects: (chromium === undefined ? headed : smoke).flatMap((project) => [
    { ...project, use: { ...project.use, deviceScaleFactor: 1 } },
    {
      ...project,
      name: `${project.name}-dpr1.5`,
      use: { ...project.use, deviceScaleFactor: 1.5 },
    },
  ]),
  webServer: {
    command: 'pnpm --filter @vector-studio/next-host exec next start -H 127.0.0.1 -p 4194',
    url: 'http://127.0.0.1:4194',
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
