import { defineConfig, devices } from '@playwright/test';

// V-134 contract (docs/plans/viz-v134-image-adjustments-contract.md): the spec of adjusted
// images (tests/gpu/v134-image-adjust.spec.ts) on SwiftShader, headless,
// for V134-A04's container check before the headed reference-PC run (`pnpm test:gpu`).
// V134_CHROMIUM names a Chromium executable; without it Playwright's own Chromium runs. The flags
// are E41's.
const chromium = process.env.V134_CHROMIUM;

export default defineConfig({
  testDir: './tests/gpu',
  testMatch: 'v134-image-adjust.spec.ts',
  outputDir: './test-results/v134-swiftshader',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'line',
  timeout: 600_000,
  use: {
    baseURL: 'http://127.0.0.1:4177',
    trace: 'off',
    viewport: { width: 800, height: 500 },
  },
  projects: [
    {
      name: 'chromium-swiftshader',
      use: {
        ...devices['Desktop Chrome'],
        headless: true,
        launchOptions: {
          ...(chromium === undefined ? {} : { executablePath: chromium }),
          // The flags of docs/evidence/e23/u3-swiftshader.md; with `--use-webgpu-adapter` alone
          // this container's Chromium loses the device on the first frame.
          args: [
            '--enable-unsafe-webgpu',
            '--use-vulkan=swiftshader',
            '--use-angle=swiftshader',
            '--enable-unsafe-swiftshader',
            '--enable-features=Vulkan',
          ],
        },
      },
    },
  ],
  webServer: {
    command:
      'pnpm --filter @vector-studio/playground exec vite --host 127.0.0.1 --port 4177 --strictPort',
    url: 'http://127.0.0.1:4177',
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
