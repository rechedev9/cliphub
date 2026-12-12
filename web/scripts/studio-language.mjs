import fs from 'node:fs';
import path from 'node:path';
import ts from 'studio-typescript-parser';
import counts from '../lib/studio-counts.json' with { type: 'json' };

const folder = path.join(import.meta.dirname, '../locales');
const attrs = /^(?:what|sentence|label|title|subtitle|description|placeholder|alt|aria-label|aria-description|aria-valuetext|emptyText|hint|tooltip|message|actionLabel|caption|helperText|summary|heading|detail|emptyTitle|emptyDescription|eyebrow|kicker|text|prompt|confirmLabel|cancelLabel|fallback|searchPlaceholder|emptyLabel|note|body)$/i;
const catalogs = new WeakMap();

function catalog(loader) {
  loader.addContextDependency(folder);
  if (!catalogs.has(loader._compilation)) {
    const files = [];
    const messages = new Map();
    for (const file of fs.readdirSync(folder).filter((name) => name.endsWith('.json'))) {
      const location = path.join(folder, file);
      files.push(location);
      for (const [source, translations] of Object.entries(JSON.parse(fs.readFileSync(location, 'utf8')))) {
        messages.set(source, translations);
      }
    }
    catalogs.set(loader._compilation, { messages, files });
  }
  const { files, messages } = catalogs.get(loader._compilation);
  for (const file of files) loader.addDependency(file);
  return messages;
}

function isCopy(node) {
  const parent = node.parent;
  if (ts.isJsxText(node)) return true;
  if (ts.isStringLiteralLike(node) && /^[a-z]+$/.test(node.text) && !ts.isJsxAttribute(parent)
    && !ts.isJsxExpression(parent)) return false;
  if (ts.isCallExpression(parent) && ['cn', 'cva', 'require', 'import', 'fetch', 'plural', 'studioCount', 'studioText'].includes(parent.expression.getText())) return false;
  if (ts.isJsxAttribute(parent)) {
    if (parent.name.getText() === 'kind') return parent.parent.parent.tagName.getText() === 'RecordHeader';
    return attrs.test(parent.name.getText());
  }
  if (ts.isJsxExpression(parent) && ts.isJsxAttribute(parent.parent)) return attrs.test(parent.parent.name.getText());
  if (parent.name === node || ts.isLiteralTypeNode(parent) || ts.isCaseClause(parent)
    || ts.isElementAccessExpression(parent) || ts.isImportDeclaration(parent)
    || ts.isExportDeclaration(parent) || ts.isTaggedTemplateExpression(parent)) return false;
  if (ts.isBinaryExpression(parent) && ['===', '!==', '==', '!='].includes(parent.operatorToken.getText())) return false;
  if (ts.isPropertyAssignment(parent) && /^(id|key|value|code|href|type|kind|path|className|slug|event|status|action|testId)$/.test(parent.name.getText())) return false;
  return true;
}

function countExpression(node) {
  if (!ts.isConditionalExpression(node) || !ts.isBinaryExpression(node.condition)) return null;
  const { left, operatorToken, right } = node.condition;
  if (operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken || right.getText() !== '1') return null;
  if (!ts.isStringLiteral(node.whenTrue) || !ts.isStringLiteral(node.whenFalse)) return null;
  const one = node.whenTrue.text;
  if (!Object.hasOwn(counts, one) || counts[one][0] !== node.whenFalse.text) return null;
  return '__studioCount((' + left.getText() + '),' + JSON.stringify(one) + ')';
}

export default function studioLanguageLoader(source) {
  const messages = catalog(this);
  const component = path.relative(path.dirname(folder), this.resourcePath).split(path.sep).join('/');
  const file = ts.createSourceFile(this.resourcePath, source, ts.ScriptTarget.Latest, true);
  const edits = [];
  let usesCounts = false;
  function visit(node) {
    const count = countExpression(node);
    if (count) {
      usesCounts = true;
      edits.push({ start: node.getStart(), end: node.end, call: count });
      return;
    }
    const jsx = ts.isJsxText(node);
    const template = ts.isTemplateExpression(node);
    if ((jsx || template || ts.isStringLiteralLike(node)) && isCopy(node)) {
      const raw = template
        ? node.head.text + node.templateSpans.map((span, i) => '{' + i + '}' + span.literal.text).join('')
        : node.text;
      const key = jsx ? raw.trim().replace(/\s*\n\s*/g, ' ') : raw;
      const translations = messages.get(component + '::' + key) ?? messages.get(key);
      if (translations) {
        const args = [key, ...translations].map((s) => JSON.stringify(s));
        if (template) {
          for (const span of node.templateSpans) {
            const start = span.expression.getStart();
            const offset = edits.length;
            visit(span.expression);
            args.push('(' + apply(start, span.expression.end, edits.splice(offset)) + ')');
          }
        }
        let call = '__studioText(' + args.join(',') + ')';
        if (jsx || ts.isJsxAttribute(node.parent)) call = '{' + call + '}';
        const start = jsx ? node.pos + raw.length - raw.trimStart().length : node.getStart();
        const end = jsx ? node.pos + raw.trimEnd().length : node.end;
        edits.push({ start, end, call });
        return;
      }
    }
    ts.forEachChild(node, visit);
  }
  function apply(start, end, changes) {
    let output = '';
    for (const change of changes) {
      output += source.slice(start, change.start) + change.call;
      start = change.end;
    }
    return output + source.slice(start, end);
  }
  visit(file);
  if (!edits.length) return source;
  const names = usesCounts ? 'studioText as __studioText, studioCount as __studioCount' : 'studioText as __studioText';
  return apply(0, source.length, edits) + "\nimport { " + names + " } from '@/lib/studio-language';\n";
}
