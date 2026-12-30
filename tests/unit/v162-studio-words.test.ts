import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type * as StarModule from '../../apps/next-host/src/m8-star-panel.js';
import { studioPersistLabel } from '../../apps/next-host/src/m5-persistence.js';
import { ARTBOARD_PRESETS } from '../../apps/next-host/src/v25-artboards.js';
import { webGpuGuide } from '../../apps/next-host/src/v50-webgpu-guide-model.js';
import { STUDIO_CONTROLS, studioCommands } from '../../apps/next-host/src/v106-studio-commands.js';
import {
  failureText,
  fileStatus,
  removalQuestion,
  versionFailureText,
  versionsRoomText,
} from '../../apps/next-host/src/v66-stored-files.js';
import type * as FilesModule from '../../apps/next-host/src/v66-files.js';
import type * as DialogModule from '../../apps/next-host/src/v162-preferences-dialog.js';
import {
  STUDIO_EN,
  STUDIO_KO,
  type StudioMessageKey,
} from '../../apps/next-host/src/v162-studio-messages.js';
import { EditorProvider, KO_MESSAGES } from '../../packages/ui/src/index.js';
import { bareWords } from '../support/v162-source-words.js';
import { editorOn } from '../support/v122-nested.js';
import { base } from '../support/v122-properties.js';
import { PARTICLE, latinWords, placesOf } from '../support/v162-words.js';

// V-162 contract (docs/plans/viz-v162-korean-ui-dark-theme-contract.md), V162-S5 and A02 for the
// studio's own words (apps/next-host).

const HOST = path.resolve(import.meta.dirname, '../../apps/next-host');
const SRC = path.join(HOST, 'src');
const { usedText } = (await import(path.join(SRC, 'v66-files.tsx'))) as typeof FilesModule;
const { preferenceCommands } = (await import(
  path.join(SRC, 'v162-preferences-dialog.tsx')
)) as typeof DialogModule;
const star = (await import(path.join(SRC, 'm8-star-panel.tsx'))) as typeof StarModule;

/** Names that are the same in every language: the products and addresses the WebGPU guide names. */
const NAMES = new Set(['WebGPU', 'Web', 'GPU', 'Chrome', 'Edge', 'https', 'http', 'localhost']);
const words = (text: string) => latinWords(text).filter((word) => !NAMES.has(word));
const keys = Object.keys(STUDIO_EN) as StudioMessageKey[];

describe('V162-A02 the catalogue of the studio', () => {
  it('is in Korean, with the places of the English and no particle after one', () => {
    expect(Object.keys(STUDIO_KO).sort()).toEqual([...keys].sort());
    for (const key of keys) {
      const korean = STUDIO_KO[key];
      expect(placesOf(korean), key).toEqual(placesOf(STUDIO_EN[key]));
      expect(words(korean.replace(/\{\w+\}/gu, '')), key).toEqual([]);
      // `A4` is a format; "{action}: {name}" and the like hold no word at all.
      if (words(STUDIO_EN[key].replace(/\{\w+\}/gu, '')).length > 0) {
        expect(korean, key).toMatch(/[가-힣]/u);
      }
      expect(korean, key).not.toMatch(PARTICLE);
    }
  });

  const sources = [...readdirSync(SRC).map((name) => `src/${name}`), 'app/page.tsx'].filter(
    (name) => /\.tsx?$/u.test(name) && !name.includes('v162-studio-messages'),
  );
  const textOf = (name: string) => readFileSync(path.join(HOST, name), 'utf8');

  it('has no message that nothing reads', () => {
    const all = sources.map(textOf).join('\n');
    const unread = keys.filter(
      (key) =>
        !all.includes(`'${key}'`) &&
        !(key.startsWith('preset.') && all.includes('`preset.${')) &&
        !(key.endsWith('Unnamed') && all.includes(`'${key.replace(/Unnamed$/u, '')}'`)),
    );
    expect(unread).toEqual([]);
  });

  /** What is no word of the studio: the M8 layout's own, and names stored in English. */
  const KEPT: Readonly<Record<string, readonly string[]>> = {
    // The M8 layout's `star` button, status lines and buttons, and the line before the page mounts.
    'app/page.tsx': [
      ...['star', 'nbsp', 'nbsp', 'revision', 'nodes', 'selected', 'scope', 'page'],
      ...['fixture', 'ignored', 'persist', 'wins', 'over', 'fixture'],
      ...['Discard', 'stored', 'document', 'Save', 'this', 'version', 'file'],
      ...['loading', 'editor', 'editor', 'failed'],
    ],
    // The fault panels of `?test=1&faults=1`.
    'src/m8-test-panels.tsx': ['Throw', 'unowned', 'Throwing', 'panel', 'Unowned', 'panel'],
    // The sample panel's title, which `useTitledPanels` gives in the page's language.
    'src/m8-star-panel.tsx': ['Star'],
    // The ID of an action, inside a title.
    'src/v25-studio.tsx': ['toggleOutlineView'],
    // The table that keeps the English names (V162-S4).
    'src/v106-studio-commands.ts': STUDIO_CONTROLS.flatMap(({ label }) => latinWords(label ?? '')),
  };
  it.each(sources)('%s shows no bare word', (name) => {
    expect(bareWords(name, textOf(name), STUDIO_EN)).toEqual(KEPT[name] ?? []);
  });
});

describe('V162-S5 the functions that answer words', () => {
  const failure = (code: string, more: object = {}) =>
    ({ ok: false, code, path: '/x', ...more }) as unknown as Parameters<
      typeof versionFailureText
    >[0];

  it('answer Korean sentences, with codes and names as they are', () => {
    expect(failureText(failure('file.missing'), STUDIO_KO)).toBe(STUDIO_KO['files.missing']);
    expect(failureText(failure('toString'), STUDIO_KO)).toBe('작업에 실패했습니다: toString /x');
    expect(failureText(failure('persistence.version-newer', { name: 'Logo' }), STUDIO_KO)).toMatch(
      /^“Logo” 파일에는 .*않았습니다\.$/u,
    );
    expect(versionFailureText(failure('version.blank'), STUDIO_KO)).toBe(
      STUDIO_KO['versions.blank'],
    );
    expect(versionFailureText(failure('envelope.malformed-json'), STUDIO_KO)).toBe(
      '이 버전을 읽을 수 없습니다: envelope.malformed-json /x',
    );
    const removal = { versions: 2, undoable: false };
    expect(removalQuestion('Logo', removal, STUDIO_KO)).toBe(
      '“Logo” 파일과 저장된 버전 2개를 삭제할까요? 되돌릴 수 없습니다.',
    );
    const room = { usage: 3_000_000, quota: 2_000_000_000 };
    expect(versionsRoomText([{ bytes: 1000 }], room, STUDIO_KO)).toBe(
      '이 브라우저에서 버전이 차지하는 용량: 2 kB. 파일마다 버전을 50개까지 보관합니다. 이 사이트의 사용량: 브라우저가 허용한 2.0 GB 중 3.0 MB.',
    );
    expect(studioPersistLabel({ state: 'empty' }, STUDIO_KO)).toBe('자동 저장 켜짐(이 브라우저)');
  });

  it('tell a whole sentence from a status without looking at its words', () => {
    const newer = failure('document.newer-version');
    for (const messages of [STUDIO_EN, STUDIO_KO]) {
      expect(fileStatus(newer, messages)).toEqual({ text: messages['newer.file'], whole: true });
      expect(fileStatus({ ok: true }, messages)).toEqual({ text: '', whole: false });
    }
    expect(fileStatus(failure('file.read-failed', { path: '' }), STUDIO_KO)).toEqual({
      text: '오류 file.read-failed',
      whole: false,
    });
  });

  it('quote a browser setting in the language of the browser, not of the page', () => {
    const userAgent = 'Mozilla/5.0 (Windows NT 10.0) Chrome/159.0.0.0 Safari/537.36';
    const action = (language: string, more: object = {}) =>
      webGpuGuide('capability.adapter-unavailable', { userAgent, language, ...more }, STUDIO_KO)
        .setting?.action;
    expect(action('ko-KR')).toBe(
      '“Use graphics acceleration when available” (가능한 경우 그래픽 가속 사용) 설정을 켜세요.',
    );
    expect(action('en-US')).toBe('“Use graphics acceleration when available” 설정을 켜세요.');
    expect(action('ko', { brave: {} })).toBe(action('en-US'));
    expect(action('kok-IN')).toBe(action('en-US'));
  });

  it('write a time as the browser does, or in the language shown', () => {
    const time = new Date(2026, 11, 30, 15, 4).getTime();
    const as = (locale: string | undefined) =>
      new Date(time).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
    expect(usedText(time, 'ko', 'en-US')).toBe(as('ko'));
    expect(usedText(time, 'ko', 'ko-KR')).toBe(as(undefined));
    expect(usedText(time, 'en', 'fr')).toBe(as('en'));
    expect(usedText(time, 'en', 'en-GB')).toBe(as(undefined));
    expect(usedText(null, 'ko', 'ko')).toBe('');
  });
});

describe('V162-S4, S5 the commands of the studio', () => {
  const root = {
    querySelector: () => ({ disabled: false, textContent: ' 페이지\n 내보내기: 1 ', click() {} }),
  } as unknown as ParentNode;

  it('have Korean names and are found by the English ones', () => {
    const korean = studioCommands(root, STUDIO_KO);
    expect(korean.map(({ label, group }) => `${group}/${label}`)).toEqual([
      ...['파일/새 파일', '파일/파일 저장', '파일/파일 열기…', '파일/모든 파일 보기'],
      ...['파일/버전 기록', '파일/SVG 가져오기…', '파일/페이지 내보내기: 1'],
      ...['페이지/페이지 추가', '페이지/페이지 복제', '페이지/페이지 삭제'],
    ]);
    expect(korean.map(({ keywords }) => keywords)).toEqual(
      STUDIO_CONTROLS.map(({ label }) => [label ?? 'Export']),
    );
    const english = studioCommands(root);
    for (const [at, { label }] of STUDIO_CONTROLS.entries()) {
      if (label !== undefined) expect(english[at]!.label).toBe(label);
      expect(english[at]).not.toHaveProperty('keywords');
    }
  });

  it('call the page commands and the import what the package calls them', () => {
    expect(STUDIO_KO['command.addPage']).toBe(KO_MESSAGES['pages.addTitle']);
    expect(STUDIO_KO['command.duplicatePage']).toBe(KO_MESSAGES['pages.duplicateTitle']);
    expect(STUDIO_KO['command.removePage']).toBe(KO_MESSAGES['pages.removeTitle']);
    expect(STUDIO_KO['command.importSvg']).toBe(KO_MESSAGES['import.button']);
    expect(STUDIO_KO['commands.title']).toBe(KO_MESSAGES['shortcut.commands']);
  });

  it('offer the six preferences, each language by its own name', () => {
    expect(preferenceCommands().map(({ id, label }) => [id, label])).toEqual([
      ['language-browser', 'Language: Same as browser'],
      ['language-en', 'Language: English'],
      ['language-ko', 'Language: 한국어'],
      ['theme-system', 'Theme: Same as system'],
      ['theme-light', 'Theme: Light'],
      ['theme-dark', 'Theme: Dark'],
    ]);
    const korean = preferenceCommands(STUDIO_KO);
    expect(korean.map(({ label }) => label)).toEqual([
      ...['언어: 브라우저와 동일', '언어: English', '언어: 한국어'],
      ...['테마: 시스템과 동일', '테마: 밝게', '테마: 어둡게'],
    ]);
    // Someone who cannot read the language shown finds the way back by the name in their own.
    expect(korean[1]!.keywords).toContain('Language: English');
    expect(preferenceCommands()[2]!.keywords).toEqual(['Korean']);
    expect(korean[5]!.keywords).toEqual(['Theme: Dark']);
  });
});

describe('V162-L6 the names behind the words', () => {
  it('a preset stores its English name in every language', () => {
    for (const { name } of ARTBOARD_PRESETS) expect(STUDIO_EN[`preset.${name}`]).toBe(name);
  });

  it('the star panel shows the words its host gives, and English without them', () => {
    const editor = editorOn(base());
    const drawn = (panel: Parameters<typeof createElement>[0]) =>
      renderToString(createElement(EditorProvider, { editor }, createElement(panel)));
    expect(drawn(star.StarPanel)).toContain('Create star');
    const given = {
      points: '1',
      innerRatio: '2',
      cornerRadius: '6',
      group: '3',
      none: '4',
      create: '5',
    };
    const html = drawn(() =>
      createElement(star.StarWords, { value: given }, createElement(star.StarPanel)),
    );
    expect(words(html.replace(/<[^>]*>/gu, ' '))).toEqual([]);
    expect(html).toContain('>4</p>');
  });
});
