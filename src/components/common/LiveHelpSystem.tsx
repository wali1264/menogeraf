import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, HelpCircle, Move, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { HELP_CONTENT, type HelpEntry } from '../../config/helpContent.ts';

export type HelpResolutionMode = 'hover' | 'focus' | 'modal' | 'page';

interface ElementTarget {
  id: string;
  el: HTMLElement;
}

interface HelpContextValue {
  enabled: boolean;
  setEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  toggle: () => void;
  pushModalHelp: (helpId: string) => void;
  popModalHelp: (helpId: string) => void;
  activeEntry: HelpEntry;
  helpMode: HelpResolutionMode;
  isTargetingElement: boolean;
}

interface HelpModalActionsValue {
  pushModalHelp: (helpId: string) => void;
  popModalHelp: (helpId: string) => void;
}

const HelpContext = createContext<HelpContextValue | null>(null);
const HelpModalActionsContext = createContext<HelpModalActionsValue | null>(null);

function sameTarget(a: ElementTarget | null, b: ElementTarget | null): boolean {
  return a?.id === b?.id && a?.el === b?.el;
}

const DEFAULT_FALLBACK_ENTRY: HelpEntry = {
  title: 'راهنمای زنده فعال است',
  description: 'موس را روی هر بخش ببرید یا داخل هر خانه فرم کلیک کنید تا توضیح و مثال آن اینجا دیده شود.',
};

function isFocusTrackableControl(target: HTMLElement): boolean {
  if (
    target.matches(
      'input:not([type="button"]):not([type="submit"]):not([type="reset"]), select, textarea'
    )
  ) {
    return true;
  }
  if (target.closest('[data-help-focus-lock="true"]')) {
    return true;
  }
  try {
    return target.matches(':focus-visible');
  } catch {
    return false;
  }
}

export function HelpProvider({
  contextKey,
  children,
}: {
  contextKey: string;
  children: React.ReactNode;
}) {
  const [enabled, setEnabled] = useState(false);
  const [hoveredTarget, setHoveredTarget] = useState<ElementTarget | null>(null);
  const [focusedTarget, setFocusedTarget] = useState<ElementTarget | null>(null);
  const [modalStack, setModalStack] = useState<string[]>([]);
  const highlightedElRef = useRef<HTMLElement | null>(null);

  const clearHighlight = useCallback(() => {
    if (highlightedElRef.current) {
      highlightedElRef.current.removeAttribute('data-help-highlighted');
      highlightedElRef.current.removeAttribute('data-help-mode');
      highlightedElRef.current = null;
    }
  }, []);

  const toggle = useCallback(() => {
    setEnabled((prev) => !prev);
  }, []);

  const pushModalHelp = useCallback((helpId: string) => {
    setModalStack((prev) => (prev[prev.length - 1] === helpId ? prev : [...prev, helpId]));
    setHoveredTarget(null);
    setFocusedTarget(null);
  }, []);

  const popModalHelp = useCallback((helpId: string) => {
    setModalStack((prev) => {
      const idx = prev.lastIndexOf(helpId);
      if (idx === -1) return prev;
      return [...prev.slice(0, idx), ...prev.slice(idx + 1)];
    });
    setHoveredTarget(null);
    setFocusedTarget(null);
  }, []);

  // Reset transient hover/focus targets when switching modules or auth screens
  useEffect(() => {
    setHoveredTarget(null);
    setFocusedTarget(null);
    clearHighlight();
  }, [contextKey, clearHighlight]);

  useEffect(() => {
    if (!enabled) {
      setHoveredTarget(null);
      setFocusedTarget(null);
      clearHighlight();
      return;
    }

    // Seed focused target if user already has focus inside a form field when enabling help
    const currentFocused = document.activeElement as HTMLElement | null;
    if (currentFocused && !currentFocused.closest('[data-help-card="true"]')) {
      const match = currentFocused.closest('[data-help]') as HTMLElement | null;
      const id = match?.dataset.help || null;
      if (match && id && HELP_CONTENT[id] && isFocusTrackableControl(currentFocused)) {
        setFocusedTarget({ id, el: match });
      }
    }

    const resolveValidTarget = (match: HTMLElement | null): ElementTarget | null => {
      const id = match?.dataset.help || null;
      if (match && id && HELP_CONTENT[id]) {
        return { id, el: match };
      }
      return null;
    };

    const setHoveredSafe = (next: ElementTarget | null) => {
      setHoveredTarget((prev) => (sameTarget(prev, next) ? prev : next));
    };

    const setFocusedSafe = (next: ElementTarget | null) => {
      setFocusedTarget((prev) => (sameTarget(prev, next) ? prev : next));
    };

    const handleMouseOver = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target || target.closest('[data-help-card="true"]')) {
        return;
      }
      const match = target.closest('[data-help]') as HTMLElement | null;
      setHoveredSafe(resolveValidTarget(match));
    };

    const handleMouseOut = (event: MouseEvent) => {
      if (!event.relatedTarget) {
        setHoveredSafe(null);
      }
    };

    const handleWindowBlur = () => {
      setHoveredSafe(null);
    };

    const handleFocusIn = (event: FocusEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target || target.closest('[data-help-card="true"]')) return;

      if (!isFocusTrackableControl(target)) {
        setFocusedSafe(null);
        return;
      }

      const match = target.closest('[data-help]') as HTMLElement | null;
      setFocusedSafe(resolveValidTarget(match));
    };

    const handleFocusOut = (event: FocusEvent) => {
      const next = event.relatedTarget as HTMLElement | null;
      if (next?.closest('[data-help-card="true"]')) return;
      if (!next) {
        setFocusedSafe(null);
        return;
      }
      if (!isFocusTrackableControl(next)) {
        setFocusedSafe(null);
      }
    };

    document.addEventListener('mouseover', handleMouseOver, true);
    document.addEventListener('mouseout', handleMouseOut, true);
    document.addEventListener('focusin', handleFocusIn, true);
    document.addEventListener('focusout', handleFocusOut, true);
    window.addEventListener('blur', handleWindowBlur);

    return () => {
      document.removeEventListener('mouseover', handleMouseOver, true);
      document.removeEventListener('mouseout', handleMouseOut, true);
      document.removeEventListener('focusin', handleFocusIn, true);
      document.removeEventListener('focusout', handleFocusOut, true);
      window.removeEventListener('blur', handleWindowBlur);
      clearHighlight();
    };
  }, [enabled, clearHighlight]);

  const topModalId = modalStack.length > 0 ? modalStack[modalStack.length - 1] : null;

  const resolved = useMemo<{
    entry: HelpEntry;
    mode: HelpResolutionMode;
    el: HTMLElement | null;
  }>(() => {
    if (hoveredTarget && hoveredTarget.el.isConnected && HELP_CONTENT[hoveredTarget.id]) {
      return {
        entry: HELP_CONTENT[hoveredTarget.id],
        mode: 'hover',
        el: hoveredTarget.el,
      };
    }
    if (focusedTarget && focusedTarget.el.isConnected && HELP_CONTENT[focusedTarget.id]) {
      return {
        entry: HELP_CONTENT[focusedTarget.id],
        mode: 'focus',
        el: focusedTarget.el,
      };
    }
    if (topModalId && HELP_CONTENT[topModalId]) {
      return {
        entry: HELP_CONTENT[topModalId],
        mode: 'modal',
        el: null,
      };
    }
    if (HELP_CONTENT[contextKey]) {
      return {
        entry: HELP_CONTENT[contextKey],
        mode: 'page',
        el: null,
      };
    }
    return {
      entry: DEFAULT_FALLBACK_ENTRY,
      mode: 'page',
      el: null,
    };
  }, [hoveredTarget, focusedTarget, topModalId, contextKey]);

  // Keep dashed highlight strictly synced with whichever element is currently resolved
  useEffect(() => {
    const targetEl = enabled ? resolved.el : null;
    if (highlightedElRef.current && highlightedElRef.current !== targetEl) {
      highlightedElRef.current.removeAttribute('data-help-highlighted');
      highlightedElRef.current.removeAttribute('data-help-mode');
      highlightedElRef.current = null;
    }
    if (targetEl && targetEl.isConnected) {
      targetEl.setAttribute('data-help-highlighted', 'true');
      targetEl.setAttribute('data-help-mode', resolved.mode);
      highlightedElRef.current = targetEl;
    }
  }, [enabled, resolved.el, resolved.mode]);

  const modalActionsValue = useMemo<HelpModalActionsValue>(
    () => ({
      pushModalHelp,
      popModalHelp,
    }),
    [pushModalHelp, popModalHelp]
  );

  const value = useMemo<HelpContextValue>(
    () => ({
      enabled,
      setEnabled,
      toggle,
      pushModalHelp,
      popModalHelp,
      activeEntry: resolved.entry,
      helpMode: resolved.mode,
      isTargetingElement: resolved.mode === 'hover' || resolved.mode === 'focus',
    }),
    [enabled, toggle, pushModalHelp, popModalHelp, resolved.entry, resolved.mode]
  );

  return (
    <HelpModalActionsContext.Provider value={modalActionsValue}>
      <HelpContext.Provider value={value}>
        {children}
        <LiveHelpCard />
      </HelpContext.Provider>
    </HelpModalActionsContext.Provider>
  );
}

export function useHelp(): HelpContextValue {
  const ctx = useContext(HelpContext);
  if (!ctx) {
    throw new Error('useHelp must be used inside HelpProvider');
  }
  return ctx;
}

export function useHelpModal(open: boolean, helpId?: string) {
  const modalActions = useContext(HelpModalActionsContext);
  useEffect(() => {
    if (!modalActions || !open || !helpId) return;
    modalActions.pushModalHelp(helpId);
    return () => {
      modalActions.popModalHelp(helpId);
    };
  }, [modalActions, open, helpId]);
}

export function HelpToggleButton() {
  const { enabled, toggle } = useHelp();

  return (
    <button
      type="button"
      onClick={toggle}
      onMouseDown={(e) => e.preventDefault()}
      data-help="header.helpToggle"
      aria-pressed={enabled}
      title={enabled ? 'بستن راهنمای زنده' : 'روشن کردن راهنمای زنده'}
      className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold border rounded-xl shadow-2xs transition-all cursor-pointer whitespace-nowrap ${
        enabled
          ? 'bg-blue-600 text-white border-blue-600 shadow-[0_6px_16px_-4px_rgba(37,99,235,0.45)]'
          : 'bg-white border-slate-200/80 text-slate-600 hover:text-blue-600 hover:border-blue-200'
      }`}
    >
      <HelpCircle className="w-4 h-4 shrink-0" />
      <span className="hidden sm:inline">{enabled ? 'راهنما فعال' : 'راهنما'}</span>
    </button>
  );
}

function LiveHelpCard() {
  const { enabled, setEnabled, activeEntry, helpMode } = useHelp();
  const [minimized, setMinimized] = useState(false);
  const [position, setPosition] = useState<{ x: number; y: number }>(() => ({ x: 18, y: 78 }));
  const cardRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    dragging: boolean;
    offsetX: number;
    offsetY: number;
  }>({ dragging: false, offsetX: 0, offsetY: 0 });

  // Clamp position safely on viewport resize
  useEffect(() => {
    const clampPos = () => {
      const cardWidth = cardRef.current?.offsetWidth ?? 320;
      const cardHeight = cardRef.current?.offsetHeight ?? 120;
      setPosition((prev) => ({
        x: Math.max(8, Math.min(prev.x, Math.max(8, window.innerWidth - cardWidth - 8))),
        y: Math.max(8, Math.min(prev.y, Math.max(8, window.innerHeight - cardHeight - 8))),
      }));
    };
    window.addEventListener('resize', clampPos);
    return () => window.removeEventListener('resize', clampPos);
  }, []);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      if (!dragStateRef.current.dragging) return;
      const cardWidth = cardRef.current?.offsetWidth ?? 320;
      const cardHeight = cardRef.current?.offsetHeight ?? 120;
      const maxX = Math.max(8, window.innerWidth - cardWidth - 8);
      const maxY = Math.max(8, window.innerHeight - cardHeight - 8);
      const nextX = Math.max(8, Math.min(e.clientX - dragStateRef.current.offsetX, maxX));
      const nextY = Math.max(8, Math.min(e.clientY - dragStateRef.current.offsetY, maxY));
      setPosition({ x: nextX, y: nextY });
    };

    const onPointerUp = () => {
      dragStateRef.current.dragging = false;
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, []);

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    dragStateRef.current = {
      dragging: true,
      offsetX: e.clientX - position.x,
      offsetY: e.clientY - position.y,
    };
  };

  const badgeColors: Record<NonNullable<HelpEntry['badge']>, string> = {
    ضروری: 'bg-rose-50 text-rose-700 border-rose-200',
    اختیاری: 'bg-slate-100 text-slate-600 border-slate-200',
    'فقط مدیر': 'bg-indigo-50 text-indigo-700 border-indigo-200',
    سیستمی: 'bg-blue-50 text-blue-700 border-blue-200',
  };

  const modeLabels: Record<HelpResolutionMode, string> = {
    focus: 'راهنمای فیلد در حال تایپ',
    hover: 'توضیح بخش انتخاب‌شده',
    modal: 'راهنمای پنجره باز',
    page: 'راهنمای زنده صفحه',
  };

  return (
    <AnimatePresence>
      {enabled && (
        <motion.div
          ref={cardRef}
          data-help-card="true"
          initial={{ opacity: 0, y: -8, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -8, scale: 0.97 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          style={{ left: position.x, top: position.y }}
          className="no-print fixed z-[75] w-[315px] sm:w-[350px] max-w-[calc(100vw-16px)] rounded-2xl border border-blue-200/90 bg-white/92 backdrop-blur-md shadow-[0_16px_38px_-12px_rgba(37,99,235,0.24)] select-none"
          role="region"
          aria-label="راهنمای زنده"
        >
          {/* Compact Draggable Header Bar */}
          <div
            onPointerDown={startDrag}
            onMouseDown={(e) => e.preventDefault()}
            className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-blue-100/80 cursor-grab active:cursor-grabbing"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <Move className="w-3.5 h-3.5 text-blue-500 shrink-0" />
              <span
                className={`text-[11px] font-extrabold truncate ${
                  helpMode === 'focus' ? 'text-emerald-700' : 'text-blue-700'
                }`}
              >
                {modeLabels[helpMode]}
              </span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setMinimized((v) => !v)}
                className="p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100/80 rounded-lg transition-colors cursor-pointer"
                title={minimized ? 'باز کردن راهنما' : 'کوچک کردن راهنما'}
                aria-label={minimized ? 'باز کردن راهنما' : 'کوچک کردن راهنما'}
              >
                {minimized ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setEnabled(false)}
                className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                title="بستن راهنما"
                aria-label="بستن راهنما"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Crisp Contextual Content */}
          {!minimized && (
            <div className="px-3.5 py-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-extrabold text-slate-900 leading-5">
                  {activeEntry.title}
                </h4>
                {activeEntry.badge && (
                  <span
                    className={`px-2 py-0.5 text-[10px] font-bold border rounded-md whitespace-nowrap shrink-0 ${badgeColors[activeEntry.badge]}`}
                  >
                    {activeEntry.badge}
                  </span>
                )}
              </div>
              <p className="text-[12px] font-medium text-slate-700 leading-[1.68]">
                {activeEntry.description}
              </p>
              {activeEntry.example && (
                <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200/80 text-[11px] text-slate-700 leading-5">
                  <span className="font-extrabold text-blue-700">مثال: </span>
                  <span className="font-medium select-text">{activeEntry.example}</span>
                </div>
              )}
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
