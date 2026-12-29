import type { EN_WORDS } from './messages-en.js';

/**
 * The Korean words (V162-L7), in the order of messages-en.ts. The terms are those of the contract's
 * glossary (section 3) and of its record: nouns for names, the `-습니다` form for sentences, and no
 * particle after a place.
 */
export const KO_WORDS: Readonly<Record<keyof typeof EN_WORDS, string>> = {
  // Tools.
  'tool.select': '선택',
  'tool.scale': '크기 조절',
  'tool.hand': '손',
  'tool.rectangle': '사각형',
  'tool.ellipse': '타원',
  'tool.line': '선',
  'tool.frame': '프레임',
  'tool.path': '펜',
  'tool.text': '텍스트',
  'tool.pencil': '연필',
  'tool.polygon': '다각형',
  'tool.star': '별',
  'tool.eyedropper': '스포이트',

  // Actions.
  'action.group': '그룹 만들기',
  'action.mask': '마스크로 사용',
  'action.ungroup': '그룹 해제',
  'action.undo': '실행 취소',
  'action.redo': '다시 실행',
  'action.delete': '삭제',
  'action.toggle-closed': '패스 열기 또는 닫기',
  'action.zoom-in': '확대',
  'action.zoom-out': '축소',
  'action.zoom-fit': '화면에 맞추기',
  'action.zoom-selection': '선택 항목에 맞추기',
  'action.zoom-actual': '100%로 보기',
  'action.create-symbol': '컴포넌트 만들기',
  'action.create-instance': '인스턴스 만들기',
  'action.detach': '인스턴스 분리',

  // The two plain toolbar rows.
  'row.tool.select': '선택',
  'row.tool.scale': '크기 조절',
  'row.tool.hand': '손',
  'row.tool.rectangle': '사각형',
  'row.tool.ellipse': '타원',
  'row.tool.polygon': '다각형',
  'row.tool.line': '선',
  'row.tool.frame': '프레임',
  'row.tool.path': '펜',
  'row.tool.pencil': '연필',
  'row.tool.text': '텍스트',
  'row.tool.eyedropper': '스포이트',
  'row.group': '그룹',
  'row.mask': '마스크',
  'row.ungroup': '그룹 해제',
  'row.undo': '실행 취소',
  'row.redo': '다시 실행',
  'row.delete': '삭제',
  'row.toggle-closed': '패스 열기/닫기',
  'row.zoom-in': '확대',
  'row.zoom-out': '축소',
  'row.zoom-fit': '화면 맞춤',
  'row.zoom-selection': '선택 항목',
  'row.zoom-actual': '100%',
  'row.create-symbol': '컴포넌트',
  'row.create-instance': '인스턴스',
  'row.detach': '분리',

  // The toolbars' groups.
  'toolbar.tools': '도구 모음',
  'toolbar.tool': '도구',
  'toolbar.history': '작업 기록',
  'toolbar.grouping': '그룹',
  'toolbar.components': '컴포넌트',
  'toolbar.edit': '편집',
  'toolbar.boolean': '부울',
  'toolbar.image': '이미지',
  'toolbar.polygon': '다각형',
  'toolbar.zoom': '확대/축소',
  'toolbar.viewAndComponents': '보기 및 컴포넌트',

  // The studio toolbar's other controls and the zoom menu.
  'toolbar.union': '선택 항목 합치기',
  'toolbar.subtract': '선택 항목 빼기',
  'toolbar.intersect': '선택 항목 교차하기',
  'toolbar.exclude': '겹친 부분 제외하기',
  'toolbar.placeImage': '이미지 넣기',
  'toolbar.sides': '변 개수',
  'zoom.title': '확대/축소',
  'zoom.outlines': '외곽선 보기',
  'zoom.pixelGrid': '픽셀 그리드',

  // The studio toolbar's notices.
  'notice.colourCopied': '복사됨: {colour}',
  'notice.filesSkipped': '건너뜀: {files}',
  'notice.filesNotPlaced': '넣지 못함({reason}): {files}',
  'notice.copied': '{format} 형식으로 복사했습니다',
  'notice.copiedWithNote': '{format} 형식으로 복사했습니다. {note}',
  'notice.copiedCssNotes.one':
    'CSS 형식으로 복사했습니다. CSS로 표현할 수 없는 내용은 텍스트의 메모 1개에 적혀 있습니다',
  'notice.copiedCssNotes.other':
    'CSS 형식으로 복사했습니다. CSS로 표현할 수 없는 내용은 텍스트의 메모 {count}개에 적혀 있습니다',
  'notice.copyCssEmpty': 'CSS 형식으로 복사할 내용이 없습니다',
  'notice.copyEmpty':
    '{format} 형식으로 복사할 내용이 없습니다. 선택 항목에 그려지는 것이 없습니다',
  'notice.copyFailed': '{format} 형식으로 복사하지 못했습니다: {reason}',
  'notice.unknownError': '알 수 없는 오류',

  // Sentences for refused commands.
  'refusal.booleanUnsupported':
    '부울 연산에는 상위 레이어가 같고 화면에 보이는 도형(사각형, 타원, 패스, 별, 부울)이 두 개 이상 필요하며, 마스크는 포함할 수 없습니다',
  'refusal.booleanEmpty': '부울 연산의 결과가 비어 있어 아무것도 바꾸지 않았습니다',
  'refusal.booleanTooLarge':
    '부울 연산을 하기에는 너무 복잡합니다(세그먼트 4,096개 또는 교차점 16,384개 초과)',
  'refusal.booleanFailed': '부울 연산에 실패하여 아무것도 바꾸지 않았습니다',
  'refusal.componentInItself': '컴포넌트 안에 그 컴포넌트를 넣을 수 없습니다.',
  'refusal.componentNested':
    '컴포넌트 안에 다른 컴포넌트를 넣을 수 없습니다. 그 컴포넌트의 인스턴스를 사용하세요.',
  'refusal.componentNeeded': '컴포넌트가 필요합니다.',
  'refusal.componentInvalid': '이 내용에 올바르지 않은 컴포넌트가 있습니다.',
  'refusal.effectLimit':
    '레이어 하나에 효과는 최대 8개까지, 레이어 흐림과 배경 흐림은 각각 하나까지 넣을 수 있습니다',
  'refusal.outlineNoStroke': '이 레이어에는 패스로 바꿀 윤곽선이 없습니다',
  'refusal.outlineTooLarge': '이 윤곽선은 너무 복잡하여 패스로 바꿀 수 없습니다',
  'refusal.outlineFailed': '이 윤곽선을 패스로 바꾸지 못하여 아무것도 바꾸지 않았습니다',

  // The panels' shared fields.
  'field.mixed': '여러 값',
  'spacing.letterSpacing': '자간',
  'spacing.lineHeight': '줄 높이',
  'spacing.percent': '퍼센트',
  'spacing.unitButton': '{field} 단위: {unit}',
  'spacing.showIn': '{unit} 단위로 보기',
  'spacing.changeTo': '{unit} 단위로 바꾸기',
  'spacing.severalSizes': '텍스트의 글꼴 크기가 여러 가지입니다',

  // Import and export.
  'import.noFile': 'SVG 파일이 없습니다',
  'import.done.one': '가져옴: {name}',
  'import.done.other': '파일 {count}개를 가져왔습니다',
  'import.skipped': '건너뜀: {names}',
  'import.fileFailed': '실패: {name} ({reason})',
  'import.failed': '가져오기 실패: {reason}',
  'export.svgWithoutBlur.one':
    'SVG에는 배경 흐림이 포함되지 않습니다(레이어 1개). 유지하려면 PNG를 사용하세요.',
  'export.svgWithoutBlur.other':
    'SVG에는 배경 흐림이 포함되지 않습니다(레이어 {count}개). 유지하려면 PNG를 사용하세요.',
};
