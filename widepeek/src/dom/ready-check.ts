import { isReadyUpLabel } from './accept-labels.ts';
import { isElementInteractive, isInsideWidepeek } from './selectors.ts';

const EXCLUDED_CONTEXT_RE =
  /(cookie|consent|gdpr|privacy|tracking|newsletter|subscri|terms|agreement|policy|invit|friend|amig|request|solicitud|anfrage|demande)/i;

const READY_CHECK_SIGNAL_RE =
  /(\bmatch\b|partida|partie|partita|\bspiel\b|матч|maç|mecz|wedstrijd|\b\d{1,2}:[0-5]\d\b)/i;

const MODAL_CLASS_RE = /(modal|dialog|popup|overlay|portal|backdrop)/i;

const MAX_ANCESTOR_DEPTH = 30;
const CONTEXT_TEXT_LIMIT = 800;

export function isExcludedReadyContext(containerText: string): boolean {
  return EXCLUDED_CONTEXT_RE.test(containerText.replace(/\s+/g, ' ').slice(0, CONTEXT_TEXT_LIMIT));
}

export function hasReadyCheckSignal(containerText: string): boolean {
  return READY_CHECK_SIGNAL_RE.test(containerText.replace(/\s+/g, ' ').slice(0, CONTEXT_TEXT_LIMIT));
}

export function looksLikeModalClass(className: string): boolean {
  return MODAL_CLASS_RE.test(className);
}

function modalAncestor(el: HTMLElement): HTMLElement | null {
  let node: HTMLElement | null = el;
  for (let depth = 0; node && depth < MAX_ANCESTOR_DEPTH; depth += 1) {
    const role = node.getAttribute('role');
    if (role === 'dialog' || role === 'alertdialog' || node.getAttribute('aria-modal') === 'true') {
      return node;
    }
    if (looksLikeModalClass(typeof node.className === 'string' ? node.className : '')) {
      return node;
    }
    if (getComputedStyle(node).position === 'fixed') {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}

function controlLabel(el: HTMLElement): string {
  const text = (el.textContent ?? '').trim();
  return text.length > 0 ? text : (el.getAttribute('aria-label') ?? el.getAttribute('title') ?? '');
}

export function findReadyCheckButton(root: Document): HTMLElement | null {
  const candidates = root.querySelectorAll<HTMLElement>('button, [role="button"]');
  for (const candidate of candidates) {
    if (!isReadyUpLabel(controlLabel(candidate))) {
      continue;
    }
    if (isInsideWidepeek(candidate) || !isElementInteractive(candidate)) {
      continue;
    }
    const container = modalAncestor(candidate);
    const containerText = container?.textContent ?? '';
    if (!container || isExcludedReadyContext(containerText) || !hasReadyCheckSignal(containerText)) {
      continue;
    }
    return candidate;
  }
  return null;
}
