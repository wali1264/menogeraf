import { useEffect, useRef, useState } from 'react';
import { Maximize2 } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { toFaDigits } from '../../utils/format.ts';

export function DesktopZoomOverlay() {
  const [zoomPercent, setZoomPercent] = useState<number | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    const desktop = window.desktopInfo;
    if (!desktop?.isElectron) return;

    const showToast = (percent: number) => {
      setZoomPercent(percent);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        setZoomPercent(null);
      }, 1400);
    };

    const unsubscribe = desktop.onZoomChanged ? desktop.onZoomChanged(showToast) : undefined;

    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey || !desktop.adjustZoom) return;
      event.preventDefault();
      const delta = event.deltaY < 0 ? 5 : -5;
      desktop.adjustZoom(delta).catch(() => {});
    };

    window.addEventListener('wheel', handleWheel, { passive: false });

    return () => {
      if (unsubscribe) unsubscribe();
      window.removeEventListener('wheel', handleWheel);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  return (
    <AnimatePresence>
      {zoomPercent !== null && (
        <motion.div
          initial={{ opacity: 0, y: 8, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 6, scale: 0.96 }}
          transition={{ duration: 0.16 }}
          className="no-print pointer-events-none fixed bottom-4 left-4 z-[80] flex items-center gap-2 rounded-xl border border-slate-200/90 bg-white/95 px-3.5 py-2 text-xs font-bold text-slate-700 shadow-lg backdrop-blur-md tabular-nums"
          role="status"
          aria-live="polite"
        >
          <Maximize2 className="h-3.5 w-3.5 text-blue-600" />
          <span>نمای صفحه: {toFaDigits(zoomPercent)}٪</span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
