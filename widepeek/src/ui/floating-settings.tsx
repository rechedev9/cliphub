import { useEffect, useRef, useState } from 'react';
import type { EncountersIndexStatus } from '../faceit/types';
import { clampNumber, type WidepeekSettings } from '../storage/settings';
import { SettingsPanel, WidepeekLogo } from './settings-panel';
import { WIDEPEEK_THEME } from './theme';

export interface FloatingSettingsProps {
  settings: WidepeekSettings;
  onChange: (next: WidepeekSettings) => void;
  encountersStatus: EncountersIndexStatus | null;
  onResyncEncounters: () => void;
  version: string;
}

const DRAG_THRESHOLD_PX = 6;
const MIN_Y_PERCENT = 8;
const MAX_Y_PERCENT = 92;

interface DragSession {
  pointerId: number;
  startY: number;
  startPercent: number;
  currentPercent: number;
  didDrag: boolean;
}

const FLOATING_CSS = `
.wp-fab {
  position: fixed;
  right: 0;
  z-index: 2147483640;
  transform: translateY(-50%);
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 7px 6px 6px;
  border-top-left-radius: 7px;
  border-bottom-left-radius: 7px;
  border-top-right-radius: 0;
  border-bottom-right-radius: 0;
  border: 1px solid rgba(255, 255, 255, 0.11);
  border-right: none;
  background: rgba(20, 20, 22, 0.88);
  backdrop-filter: blur(8px);
  color: ${WIDEPEEK_THEME.textPrimary};
  box-shadow: -4px 6px 18px rgba(0, 0, 0, 0.45);
  opacity: 0.78;
  touch-action: none;
  user-select: none;
}
.wp-fab:hover {
  opacity: 1;
  background: rgba(27, 28, 32, 0.96);
  border-color: ${WIDEPEEK_THEME.accentBorder};
  box-shadow: -4px 6px 22px rgba(0, 0, 0, 0.65);
}
.wp-fab:focus-visible {
  opacity: 1;
  outline: 2px solid ${WIDEPEEK_THEME.accent};
  outline-offset: -2px;
}
.wp-drawer-backdrop {
  position: fixed;
  inset: 0;
  z-index: 2147483645;
  background: rgba(10, 11, 14, 0.56);
  backdrop-filter: blur(4px);
}
.wp-drawer {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  z-index: 2147483646;
  width: 380px;
  max-width: 92vw;
  background: ${WIDEPEEK_THEME.surfacePrimary};
  border-left: 1px solid ${WIDEPEEK_THEME.borderSubtle};
  box-shadow: -12px 0 36px rgba(0, 0, 0, 0.55);
  display: flex;
  flex-direction: column;
}
`;

export function FloatingSettings({
  settings,
  onChange,
  encountersStatus,
  onResyncEncounters,
  version,
}: FloatingSettingsProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [dragYPercent, setDragYPercent] = useState<number | null>(null);
  const dragRef = useRef<DragSession | null>(null);
  const suppressClickRef = useRef(false);
  const fabRef = useRef<HTMLButtonElement | null>(null);
  const drawerRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  const visible = settings.features.floatingSettingsButton;

  useEffect(() => {
    if (!visible && isOpen) {
      setIsOpen(false);
    }
  }, [visible, isOpen]);

  useEffect(() => {
    if (isOpen) {
      wasOpenRef.current = true;
      const frame = window.requestAnimationFrame(() => {
        const drawer = drawerRef.current;
        if (!drawer) {
          return;
        }
        const firstFocusable = drawer.querySelector<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        (firstFocusable ?? drawer).focus();
      });
      return () => {
        window.cancelAnimationFrame(frame);
      };
    }
    if (wasOpenRef.current) {
      wasOpenRef.current = false;
      if (visible) {
        fabRef.current?.focus();
      }
    }
    return undefined;
  }, [isOpen, visible]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
        return;
      }
      if (event.key !== 'Tab') {
        return;
      }
      const drawer = drawerRef.current;
      if (!drawer) {
        return;
      }
      const focusables = Array.from(
        drawer.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusables.length === 0) {
        event.preventDefault();
        drawer.focus();
        return;
      }
      const root = drawer.getRootNode();
      const active =
        root instanceof ShadowRoot || root instanceof Document
          ? root.activeElement
          : document.activeElement;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey) {
        if (!active || active === first || active === drawer || !drawer.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (!active || active === last || !drawer.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen]);

  if (!visible) {
    return null;
  }

  const baseYPercent = clampNumber(
    settings.floatingButtonYPercent,
    MIN_Y_PERCENT,
    MAX_Y_PERCENT,
    78,
  );
  const yPercent = dragYPercent ?? baseYPercent;

  const handlePointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) {
      return;
    }
    dragRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startPercent: baseYPercent,
      currentPercent: baseYPercent,
      didDrag: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const session = dragRef.current;
    if (!session || session.pointerId !== event.pointerId) {
      return;
    }
    const deltaY = event.clientY - session.startY;
    if (!session.didDrag && Math.abs(deltaY) <= DRAG_THRESHOLD_PX) {
      return;
    }
    session.didDrag = true;
    const viewportHeight = Math.max(window.innerHeight, 1);
    const nextPercent = clampNumber(
      session.startPercent + (deltaY / viewportHeight) * 100,
      MIN_Y_PERCENT,
      MAX_Y_PERCENT,
      session.startPercent,
    );
    session.currentPercent = nextPercent;
    setDragYPercent(nextPercent);
  };

  const finishDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    const session = dragRef.current;
    if (!session || session.pointerId !== event.pointerId) {
      return;
    }
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setDragYPercent(null);
    if (session.didDrag) {
      suppressClickRef.current = true;
      const rounded = Math.round(
        clampNumber(session.currentPercent, MIN_Y_PERCENT, MAX_Y_PERCENT, baseYPercent),
      );
      if (rounded !== settings.floatingButtonYPercent) {
        onChange({
          ...settings,
          floatingButtonYPercent: rounded,
        });
      }
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
    }
  };

  const handleClick = () => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    setIsOpen((prev) => !prev);
  };

  return (
    <>
      <style>{FLOATING_CSS}</style>

      <button
        ref={fabRef}
        type="button"
        className="wp-fab"
        aria-label="Toggle Widepeek settings"
        aria-expanded={isOpen}
        title="Widepeek Settings (drag vertically to reposition)"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onClick={handleClick}
        style={{
          top: `${yPercent}%`,
          cursor: dragYPercent !== null ? 'grabbing' : 'pointer',
          transition: dragYPercent !== null ? 'none' : 'background-color 140ms ease, border-color 140ms ease',
        }}
      >
        <span
          aria-hidden="true"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 2.5,
            opacity: 0.55,
          }}
        >
          <span
            style={{
              width: 2.5,
              height: 2.5,
              borderRadius: '50%',
              background: WIDEPEEK_THEME.textSecondary,
            }}
          />
          <span
            style={{
              width: 2.5,
              height: 2.5,
              borderRadius: '50%',
              background: WIDEPEEK_THEME.textSecondary,
            }}
          />
          <span
            style={{
              width: 2.5,
              height: 2.5,
              borderRadius: '50%',
              background: WIDEPEEK_THEME.textSecondary,
            }}
          />
        </span>
        <WidepeekLogo size={20} />
      </button>

      {isOpen ? (
        <>
          <div
            className="wp-drawer-backdrop"
            aria-hidden="true"
            onClick={() => setIsOpen(false)}
          />
          <aside
            ref={drawerRef}
            tabIndex={-1}
            className="wp-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Widepeek Settings"
          >
            <SettingsPanel
              settings={settings}
              onChange={onChange}
              encountersStatus={encountersStatus}
              onResyncEncounters={onResyncEncounters}
              version={version}
              onClose={() => setIsOpen(false)}
            />
          </aside>
        </>
      ) : null}
    </>
  );
}
