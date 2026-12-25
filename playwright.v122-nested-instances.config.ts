import { defineConfig, devices, type Project } from '@playwright/test';
import { headedReporter, headedWorkers } from './tooling/headed-run.mjs';

// V-122 contract (docs/plans/viz-v122-nested-instances-component-properties-contract.md), V122-A16: components inside components,
// in the studio (`?test=1&layout=studio`), in headed Chrome and Edge.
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
  testDir: './tests/v122-nested-instances',
  outputDir: './test-results/v122-nested-instances',
  globalSetup: './tests/support/headed-wasm-setup.ts',
  fullyParallel: false,
  // One worker: Chrome and Edge share the one system clipboard that the test keeps and restores.
  workers: headedWorkers({ serial: true }),
  retries: 0,
  reporter: headedReporter,
  timeout: 90_000,
  use: {
    baseURL: 'http://127.0.0.1:4194',
    // No trace: it would record what the test pastes from the machine owner's clipboard.
    trace: 'off',
  },
  projects: chromium === undefined ? headed : smoke,
  webServer: {
    command: 'pnpm --filter @vector-studio/next-host exec next start -H 127.0.0.1 -p 4194',
    url: 'http://127.0.0.1:4194',
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
