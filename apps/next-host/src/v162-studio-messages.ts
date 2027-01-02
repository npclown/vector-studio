import { formatMessage, type HostCommand } from '@vector-studio/ui';

// V-162 contract (docs/plans/viz-v162-korean-ui-dark-theme-contract.md), V162-S5: the words of the
// studio itself, built like the catalogue of `@vector-studio/ui`. The components read them with
// `useStudioMessages` (v162-locale.tsx); a function that answers words takes a `StudioMessages` as
// its last argument, English by default. Names stored in the browser or in a document, such as
// "Untitled", stay in the code, in English.

const EN = {
  // File controls and the questions before a document is replaced or left.
  'file.group': 'file',
  'file.new': 'New file',
  'file.save': 'Save file',
  'file.open': 'Open file',
  'file.actionOn': '{action} {name}',
  'dialog.cancel': 'Cancel',
  'dialog.close': 'Close',
  'new.title': 'Start a new file?',
  'new.text':
    'The current document will be replaced, and this cannot be undone. To keep it, save it to a file first.',
  'new.downloaded': 'Download started. Check that you have the file before you start new.',
  'new.start': 'Start new',
  'leave.title': 'Leave without saving?',
  'leave.text':
    'The latest changes are not saved in this browser and will be lost. To keep them, save them to a file first.',
  'leave.conflict': 'The other saved version of this file is kept.',
  'leave.downloaded': 'Download started. Check that you have the file before you leave.',
  'leave.leave': 'Leave',

  // The "File" section and its dialog.
  'files.heading': 'File',
  'files.show': '{name}: show the files in this browser',
  'files.all': 'All files',
  'files.title': 'Files in this browser',
  'files.name': 'file name',
  'files.rename': 'Rename',
  'files.delete': 'Delete',
  'files.keep': 'Keep',
  'files.openNow': 'Open now',
  'files.notStored': 'Not stored yet',
  'files.deleteCurrent': 'Open another file to delete this one',
  'files.deleted': 'Deleted “{name}”.',
  'files.undo': 'Undo',
  'files.storedAgain': 'Another tab has stored this file again. That copy was kept.',
  'files.backUnnamed': 'The file is back as “{name}”. The browser did not store its name.',
  'files.remove': 'Delete “{name}”?',
  'files.removeWithVersions.one': 'Delete “{name}” and its {count} version?',
  'files.removeWithVersions.other': 'Delete “{name}” and its {count} versions?',
  'files.noUndo': 'This cannot be undone.',
  'files.missing': 'This file is no longer in this browser.',
  'files.nameNotSaved': 'The browser did not store the name.',
  'files.conflict': 'Another tab has saved this file since. It was not deleted.',
  'files.busy': 'Something else is still running, so nothing was deleted. Try again in a moment.',
  'files.versionsChanged': "Another tab changed this file's versions. It was not deleted.",
  'files.versionNewer':
    '“{name}” has a version saved by a newer version of Vector Studio, so it is kept.',
  'files.versionsUnlisted':
    'The versions of this file cannot be read, so it was not deleted: {path}',
  'files.versionsNotBack': 'The file is there again, without its versions: {path}',
  'failure.other': 'That did not work: {code} {path}',

  // The status bar's words about the file.
  'fileStatus.line': 'File {status}',
  'fileStatus.saved': 'saved',
  'fileStatus.opened': 'opened',
  'fileStatus.error': 'error {code} {path}',
  'newer.file':
    'That file was saved by a newer version of Vector Studio and cannot be opened here.',
  'newer.named':
    '“{name}” was saved by a newer version of Vector Studio. It cannot be opened here and is kept as it is.',
  'newer.stored':
    'Saved by a newer version of Vector Studio. Not opened; the stored copy is kept. Changes here are not saved: use New file.',
  'newer.otherTab':
    'A newer version of Vector Studio saved this file in another tab. That copy is kept. Your changes here are not saved: use Save file to keep them.',
  'persist.opening': 'Opening saved work',
  'persist.on': 'Autosave on (this browser)',
  'persist.earlier': 'Not saved: earlier saved work exists',
  'persist.otherTab': 'Not saved: changed in another tab',
  'persist.failed': 'Not saved: {code} {path}',
  'persist.overwrite': 'Save this version',
  'persist.discard': 'Discard stored document',

  // Version history.
  'versions.title': 'Version history',
  'versions.name': 'Version name',
  'versions.add': 'Add version',
  'versions.none': 'No versions yet.',
  'versions.unread': 'The versions of this file cannot be read: {code}',
  'versions.restore': 'Restore',
  'versions.open': 'Open as new file',
  'versions.save': 'Save as file',
  'versions.newNameFor': 'new name for {name}',
  'versions.automatic': 'Automatic',
  'versions.askRestore':
    'Restore “{name}”? What is on the canvas now is kept as a version first. Undo history starts again.',
  'versions.askRestoreUnnamed':
    'Restore this version? What is on the canvas now is kept as a version first. Undo history starts again.',
  'versions.askDelete': 'Delete “{name}”? This cannot be undone.',
  'versions.askDeleteUnnamed': 'Delete this version? This cannot be undone.',
  'versions.restored': 'Restored “{name}”.',
  'versions.restoredUnnamed': 'Restored this version.',
  'versions.room': 'These versions use {size} in this browser. A file keeps at most {count}.',
  'versions.siteRoom': 'This site uses {used} of the {quota} the browser gives it.',
  'versions.busy': 'Something else is still running. Try again in a moment.',
  'versions.notSaving':
    'Changes to this file are not being saved in this browser, so versions cannot be added or restored.',
  'versions.blank': 'There is nothing on the canvas to keep.',
  'versions.press': 'Finish what you are drawing or typing, then restore again.',
  'versions.changed': 'The canvas changed in the meantime, so the version was not restored.',
  'versions.limit': 'This file has 50 versions. Delete one to add another.',
  'versions.noRoom':
    'The browser does not have enough room for this version. Delete versions or save the file to disk.',
  'versions.noEntry': 'This file is not stored in this browser yet.',
  'versions.missing': 'This version is no longer in this browser.',
  'versions.newer': 'Saved by a newer version of Vector Studio',
  'versions.damaged': 'This version cannot be read',
  'versions.damagedBy': 'This version cannot be read: {code} {path}',

  // The sidebars and the top bar.
  'studio.left': 'pages, artboards and layers',
  'studio.right': 'design',
  'studio.pages': 'Pages',
  'studio.artboards': 'Artboards',
  'studio.components': 'Components',
  'studio.layers': 'Layers',
  'view.group': 'view',
  'view.rulers': 'Rulers',
  'view.rulersTitle': 'Rulers (Shift+R)',
  'view.grids': 'Grids',
  'view.gridsTitle': 'Grids: canvas grid and layout grids (Ctrl+Shift+4)',
  'view.snap': 'Snap',
  'view.snapping': 'Snapping',
  'view.snappingTitle': 'Snapping (hold Ctrl or ⌘ while dragging to pause it)',
  'artboards.none': 'No artboards yet. Press F or pick a size with the frame tool.',
  'artboards.list': 'artboards',
  'artboards.name': 'artboard name',
  'sections.name': 'section name',
  'presets.name': 'Frame presets',
  'presets.heading': 'Frame',
  'presets.hint': 'Drag on the canvas, or pick a size:',
  'preset.Desktop': 'Desktop',
  'preset.Laptop': 'Laptop',
  'preset.Tablet': 'Tablet',
  'preset.Phone': 'Phone',
  'preset.A4': 'A4',
  'preset.Letter': 'Letter',
  'preset.Square': 'Square',

  // The status bar and the dialogs it opens.
  'status.layers.one': '{count} layer',
  'status.layers.other': '{count} layers',
  'status.selected': '{count} selected',
  'status.inside': 'Inside {name} (Esc to leave)',
  'status.outline': 'Outline view',
  'status.outlineOff': 'Turn the outline view off',
  'status.commands': 'Commands',
  'status.shortcuts': 'Shortcuts',
  'shortcuts.title': 'Keyboard shortcuts',
  'commands.title': 'Search commands',
  'preferences.title': 'Preferences',
  'preferences.language': 'Language',
  'preferences.browser': 'Same as browser',
  'preferences.theme': 'Theme',
  'preferences.system': 'Same as system',
  'preferences.light': 'Light',
  'preferences.dark': 'Dark',
  'preferences.languageFixed':
    'The address of this page sets its language. Your choice is saved and shows when you open the studio without it.',
  'preferences.themeFixed':
    'The address of this page sets its theme. Your choice is saved and shows when you open the studio without it.',

  // The studio's controls in the command search, where their name differs from the control's.
  'command.openFile': 'Open file…',
  'command.files': 'Show all files',
  'command.importSvg': 'Import SVG…',
  'command.addPage': 'Add page',
  'command.duplicatePage': 'Duplicate page',
  'command.removePage': 'Remove page',

  // The guide shown where WebGPU is unavailable.
  'guide.insecureTitle': 'Open this page at a secure address',
  'guide.insecure':
    'The canvas needs WebGPU, which browsers allow only on a secure page. Open it over https://, or from http://localhost or http://127.0.0.1 on the same machine.',
  'guide.noCanvas': 'This browser cannot draw the canvas',
  'guide.noApi':
    'The canvas needs WebGPU, which this browser does not offer. Open this page in a current Chrome or Edge on a computer.',
  'guide.noStartTitle': 'The canvas could not start',
  'guide.noStart':
    'WebGPU did not start. Reload the page. If that does not help, update the browser and the graphics driver.',
  'guide.noAcceleration':
    'The canvas needs graphics acceleration, which is not available here. Open this page in a current Chrome or Edge on a computer.',
  'guide.turnOnTitle': 'Turn on graphics acceleration',
  'guide.turnOn':
    'The canvas cannot draw because the browser gives it no graphics card. Graphics acceleration is probably off.',
  'guide.setting': 'Turn on {setting}.',
  'guide.search': 'Search the settings for {term} and turn on graphics (or hardware) acceleration.',
  'guide.firefox': 'Search the settings for {term}, clear {recommended}, then check {setting}.',
  'guide.copyStep':
    'Copy this address and paste it into the address bar of a new tab. Browsers do not let a page open it for you.',
  'guide.restart': 'Save your work, restart the browser, then open this page again.',
  'guide.alreadyOn':
    'Already on? Update the graphics driver, or open this page in another browser such as Chrome or Edge.',
  'guide.copy': 'Copy address',
  'guide.copied': 'Copied',
  'guide.press': 'Press {keys}',

  // The sample Star panel and the path data box.
  'star.title': 'Star',
  'star.group': 'star',
  'star.points': 'Points',
  'star.innerRatio': 'Inner ratio',
  'star.cornerRadius': 'Corner radius',
  'star.none': 'select one star',
  'star.create': 'Create star',
  'pathData.heading': 'Path data',
  'pathData.text': 'path data',
  'pathData.copy': 'copy',
  'pathData.copied': 'copied',
  'pathData.failed': 'copy failed: select text',
};

/** The key of one of the studio's messages. */
export type StudioMessageKey = keyof typeof EN;
/** A word or sentence for every message of the studio, with the places of the English one. */
export type StudioMessages = Readonly<Record<StudioMessageKey, string>>;

/** The studio's English words. */
export const STUDIO_EN: StudioMessages = Object.freeze({ ...EN });

/** The studio's Korean words; the terms are those of the contract's glossary and record. */
export const STUDIO_KO: StudioMessages = Object.freeze({
  'file.group': '파일',
  'file.new': '새 파일',
  'file.save': '파일 저장',
  'file.open': '파일 열기',
  'file.actionOn': '{action}: {name}',
  'dialog.cancel': '취소',
  'dialog.close': '닫기',
  'new.title': '새 파일을 시작할까요?',
  'new.text':
    '지금 문서가 새 문서로 바뀌며, 되돌릴 수 없습니다. 지금 문서를 보관하려면 먼저 파일로 저장하세요.',
  'new.downloaded': '다운로드를 시작했습니다. 파일을 받았는지 확인한 다음 새로 시작하세요.',
  'new.start': '새로 시작',
  'leave.title': '저장하지 않고 나갈까요?',
  'leave.text':
    '최근에 바꾼 내용이 이 브라우저에 저장되지 않아 사라집니다. 보관하려면 먼저 파일로 저장하세요.',
  'leave.conflict': '이 파일의 다른 저장본은 그대로 남습니다.',
  'leave.downloaded': '다운로드를 시작했습니다. 파일을 받았는지 확인한 다음 나가세요.',
  'leave.leave': '나가기',

  'files.heading': '파일',
  'files.show': '{name}: 이 브라우저에 저장된 파일 보기',
  'files.all': '모든 파일',
  'files.title': '이 브라우저에 저장된 파일',
  'files.name': '파일 이름',
  'files.rename': '이름 바꾸기',
  'files.delete': '삭제',
  'files.keep': '그대로 두기',
  'files.openNow': '열려 있음',
  'files.notStored': '아직 저장되지 않음',
  'files.deleteCurrent': '이 파일을 삭제하려면 다른 파일을 먼저 여세요',
  'files.deleted': '“{name}” 파일을 삭제했습니다.',
  'files.undo': '실행 취소',
  'files.storedAgain': '다른 탭에서 이 파일을 다시 저장했습니다. 그 저장본을 그대로 두었습니다.',
  'files.backUnnamed':
    '파일을 되돌렸지만 브라우저가 이름을 저장하지 못했습니다. 지금 이름: “{name}”',
  'files.remove': '“{name}” 파일을 삭제할까요?',
  'files.removeWithVersions.one': '“{name}” 파일과 저장된 버전 {count}개를 삭제할까요?',
  'files.removeWithVersions.other': '“{name}” 파일과 저장된 버전 {count}개를 삭제할까요?',
  'files.noUndo': '되돌릴 수 없습니다.',
  'files.missing': '이 파일은 더 이상 이 브라우저에 없습니다.',
  'files.nameNotSaved': '브라우저가 이름을 저장하지 못했습니다.',
  'files.conflict': '그사이 다른 탭에서 이 파일을 저장했습니다. 파일을 삭제하지 않았습니다.',
  'files.busy':
    '다른 작업이 아직 진행 중이라 아무것도 삭제하지 않았습니다. 잠시 후 다시 시도하세요.',
  'files.versionsChanged': '다른 탭에서 이 파일의 버전을 변경했습니다. 파일을 삭제하지 않았습니다.',
  'files.versionNewer':
    '“{name}” 파일에는 더 새로운 버전의 Vector Studio에서 저장한 버전이 있어 삭제하지 않았습니다.',
  'files.versionsUnlisted': '이 파일의 버전을 읽을 수 없어 파일을 삭제하지 않았습니다: {path}',
  'files.versionsNotBack': '파일은 되돌렸지만 버전은 되돌리지 못했습니다: {path}',
  'failure.other': '작업에 실패했습니다: {code} {path}',

  'fileStatus.line': '파일: {status}',
  'fileStatus.saved': '저장 완료',
  'fileStatus.opened': '열기 완료',
  'fileStatus.error': '오류 {code} {path}',
  'newer.file': '더 새로운 버전의 Vector Studio에서 저장한 파일이라 여기서 열 수 없습니다.',
  'newer.named':
    '“{name}” 파일은 더 새로운 버전의 Vector Studio에서 저장했습니다. 여기서 열 수 없으며 그대로 보관합니다.',
  'newer.stored':
    '더 새로운 버전의 Vector Studio에서 저장한 파일이라 열지 않았습니다. 저장본은 그대로 있습니다. 여기서 바꾼 내용은 저장되지 않으니 “새 파일”을 사용하세요.',
  'newer.otherTab':
    '다른 탭에서 더 새로운 버전의 Vector Studio가 이 파일을 저장했습니다. 그 저장본은 그대로 있습니다. 여기서 바꾼 내용은 저장되지 않으니 보관하려면 “파일 저장”을 사용하세요.',
  'persist.opening': '저장된 작업을 여는 중',
  'persist.on': '자동 저장 켜짐(이 브라우저)',
  'persist.earlier': '저장되지 않음: 전에 저장한 작업이 있습니다',
  'persist.otherTab': '저장되지 않음: 다른 탭에서 변경했습니다',
  'persist.failed': '저장되지 않음: {code} {path}',
  'persist.overwrite': '이 버전 저장',
  'persist.discard': '저장된 문서 버리기',

  'versions.title': '버전 기록',
  'versions.name': '버전 이름',
  'versions.add': '버전 추가',
  'versions.none': '아직 버전이 없습니다.',
  'versions.unread': '이 파일의 버전을 읽을 수 없습니다: {code}',
  'versions.restore': '복원',
  'versions.open': '새 파일로 열기',
  'versions.save': '파일로 저장',
  'versions.newNameFor': '새 이름: {name}',
  'versions.automatic': '자동',
  'versions.askRestore':
    '“{name}” 버전으로 복원할까요? 지금 캔버스에 있는 내용을 먼저 버전으로 보관합니다. 실행 취소 기록은 새로 시작됩니다.',
  'versions.askRestoreUnnamed':
    '이 버전으로 복원할까요? 지금 캔버스에 있는 내용을 먼저 버전으로 보관합니다. 실행 취소 기록은 새로 시작됩니다.',
  'versions.askDelete': '“{name}” 버전을 삭제할까요? 되돌릴 수 없습니다.',
  'versions.askDeleteUnnamed': '이 버전을 삭제할까요? 되돌릴 수 없습니다.',
  'versions.restored': '“{name}” 버전으로 복원했습니다.',
  'versions.restoredUnnamed': '이 버전으로 복원했습니다.',
  'versions.room':
    '이 브라우저에서 버전이 차지하는 용량: {size}. 파일마다 버전을 {count}개까지 보관합니다.',
  'versions.siteRoom': '이 사이트의 사용량: 브라우저가 허용한 {quota} 중 {used}.',
  'versions.busy': '다른 작업이 아직 진행 중입니다. 잠시 후 다시 시도하세요.',
  'versions.notSaving':
    '이 파일의 변경 내용이 이 브라우저에 저장되지 않고 있어 버전을 추가하거나 복원할 수 없습니다.',
  'versions.blank': '캔버스에 보관할 내용이 없습니다.',
  'versions.press': '그리기나 입력을 마친 다음 다시 복원하세요.',
  'versions.changed': '그사이 캔버스가 바뀌어 버전을 복원하지 않았습니다.',
  'versions.limit': '이 파일에는 버전이 50개 있습니다. 새로 추가하려면 하나를 삭제하세요.',
  'versions.noRoom':
    '브라우저에 이 버전을 저장할 공간이 부족합니다. 버전을 삭제하거나 파일을 디스크에 저장하세요.',
  'versions.noEntry': '이 파일은 아직 이 브라우저에 저장되지 않았습니다.',
  'versions.missing': '이 버전은 더 이상 이 브라우저에 없습니다.',
  'versions.newer': '더 새로운 버전의 Vector Studio에서 저장함',
  'versions.damaged': '이 버전을 읽을 수 없습니다',
  'versions.damagedBy': '이 버전을 읽을 수 없습니다: {code} {path}',

  'studio.left': '페이지, 아트보드, 레이어',
  'studio.right': '디자인',
  'studio.pages': '페이지',
  'studio.artboards': '아트보드',
  'studio.components': '컴포넌트',
  'studio.layers': '레이어',
  'view.group': '보기',
  'view.rulers': '눈금자',
  'view.rulersTitle': '눈금자 (Shift+R)',
  'view.grids': '그리드',
  'view.gridsTitle': '그리드: 캔버스 그리드와 레이아웃 그리드 (Ctrl+Shift+4)',
  'view.snap': '스냅',
  'view.snapping': '스냅',
  'view.snappingTitle': '스냅 (드래그하는 동안 Ctrl 또는 ⌘ 키를 누르고 있으면 잠시 꺼집니다)',
  'artboards.none': '아직 아트보드가 없습니다. F 키를 누르거나 프레임 도구에서 크기를 선택하세요.',
  'artboards.list': '아트보드',
  'artboards.name': '아트보드 이름',
  'sections.name': '섹션 이름',
  'presets.name': '프레임 크기 목록',
  'presets.heading': '프레임',
  'presets.hint': '캔버스에서 드래그하거나 크기를 선택하세요:',
  'preset.Desktop': '데스크톱',
  'preset.Laptop': '노트북',
  'preset.Tablet': '태블릿',
  'preset.Phone': '휴대전화',
  'preset.A4': 'A4',
  'preset.Letter': '레터 용지',
  'preset.Square': '정사각형',

  'status.layers.one': '레이어 {count}개',
  'status.layers.other': '레이어 {count}개',
  'status.selected': '{count}개 선택됨',
  'status.inside': '{name} 안에서 편집 중(Esc 키로 나가기)',
  'status.outline': '외곽선 보기',
  'status.outlineOff': '외곽선 보기 끄기',
  'status.commands': '명령',
  'status.shortcuts': '단축키',
  'shortcuts.title': '키보드 단축키',
  'commands.title': '명령 검색',
  'preferences.title': '환경설정',
  'preferences.language': '언어',
  'preferences.browser': '브라우저와 동일',
  'preferences.theme': '테마',
  'preferences.system': '시스템과 동일',
  'preferences.light': '밝게',
  'preferences.dark': '어둡게',
  'preferences.languageFixed':
    '이 페이지는 주소에서 언어를 정합니다. 선택한 언어는 저장되며, 주소에 언어가 없을 때 적용됩니다.',
  'preferences.themeFixed':
    '이 페이지는 주소에서 테마를 정합니다. 선택한 테마는 저장되며, 주소에 테마가 없을 때 적용됩니다.',

  'command.openFile': '파일 열기…',
  'command.files': '모든 파일 보기',
  'command.importSvg': 'SVG 가져오기…',
  'command.addPage': '페이지 추가',
  'command.duplicatePage': '페이지 복제',
  'command.removePage': '페이지 삭제',

  'guide.insecureTitle': '보안 주소로 이 페이지를 여세요',
  'guide.insecure':
    '캔버스에는 WebGPU가 필요하며, 브라우저는 보안 페이지에서만 WebGPU를 허용합니다. https:// 주소로 열거나, 같은 컴퓨터에서 http://localhost 또는 http://127.0.0.1 주소로 여세요.',
  'guide.noCanvas': '이 브라우저에서는 캔버스를 그릴 수 없습니다',
  'guide.noApi':
    '캔버스에는 WebGPU가 필요하지만 이 브라우저는 지원하지 않습니다. 컴퓨터에서 최신 Chrome 또는 Edge로 이 페이지를 여세요.',
  'guide.noStartTitle': '캔버스를 시작하지 못했습니다',
  'guide.noStart':
    'WebGPU가 시작되지 않았습니다. 페이지를 새로고침하세요. 그래도 안 되면 브라우저와 그래픽 드라이버를 업데이트하세요.',
  'guide.noAcceleration':
    '캔버스에는 그래픽 가속이 필요하지만 여기서는 사용할 수 없습니다. 컴퓨터에서 최신 Chrome 또는 Edge로 이 페이지를 여세요.',
  'guide.turnOnTitle': '그래픽 가속을 켜세요',
  'guide.turnOn':
    '브라우저가 그래픽 카드를 제공하지 않아 캔버스를 그릴 수 없습니다. 그래픽 가속이 꺼져 있을 가능성이 큽니다.',
  'guide.setting': '{setting} 설정을 켜세요.',
  'guide.search':
    '설정에서 {term} 또는 “가속” 항목을 검색해 그래픽 가속(또는 하드웨어 가속)을 켜세요.',
  'guide.firefox':
    '설정에서 {term} 항목을 검색해 {recommended} 선택을 해제한 다음 {setting} 항목을 선택하세요.',
  'guide.copyStep':
    '이 주소를 복사해 새 탭의 주소 표시줄에 붙여넣으세요. 브라우저는 페이지가 이 주소를 대신 여는 것을 허용하지 않습니다.',
  'guide.restart': '작업을 저장하고 브라우저를 다시 시작한 다음 이 페이지를 다시 여세요.',
  'guide.alreadyOn':
    '이미 켜져 있나요? 그래픽 드라이버를 업데이트하거나 Chrome, Edge 같은 다른 브라우저에서 이 페이지를 여세요.',
  'guide.copy': '주소 복사',
  'guide.copied': '복사됨',
  'guide.press': '{keys} 키를 누르세요',

  'star.title': '별',
  'star.group': '별',
  'star.points': '꼭짓점 개수',
  'star.innerRatio': '안쪽 비율',
  'star.cornerRadius': '모서리 반경',
  'star.none': '별을 하나 선택하세요',
  'star.create': '별 만들기',
  'pathData.heading': '패스 데이터',
  'pathData.text': '패스 데이터',
  'pathData.copy': '복사',
  'pathData.copied': '복사됨',
  'pathData.failed': '복사 실패: 텍스트를 선택하세요',
});

/** Gives a message of the studio, its places filled with `values`. */
export type StudioTranslate = (
  key: StudioMessageKey,
  values?: Readonly<Record<string, string | number>>,
) => string;

/** `StudioTranslate` over a table of messages. */
export const studioTranslate =
  (messages: StudioMessages): StudioTranslate =>
  (key, values) =>
    formatMessage(messages[key], values);

/**
 * What else the command search finds a command by: in another language its English name (V162-S5).
 * In English it needs nothing.
 */
export const englishKeywords = (
  messages: StudioMessages,
  name: string,
): Pick<HostCommand, 'keywords'> => (messages === STUDIO_EN ? {} : { keywords: [name] });
