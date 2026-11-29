import { findMatchHistoryRows, isInsideWidepeek } from '../../dom/selectors.ts';
import { computeHistoryEloDeltas } from '../../faceit/elo.ts';
import type { FaceitPlayerMatchStatRow } from '../../faceit/types.ts';
import { sendRuntimeMessage } from '../../lib/messaging.ts';
import { WIDEPEEK_THEME } from '../../ui/theme.ts';

const DELTA_BADGE_ATTR = 'data-widepeek-elo-delta';
const LAST30_ATTR = 'data-widepeek-last30';
const LAST30_DIVIDER_ID = 'widepeek-last30-divider';

export function clearHistoryEnhancements(): void {
  document.querySelectorAll(`[${DELTA_BADGE_ATTR}]`).forEach((el) => el.remove());
  document.getElementById(LAST30_DIVIDER_ID)?.remove();
  document.querySelectorAll<HTMLElement>(`[${LAST30_ATTR}]`).forEach((el) => {
    el.removeAttribute(LAST30_ATTR);
    el.style.backgroundColor = '';
  });
}

function rowHasNativeEloDelta(row: HTMLElement): boolean {
  const chunks: string[] = [];
  const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
  let node: Node | null = walker.nextNode();
  while (node) {
    if (!isInsideWidepeek(node.parentElement)) {
      const val = (node.textContent ?? '').trim();
      if (val) {
        chunks.push(val);
      }
    }
    node = walker.nextNode();
  }
  const joined = chunks.join(' ');
  return /[↑↓▲▼]\s*\d{1,3}\b/.test(joined) || /\b\d,\d{3}\s+[+-]?\d{1,3}\b/.test(joined);
}

function createActionButton(label: string, title: string): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = label;
  btn.title = title;
  btn.setAttribute('data-widepeek-root', 'true');
  btn.style.display = 'inline-flex';
  btn.style.alignItems = 'center';
  btn.style.justifyContent = 'center';
  btn.style.height = '22px';
  btn.style.padding = '0 7px';
  btn.style.borderRadius = '4px';
  btn.style.border = '1px solid rgba(255, 255, 255, 0.1)';
  btn.style.background = 'rgba(255, 255, 255, 0.03)';
  btn.style.color = WIDEPEEK_THEME.textSecondary;
  btn.style.fontSize = '10.5px';
  btn.style.fontWeight = '600';
  btn.style.cursor = 'pointer';
  btn.style.whiteSpace = 'nowrap';
  btn.style.transition = 'background-color 120ms ease, color 120ms ease, border-color 120ms ease';
  btn.addEventListener('mouseenter', () => {
    btn.style.background = 'rgba(255, 255, 255, 0.08)';
    btn.style.color = WIDEPEEK_THEME.textPrimary;
    btn.style.borderColor = 'rgba(255, 255, 255, 0.18)';
  });
  btn.addEventListener('mouseleave', () => {
    btn.style.background = 'rgba(255, 255, 255, 0.03)';
    btn.style.color = WIDEPEEK_THEME.textSecondary;
    btn.style.borderColor = 'rgba(255, 255, 255, 0.1)';
  });
  return btn;
}

export function enhanceMatchHistoryRows(
  rowsData: FaceitPlayerMatchStatRow[],
  options: { showEloDelta: boolean; highlightLast30: boolean; showActionButtons: boolean },
): void {
  const domRows = findMatchHistoryRows();
  if (domRows.length === 0) {
    return;
  }

  const deltas = computeHistoryEloDeltas(rowsData);
  const last30MatchIds = new Set(rowsData.slice(0, 30).map((r) => r.matchId));
  let lastHighlightedRow: HTMLElement | null = null;

  for (const { matchId, row } of domRows) {
    const isNativeTr = row.tagName === 'TR';
    const isCssTableRow = !isNativeTr && getComputedStyle(row).display === 'table-row';
    const wantCell = options.showEloDelta || options.showActionButtons;

    if (wantCell) {
      const nativeHasDelta = rowHasNativeEloDelta(row);
      const delta = options.showEloDelta && !nativeHasDelta ? deltas.get(matchId) : undefined;
      const existing = row.querySelector<HTMLElement>(`[${DELTA_BADGE_ATTR}]`);
      if (!existing && (delta !== undefined || options.showActionButtons)) {
        const group = document.createElement('span');
        group.setAttribute('data-widepeek-root', 'true');
        group.style.display = 'inline-flex';
        group.style.alignItems = 'center';
        group.style.gap = '6px';

        if (delta !== undefined) {
          const badge = document.createElement('span');
          badge.setAttribute('data-widepeek-root', 'true');
          const positive = delta >= 0;
          badge.textContent = positive ? `+${delta}` : `${delta}`;
          badge.style.display = 'inline-flex';
          badge.style.alignItems = 'center';
          badge.style.padding = '2px 7px';
          badge.style.borderRadius = '4px';
          badge.style.fontSize = '11px';
          badge.style.fontWeight = '600';
          badge.style.whiteSpace = 'nowrap';
          badge.style.fontFamily = WIDEPEEK_THEME.monoFamily;
          badge.style.fontVariantNumeric = 'tabular-nums';
          badge.style.color = positive ? WIDEPEEK_THEME.positive : WIDEPEEK_THEME.negative;
          badge.style.background = positive ? WIDEPEEK_THEME.positiveSoft : WIDEPEEK_THEME.negativeSoft;
          group.appendChild(badge);
        }

        if (options.showActionButtons) {
          const demoBtn = createActionButton('Demo ↓', 'Download CS2 demo');
          demoBtn.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (demoBtn.disabled) {
              return;
            }
            demoBtn.disabled = true;
            demoBtn.textContent = '...';
            void sendRuntimeMessage({ type: 'GET_MATCH_DEMO_URL', matchId })
              .then((url) => {
                if (url) {
                  window.open(url, '_blank', 'noopener,noreferrer');
                  demoBtn.textContent = 'Demo ✓';
                } else {
                  demoBtn.textContent = 'No demo';
                }
              })
              .catch(() => {
                demoBtn.textContent = 'Error';
              })
              .finally(() => {
                window.setTimeout(() => {
                  demoBtn.disabled = false;
                  demoBtn.textContent = 'Demo ↓';
                }, 2500);
              });
          });
          group.appendChild(demoBtn);

          const openBtn = createActionButton('↗', 'Open matchroom in new tab');
          openBtn.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            window.open(
              `https://www.faceit.com/en/cs2/room/${encodeURIComponent(matchId)}`,
              '_blank',
              'noopener,noreferrer',
            );
          });
          group.appendChild(openBtn);
        }

        if (isNativeTr) {
          const cell = document.createElement('td');
          cell.setAttribute(DELTA_BADGE_ATTR, 'true');
          cell.setAttribute('data-widepeek-root', 'true');
          cell.style.padding = '6px 10px';
          cell.style.textAlign = 'right';
          cell.appendChild(group);
          row.appendChild(cell);
        } else if (isCssTableRow) {
          const cell = document.createElement('div');
          cell.setAttribute(DELTA_BADGE_ATTR, 'true');
          cell.setAttribute('data-widepeek-root', 'true');
          cell.style.display = 'table-cell';
          cell.style.verticalAlign = 'middle';
          cell.style.padding = '0 10px';
          cell.style.textAlign = 'right';
          cell.appendChild(group);
          row.appendChild(cell);
        } else {
          group.setAttribute(DELTA_BADGE_ATTR, 'true');
          group.style.marginLeft = '8px';
          row.appendChild(group);
        }
      }
    } else {
      row.querySelector(`[${DELTA_BADGE_ATTR}]`)?.remove();
    }

    if (options.highlightLast30 && last30MatchIds.has(matchId)) {
      row.setAttribute(LAST30_ATTR, 'true');
      row.style.backgroundColor = 'rgba(255, 255, 255, 0.02)';
      lastHighlightedRow = row;
    } else if (row.hasAttribute(LAST30_ATTR)) {
      row.removeAttribute(LAST30_ATTR);
      row.style.backgroundColor = '';
    }
  }

  const existingDivider = document.getElementById(LAST30_DIVIDER_ID);
  if (options.highlightLast30 && lastHighlightedRow) {
    if (!existingDivider) {
      if (lastHighlightedRow.tagName === 'TR') {
        const tr = document.createElement('tr');
        tr.id = LAST30_DIVIDER_ID;
        tr.setAttribute('data-widepeek-root', 'true');
        const td = document.createElement('td');
        td.colSpan = 99;
        td.textContent = 'Last 30 CS2 matches';
        td.style.fontSize = '10.5px';
        td.style.fontWeight = '600';
        td.style.color = WIDEPEEK_THEME.textMuted;
        td.style.padding = '6px 10px';
        td.style.borderTop = '1px dashed rgba(255, 255, 255, 0.12)';
        td.style.borderBottom = '1px dashed rgba(255, 255, 255, 0.12)';
        td.style.background = 'rgba(255, 255, 255, 0.015)';
        tr.appendChild(td);
        lastHighlightedRow.insertAdjacentElement('afterend', tr);
      } else if (getComputedStyle(lastHighlightedRow).display !== 'table-row') {
        const divider = document.createElement('div');
        divider.id = LAST30_DIVIDER_ID;
        divider.setAttribute('data-widepeek-root', 'true');
        divider.textContent = 'Last 30 CS2 matches';
        divider.style.fontSize = '10.5px';
        divider.style.fontWeight = '600';
        divider.style.color = WIDEPEEK_THEME.textMuted;
        divider.style.padding = '6px 10px';
        divider.style.margin = '4px 0';
        divider.style.borderTop = '1px dashed rgba(255, 255, 255, 0.12)';
        lastHighlightedRow.insertAdjacentElement('afterend', divider);
      }
    }
  } else {
    existingDivider?.remove();
  }
}
