import { isReadyUpLabel } from './accept-labels.ts';
import { isElementInteractive, isInsideWidepeek } from './selectors.ts';

const EXCLUDED_CONTEXT_RE =
  /(cookie|consent|gdpr|privacy|tracking|newsletter|subscri|terms|agreement|policy|invit|friend|amig|request|solicitud|anfrage|demande)/i;

const READY_CHECK_SIGNAL_RE =
  /(\bmatch\b|partida|partie|partita|\bspiel\b|матч|maç|mecz|wedstrijd|\b\d{1,2}:[0-5]\d\b|\b\d{1,2}\s*\/\s*10\b)/i;

const MODAL_CLASS_RE = /(modal|dialog|popup|overlay|portal|backdrop)/i;

const MAX_ANCESTOR_DEPTH = 30;
const CONTEXT_TEXT_LIMIT = 1200;

export function isExcludedReadyContext(containerText: string): boolean {
  return EXCLUDED_CONTEXT_RE.test(containerText.replace(/\s+/g, ' ').slice(0, CONTEXT_TEXT_LIMIT));
}

export function hasReadyCheckSignal(containerText: string): boolean {
  return READY_CHECK_SIGNAL_RE.test(containerText.replace(/\s+/g, ' ').slice(0, CONTEXT_TEXT_LIMIT));
}

export function looksLikeModalClass(className: string): boolean {
  return MODAL_CLASS_RE.test(className);
}

export function evaluateModalContextChain(contexts: readonly string[]): boolean {
  for (const text of contexts) {
    if (isExcludedReadyContext(text)) {
      return false;
    }
    if (hasReadyCheckSignal(text)) {
      return true;
    }
  }
  return false;
}

function nextAncestor(node: HTMLElement): HTMLElement | null {
  if (node.parentElement) {
    return node.parentElement;
  }
  const root = node.getRootNode();
  if (root instanceof ShadowRoot && root.host instanceof HTMLElement) {
    return root.host;
  }
  return null;
}

function isModalContainer(node: HTMLElement): boolean {
  const role = node.getAttribute('role');
  if (role === 'dialog' || role === 'alertdialog' || node.getAttribute('aria-modal') === 'true') {
    return true;
  }
  if (looksLikeModalClass(typeof node.className === 'string' ? node.className : '')) {
    return true;
  }
  return getComputedStyle(node).position === 'fixed';
}

function collectModalContexts(el: HTMLElement, rootDoc: Document): string[] {
  const contexts: string[] = [];
  let node: HTMLElement | null = el;
  for (let depth = 0; node && depth < MAX_ANCESTOR_DEPTH; depth += 1) {
    if (node === rootDoc.body || node === rootDoc.documentElement) {
      break;
    }
    if (isModalContainer(node)) {
      contexts.push(node.textContent ?? '');
    }
    node = nextAncestor(node);
  }
  if (contexts.length === 0 && window.self !== window.top && rootDoc.body) {
    contexts.push(rootDoc.body.textContent ?? '');
  }
  return contexts;
}

function collectButtonCandidates(root: Document | ShadowRoot, out: HTMLElement[]): void {
  const buttons = root.querySelectorAll<HTMLElement>('button, [role="button"]');
  for (const btn of buttons) {
    out.push(btn);
  }
  const allElements = root.querySelectorAll<HTMLElement>('*');
  for (const el of allElements) {
    if (el.shadowRoot && !isInsideWidepeek(el)) {
      collectButtonCandidates(el.shadowRoot, out);
    }
  }
}

function controlLabel(el: HTMLElement): string {
  const text = (el.textContent ?? '').trim();
  return text.length > 0 ? text : (el.getAttribute('aria-label') ?? el.getAttribute('title') ?? '');
}

export function findReadyCheckButton(root: Document): HTMLElement | null {
  const candidates: HTMLElement[] = [];
  collectButtonCandidates(root, candidates);
  for (const candidate of candidates) {
    if (!isReadyUpLabel(controlLabel(candidate))) {
      continue;
    }
    if (isInsideWidepeek(candidate) || !isElementInteractive(candidate)) {
      continue;
    }
    const contexts = collectModalContexts(candidate, root);
    if (!evaluateModalContextChain(contexts)) {
      continue;
    }
    return candidate;
  }
  return null;
}
