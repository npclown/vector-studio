import type { FullConfig } from '@playwright/test';

// V-61: a headed run of a next-host suite checks first that its server has the geometry kernel's
// WASM. Without it the canvas draws nothing, yet the suites that read no pixels still pass (this
// happened on 2026-12-23 in a new clone). A headless smoke run needs no WASM.

const HINT =
  'Build it with `pnpm test:geometry`, copy .tools/geometry-build from a checkout that has it, ' +
  'or set VECTOR_STUDIO_GEOMETRY_WASM.';
/** The first bytes of every WASM file: `\0asm`. */
const MAGIC = [0x00, 0x61, 0x73, 0x6d];

/** Playwright runs this once the web server answers and before any browser opens. */
export default async function headedWasmSetup(config: FullConfig): Promise<void> {
  // A project that loads another server says so with `metadata: { nextHost: false }`.
  const headed = config.projects.filter(
    (project) => project.use.headless === false && project.metadata?.nextHost !== false,
  );
  const origins = new Set(headed.map((project) => project.use.baseURL));
  for (const origin of origins) {
    if (origin === undefined) throw new Error('A headed next-host config needs a baseURL.');
    const url = new URL('/geometry-kernel.wasm', origin).href;
    const response = await fetch(url).catch((cause: unknown) => {
      throw new Error(`${url} could not be read. ${HINT}`, { cause });
    });
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!response.ok) {
      throw new Error(`${url} answers HTTP ${response.status}, so nothing would draw. ${HINT}`);
    }
    if (MAGIC.some((byte, index) => bytes[index] !== byte)) {
      throw new Error(`${url} is not a WASM file, so nothing would draw. ${HINT}`);
    }
  }
}
