import { WIDEPEEK_SHADOW_BASE_CSS, WIDEPEEK_THEME } from '../../ui/theme.ts';

const HOST_ID = 'widepeek-ready-up-prompt';
const PROMPT_TOP_PX = 76;

export interface ReadyUpPrompt {
  setText: (title: string, detail: string) => void;
  hideCancel: () => void;
  close: () => void;
}

const PROMPT_CSS = `
.wp-ready {
  position: fixed;
  top: ${PROMPT_TOP_PX}px;
  left: 0;
  right: 0;
  margin: 0 auto;
  width: max-content;
  max-width: calc(100vw - 32px);
  z-index: 2147483001;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  background: ${WIDEPEEK_THEME.surfaceElevated};
  border: 1px solid ${WIDEPEEK_THEME.borderStrong};
  border-radius: 8px;
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.65);
}
.wp-ready-text { display: flex; flex-direction: column; gap: 2px; min-width: 200px; }
.wp-ready-title { font-size: 13px; font-weight: 700; color: ${WIDEPEEK_THEME.textPrimary}; }
.wp-ready-detail { font-size: 12px; color: ${WIDEPEEK_THEME.textSecondary}; font-family: ${WIDEPEEK_THEME.numericFamily}; font-variant-numeric: tabular-nums; }
.wp-ready-cancel {
  border: 1px solid ${WIDEPEEK_THEME.negative};
  background: ${WIDEPEEK_THEME.negativeSoft};
  color: ${WIDEPEEK_THEME.negative};
  font-size: 12px;
  font-weight: 700;
  padding: 5px 10px;
  border-radius: 6px;
  cursor: pointer;
}
`;

function readTopDocument(): Document | null {
  try {
    return window.top?.document ?? null;
  } catch {
    return null;
  }
}

function visibleTopDocument(): Document | null {
  const topDoc = readTopDocument();
  if (topDoc?.body) {
    return topDoc;
  }
  return document.body ? document : null;
}

export function openReadyUpPrompt(title: string, detail: string, onCancel: () => void): ReadyUpPrompt | null {
  const doc = visibleTopDocument();
  if (!doc) {
    return null;
  }
  doc.getElementById(HOST_ID)?.remove();
  const host = doc.createElement('div');
  host.id = HOST_ID;
  host.setAttribute('data-widepeek-root', 'true');
  const shadow = host.attachShadow({ mode: 'open' });
  const style = doc.createElement('style');
  style.textContent = `${WIDEPEEK_SHADOW_BASE_CSS}\n${PROMPT_CSS}`;
  const card = doc.createElement('div');
  card.className = 'wp-ready';
  card.setAttribute('role', 'status');
  const text = doc.createElement('div');
  text.className = 'wp-ready-text';
  const titleEl = doc.createElement('span');
  titleEl.className = 'wp-ready-title';
  const detailEl = doc.createElement('span');
  detailEl.className = 'wp-ready-detail';
  text.append(titleEl, detailEl);
  const cancel = doc.createElement('button');
  cancel.type = 'button';
  cancel.className = 'wp-ready-cancel';
  cancel.textContent = 'Cancel';
  cancel.addEventListener('click', onCancel);
  card.append(text, cancel);
  shadow.append(style, card);
  doc.body.appendChild(host);

  const setText = (nextTitle: string, nextDetail: string) => {
    titleEl.textContent = nextTitle;
    detailEl.textContent = nextDetail;
  };
  setText(title, detail);
  return {
    setText,
    hideCancel: () => cancel.remove(),
    close: () => host.remove(),
  };
}
