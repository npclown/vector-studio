// V-50 contract (docs/plans/viz-v50-webgpu-guide-contract.md), section 2: what the studio says
// when WebGPU is unavailable. A page cannot open a browser's settings page, so the guide gives
// the address to paste. Only a missing adapter is told to turn on graphics acceleration.

export type GuideBrowser =
  'chrome' | 'edge' | 'brave' | 'whale' | 'opera' | 'firefox' | 'no-setting';

/** The parts of `navigator` the guide reads. */
export type GuideNavigator = Readonly<{
  userAgent: string;
  language: string;
  maxTouchPoints?: number;
  /** Present only in Brave, whose user agent is Chrome's. */
  brave?: unknown;
}>;

export type WebGpuGuide = Readonly<{
  title: string;
  text: string;
  /** The settings address to copy and what to do there, for a browser that has the setting. */
  setting: Readonly<{ address: string; action: string }> | null;
}>;

const CHROMIUM_SETTING = 'Turn on “Use graphics acceleration when available”';
const SEARCH_SETTING =
  'Search the settings for “acceleration” and turn on graphics (or hardware) acceleration.';
const COMPUTER = 'Open this page in a current Chrome or Edge on a computer.';

const SETTINGS: Readonly<
  Record<
    Exclude<GuideBrowser, 'no-setting'>,
    Readonly<{ address: string; action: string; korean?: string }>
  >
> = {
  chrome: {
    address: 'chrome://settings/system',
    action: CHROMIUM_SETTING,
    korean: '가능한 경우 그래픽 가속 사용',
  },
  edge: {
    address: 'edge://settings/system/manageSystem',
    action: CHROMIUM_SETTING,
    korean: '사용 가능한 경우 그래픽 가속 사용',
  },
  brave: { address: 'brave://settings/system', action: `${CHROMIUM_SETTING}.` },
  whale: { address: 'whale://settings', action: SEARCH_SETTING },
  opera: { address: 'opera://settings', action: SEARCH_SETTING },
  firefox: {
    address: 'about:preferences',
    action:
      'Search the settings for “performance”, clear “Use recommended performance settings”, then check “Use hardware acceleration when available”.',
  },
};

/** The browser whose settings to name; `no-setting` for Safari, phones and tablets. */
export function guideBrowser({
  userAgent,
  maxTouchPoints = 0,
  brave,
}: Omit<GuideNavigator, 'language'>): GuideBrowser {
  if (/Android|iPhone|iPad|iPod|Mobile/.test(userAgent)) return 'no-setting';
  // An iPad in desktop mode reports a Mac, but no Mac has a touch screen.
  if (userAgent.includes('Macintosh') && maxTouchPoints > 1) return 'no-setting';
  if (userAgent.includes('Edg/')) return 'edge';
  if (userAgent.includes('Whale/')) return 'whale';
  if (userAgent.includes('OPR/')) return 'opera';
  if (userAgent.includes('Firefox/')) return 'firefox';
  if (brave !== undefined) return 'brave';
  return /Chrome\/|Chromium\//.test(userAgent) ? 'chrome' : 'no-setting';
}

/** The guide for a `WebGpuUnavailableError`'s diagnostic code. */
export function webGpuGuide(code: string, navigator: GuideNavigator): WebGpuGuide {
  if (code === 'capability.insecure-context') {
    return {
      title: 'Open this page at a secure address',
      text: 'The canvas needs WebGPU, which browsers allow only on a secure page. Open it over https://, or from http://localhost or http://127.0.0.1 on the same machine.',
      setting: null,
    };
  }
  if (code === 'capability.api-unavailable') {
    return {
      title: 'This browser cannot draw the canvas',
      text: `The canvas needs WebGPU, which this browser does not offer. ${COMPUTER}`,
      setting: null,
    };
  }
  if (code !== 'capability.adapter-unavailable') {
    return {
      title: 'The canvas could not start',
      text: 'WebGPU did not start. Reload the page. If that does not help, update the browser and the graphics driver.',
      setting: null,
    };
  }
  const browser = guideBrowser(navigator);
  if (browser === 'no-setting') {
    return {
      title: 'This browser cannot draw the canvas',
      text: `The canvas needs graphics acceleration, which is not available here. ${COMPUTER}`,
      setting: null,
    };
  }
  const { address, action, korean } = SETTINGS[browser];
  const named = /^ko\b/i.test(navigator.language) ? `${action} (${korean}).` : `${action}.`;
  return {
    title: 'Turn on graphics acceleration',
    text: 'The canvas cannot draw because the browser gives it no graphics card. Graphics acceleration is probably off.',
    setting: { address, action: korean === undefined ? action : named },
  };
}
