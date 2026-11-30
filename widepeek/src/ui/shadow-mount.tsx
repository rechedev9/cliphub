import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { WIDEPEEK_SHADOW_BASE_CSS } from './theme.ts';

export interface MountedShadowWidget {
  host: HTMLDivElement;
  update: (node: React.ReactNode) => void;
  unmount: () => void;
}

export type ShadowMountPosition = 'prepend' | 'append' | 'before' | 'after' | 'fixed';

export function mountShadowWidget(
  id: string,
  target: HTMLElement,
  position: ShadowMountPosition,
  initialNode: React.ReactNode,
  extraCss = '',
): MountedShadowWidget {
  const existing = document.querySelector<HTMLDivElement>(`[data-widepeek-id="${id}"]`);
  if (existing) {
    existing.remove();
  }

  const host = document.createElement('div');
  host.setAttribute('data-widepeek-root', 'true');
  host.setAttribute('data-widepeek-id', id);
  if (position === 'fixed') {
    host.style.position = 'fixed';
    host.style.zIndex = '2147483000';
    host.style.top = '0';
    host.style.left = '0';
    host.style.width = '0';
    host.style.height = '0';
  } else {
    const targetStyle = getComputedStyle(target);
    const isHorizontalFlexRow =
      position === 'append' &&
      targetStyle.display.includes('flex') &&
      !targetStyle.flexDirection.startsWith('column') &&
      targetStyle.flexWrap === 'nowrap';
    if (isHorizontalFlexRow) {
      host.style.display = 'inline-flex';
      host.style.width = 'auto';
      host.style.flex = '0 1 auto';
      host.style.minWidth = '0';
      host.style.maxWidth = '100%';
    } else {
      host.style.display = 'block';
      host.style.width = '100%';
      host.style.flex = '0 0 100%';
    }
  }

  if (position === 'prepend') {
    target.prepend(host);
  } else if (position === 'before') {
    target.insertAdjacentElement('beforebegin', host);
  } else if (position === 'after') {
    target.insertAdjacentElement('afterend', host);
  } else {
    target.appendChild(host);
  }

  const shadow = host.attachShadow({ mode: 'open' });
  const styleEl = document.createElement('style');
  styleEl.textContent = `${WIDEPEEK_SHADOW_BASE_CSS}\n${extraCss}`;
  shadow.appendChild(styleEl);

  const mountNode = document.createElement('div');
  shadow.appendChild(mountNode);

  const root: Root = createRoot(mountNode);
  root.render(initialNode);

  return {
    host,
    update: (node: React.ReactNode) => {
      root.render(node);
    },
    unmount: () => {
      root.unmount();
      host.remove();
    },
  };
}
