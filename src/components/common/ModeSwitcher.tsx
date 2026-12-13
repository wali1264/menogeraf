import type { AppMode } from '../../types/library.ts';
import { toFaDigits } from '../../utils/format.ts';

/**
 * Isolated Header Mode Switcher:
 * Toggles between Professor's Requested 5 Core Modules ('professor')
 * and Recommended Full Edition ('recommended').
 */
export function ModeSwitcher({
  mode,
  onChange,
}: {
  mode: AppMode;
  onChange: (nextMode: AppMode) => void;
}) {
  return (
    <div
      className="no-print inline-flex items-center p-1 bg-slate-100/90 border border-slate-200/80 rounded-xl shadow-inner"
      role="group"
      aria-label="انتخاب حالت نمایش سامانه"
    >
      <button
        type="button"
        onClick={() => onChange('professor')}
        className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
          mode === 'professor'
            ? 'bg-white text-slate-900 shadow-sm border border-slate-200/60'
            : 'text-slate-500 hover:text-slate-900'
        }`}
      >
        سفارشی استاد ({toFaDigits(5)} بخش)
      </button>
      <button
        type="button"
        onClick={() => onChange('recommended')}
        className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
          mode === 'recommended'
            ? 'bg-blue-600 text-white shadow-[0_4px_12px_-3px_rgba(37,99,235,0.45)]'
            : 'text-slate-500 hover:text-slate-900'
        }`}
      >
        پیشنهادی کامل
      </button>
    </div>
  );
}
