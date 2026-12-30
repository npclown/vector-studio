import ts from 'typescript';
import { EN_MESSAGES } from '../../packages/ui/src/index.js';
import { latinWords } from './v162-words.js';

// V-162 contract, V162-A02 (1): the words that a source file shows without the catalogue.

/** What holds a word (V162-A02): L3's attributes, and the fields' and tables' names. */
const WORDED = new Set([
  ...['aria-label', 'aria-description', 'aria-valuetext', 'title', 'placeholder', 'alt'],
  ...['caption', 'names', 'label', 'heading', 'empty', 'legend', 'line', 'lines'],
]);

/** The bare words of a source file: JSX text and what is given to `WORDED`. */
export function bareWords(
  file: string,
  source: string,
  catalogue: Readonly<Record<string, string>> = EN_MESSAGES,
): string[] {
  const found: string[] = [];
  // A table may give a key of the catalogue as a name; on an element it would be shown as it stands.
  let keys = false;
  const report = (text: string) => {
    if (!keys || !Object.hasOwn(catalogue, text)) found.push(...latinWords(text));
  };
  const texts = (node: ts.Node): void => {
    // The key of a message: `t('…')` and `messages['…']`; the values of its places are looked at.
    if (ts.isCallExpression(node) && node.expression.getText() === 't') {
      node.arguments.slice(1).forEach(texts);
    } else if (ts.isCallExpression(node) && node.expression.getText() === 'optionNames') {
      // It answers messages; its arguments are parts of their keys.
      return;
    } else if (ts.isElementAccessExpression(node)) texts(node.expression);
    else if (ts.isStringLiteralLike(node)) report(node.text);
    else if (ts.isTemplateExpression(node)) {
      report(node.head.text);
      for (const span of node.templateSpans) {
        texts(span.expression);
        report(span.literal.text);
      }
      // A compared word is not shown.
    } else if (ts.isBinaryExpression(node) && /^[!=]==?$/u.test(node.operatorToken.getText())) {
      return;
    } else ts.forEachChild(node, texts);
  };
  /** The texts a child `{…}` can show; elements in it are visited by themselves. */
  const shown = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node)) report(node.text);
    else if (ts.isTemplateExpression(node)) {
      report(node.head.text);
      for (const span of node.templateSpans) {
        shown(span.expression);
        report(span.literal.text);
      }
    } else if (ts.isConditionalExpression(node)) {
      shown(node.whenTrue);
      shown(node.whenFalse);
    } else if (ts.isBinaryExpression(node)) {
      if (/^(?:\?\?|\|\||\+)$/u.test(node.operatorToken.getText())) shown(node.left);
      if (/^(?:\?\?|\|\||&&|\+)$/u.test(node.operatorToken.getText())) shown(node.right);
    } else if (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isNonNullExpression(node)
    ) {
      shown(node.expression);
    } else if (ts.isCallExpression(node) && node.expression.getText() === 't') texts(node);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isJsxText(node)) report(node.text);
    if (ts.isJsxExpression(node) && !ts.isJsxAttribute(node.parent) && node.expression) {
      shown(node.expression);
    }
    if (ts.isJsxAttribute(node) || ts.isPropertyAssignment(node)) {
      const name = ts.isStringLiteral(node.name) ? node.name.text : node.name.getText();
      keys = ts.isPropertyAssignment(node);
      if (WORDED.has(name) && node.initializer !== undefined) texts(node.initializer);
      keys = false;
    }
    ts.forEachChild(node, visit);
  };
  const kind = file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind));
  return found;
}
