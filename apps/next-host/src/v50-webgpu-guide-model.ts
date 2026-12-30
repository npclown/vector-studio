import { formatMessage } from '@vector-studio/ui';
import { isLanguage } from './v162-preferences';
import { STUDIO_EN, type StudioMessageKey, type StudioMessages } from './v162-studio-messages';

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

/** What a browser's own settings page says, in the browser's language as far as it is known. */
const CHROMIUM_SETTING = '“Use graphics acceleration when available”';
const SEARCH_TERM = '“acceleration”';

const SETTINGS: Readonly<
  Record<
    Exclude<GuideBrowser, 'no-setting'>,
    Readonly<{
      address: string;
      action: Extract<StudioMessageKey, `guide.${'setting' | 'search' | 'firefox'}`>;
      /** What the browser says, for the places of `action`. */
      quoted: Readonly<Record<string, string>>;
      korean?: string;
    }>
  >
> = {
  chrome: {
    address: 'chrome://settings/system',
    action: 'guide.setting',
    quoted: { setting: CHROMIUM_SETTING },
    korean: '가능한 경우 그래픽 가속 사용',
  },
  edge: {
    address: 'edge://settings/system/manageSystem',
    action: 'guide.setting',
    quoted: { setting: CHROMIUM_SETTING },
    korean: '사용 가능한 경우 그래픽 가속 사용',
  },
  brave: {
    address: 'brave://settings/system',
    action: 'guide.setting',
    quoted: { setting: CHROMIUM_SETTING },
  },
  whale: { address: 'whale://settings', action: 'guide.search', quoted: { term: SEARCH_TERM } },
  opera: { address: 'opera://settings', action: 'guide.search', quoted: { term: SEARCH_TERM } },
  firefox: {
    address: 'about:preferences',
    action: 'guide.firefox',
    quoted: {
      term: '“performance”',
      recommended: '“Use recommended performance settings”',
      setting: '“Use hardware acceleration when available”',
    },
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
export function webGpuGuide(
  code: string,
  navigator: GuideNavigator,
  messages: StudioMessages = STUDIO_EN,
): WebGpuGuide {
  if (code === 'capability.insecure-context') {
    return {
      title: messages['guide.insecureTitle'],
      text: messages['guide.insecure'],
      setting: null,
    };
  }
  if (code === 'capability.api-unavailable') {
    return {
      title: messages['guide.noCanvas'],
      text: messages['guide.noApi'],
      setting: null,
    };
  }
  if (code !== 'capability.adapter-unavailable') {
    return {
      title: messages['guide.noStartTitle'],
      text: messages['guide.noStart'],
      setting: null,
    };
  }
  const browser = guideBrowser(navigator);
  if (browser === 'no-setting') {
    return {
      title: messages['guide.noCanvas'],
      text: messages['guide.noAcceleration'],
      setting: null,
    };
  }
  const { address, action, quoted, korean } = SETTINGS[browser];
  const named =
    korean !== undefined && isLanguage(navigator.language, 'ko')
      ? { setting: `${quoted.setting} (${korean})` }
      : {};
  return {
    title: messages['guide.turnOnTitle'],
    text: messages['guide.turnOn'],
    setting: { address, action: formatMessage(messages[action], { ...quoted, ...named }) },
  };
}
