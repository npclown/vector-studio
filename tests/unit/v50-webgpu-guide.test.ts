import { DIAGNOSTIC_CODES } from '@vector-studio/contracts';
import { describe, expect, it } from 'vitest';
import {
  guideBrowser,
  webGpuGuide,
  type GuideNavigator,
} from '../../apps/next-host/src/v50-webgpu-guide-model.js';

// V-50 contract (docs/plans/viz-v50-webgpu-guide-contract.md), A01 and A02.

const WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0';
const MAC_SAFARI =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';
const CHROME = `${WINDOWS} Safari/537.36`;

const guide = (
  browser: Partial<GuideNavigator>,
  code: string = DIAGNOSTIC_CODES.ADAPTER_UNAVAILABLE,
) => webGpuGuide(code, { userAgent: CHROME, language: 'en-US', ...browser });

describe('V-50 WebGPU guide', () => {
  it.each([
    ['chrome', { userAgent: CHROME }, 'chrome://settings/system'],
    ['edge', { userAgent: `${CHROME} Edg/159.0.0.0` }, 'edge://settings/system/manageSystem'],
    ['brave', { userAgent: CHROME, brave: {} }, 'brave://settings/system'],
    ['whale', { userAgent: `${WINDOWS} Whale/4.30.291.11 Safari/537.36` }, 'whale://settings'],
    ['opera', { userAgent: `${CHROME} OPR/125.0.0.0` }, 'opera://settings'],
    [
      'firefox',
      {
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:150.0) Gecko/20100101 Firefox/150.0',
      },
      'about:preferences',
    ],
  ] as const)('V50-A01: %s gets its own settings address', (name, browser, address) => {
    expect(guideBrowser(browser)).toBe(name);
    const { setting } = guide(browser);
    expect(setting?.address).toBe(address);
    expect(setting?.action).toMatch(/acceleration.*\.$/);
    expect(setting?.action).not.toContain('undefined');
  });

  it.each([
    ['Safari', { userAgent: MAC_SAFARI }],
    ['an iPad in desktop mode', { userAgent: MAC_SAFARI, maxTouchPoints: 5 }],
    [
      'Chrome on an iPhone',
      {
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/159.0.0.0 Mobile/15E148 Safari/604.1',
      },
    ],
    [
      'Chrome on an Android tablet',
      {
        userAgent:
          'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36',
      },
    ],
    [
      'Chrome on an Android phone',
      {
        userAgent:
          'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36',
      },
    ],
  ])('V50-A01: %s gets no address', (_name, browser) => {
    expect(guide(browser).setting).toBeNull();
    expect(guide(browser).text).toContain('Chrome or Edge');
  });

  it('V50-A01: Chrome and Edge name the setting in Korean only for a Korean browser', () => {
    const korean = { language: 'ko-KR' };
    expect(guide(korean).setting?.action).toBe(
      'Turn on “Use graphics acceleration when available” (가능한 경우 그래픽 가속 사용).',
    );
    expect(guide({ ...korean, userAgent: `${CHROME} Edg/159.0.0.0` }).setting?.action).toContain(
      '(사용 가능한 경우 그래픽 가속 사용).',
    );
    expect(guide({ ...korean, brave: {} }).setting).toEqual(guide({ brave: {} }).setting);
    expect(guide({}).setting?.action).toBe('Turn on “Use graphics acceleration when available”.');
  });

  it('V50-A02: only a missing adapter is told to turn on acceleration', () => {
    const others = Object.values(DIAGNOSTIC_CODES).filter(
      (code) => code !== DIAGNOSTIC_CODES.ADAPTER_UNAVAILABLE,
    );
    for (const code of others) {
      const { title, text, setting } = guide({}, code);
      expect(setting).toBeNull();
      expect(`${title} ${text}`).not.toContain('acceleration');
    }
    expect(guide({}, DIAGNOSTIC_CODES.INSECURE_CONTEXT).text).toContain('https://');
    expect(guide({}, DIAGNOSTIC_CODES.API_UNAVAILABLE).text).toContain('Chrome or Edge');
    expect(guide({}, DIAGNOSTIC_CODES.DEVICE_REQUEST_FAILED).text).toContain('driver');
  });
});
