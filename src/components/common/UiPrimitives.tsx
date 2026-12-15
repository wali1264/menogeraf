import React from 'react';
import { AlertTriangle, Printer, Trash2, X } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useAppConfig } from '../../context/AppConfigContext.tsx';
import { formatFaNumber, formatShamsiDate, getInitials } from '../../utils/format.ts';
import { useHelpModal } from './LiveHelpSystem.tsx';

export function MiniStatCard({
  label,
  value,
  icon: Icon,
  tone = 'blue',
  active = false,
  onClick,
  helpId,
}: {
  label: string;
  value: number | string;
  icon: React.ComponentType<{ className?: string }>;
  tone?: 'blue' | 'emerald' | 'amber' | 'rose' | 'indigo' | 'slate';
  active?: boolean;
  onClick?: () => void;
  helpId?: string;
}) {
  const iconColors: Record<string, string> = {
    blue: 'bg-blue-50 text-blue-600',
    emerald: 'bg-emerald-50 text-emerald-600',
    amber: 'bg-amber-50 text-amber-600',
    rose: 'bg-rose-50 text-rose-600',
    indigo: 'bg-indigo-50 text-indigo-600',
    slate: 'bg-slate-100 text-slate-600',
  };

  const valueColors: Record<string, string> = {
    blue: 'text-blue-600',
    emerald: 'text-emerald-600',
    amber: 'text-amber-600',
    rose: 'text-rose-600',
    indigo: 'text-indigo-600',
    slate: 'text-slate-900',
  };

  const interactiveClass = onClick ? 'card-3d-interactive cursor-pointer text-right' : '';
  const activeRing = active ? 'ring-2 ring-blue-600/25 !border-blue-400' : '';

  const content = (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="text-xs font-bold text-slate-500 truncate">{label}</div>
        <div className={`text-2xl font-extrabold tabular-nums mt-1.5 ${valueColors[tone]}`}>
          {typeof value === 'number' ? formatFaNumber(value) : value}
        </div>
      </div>
      <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${iconColors[tone]}`}>
        <Icon className="w-5 h-5" />
      </div>
    </div>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        data-help={helpId}
        className={`card-3d p-4 sm:p-5 w-full ${interactiveClass} ${activeRing}`}
      >
        {content}
      </button>
    );
  }

  return (
    <div data-help={helpId} className={`card-3d p-4 sm:p-5 ${activeRing}`}>
      {content}
    </div>
  );
}

export function PersonAvatar({
  name,
  tone = 'blue',
}: {
  name: string;
  tone?: 'blue' | 'emerald' | 'amber' | 'violet' | 'slate';
}) {
  const tones: Record<string, string> = {
    blue: 'bg-blue-50 text-blue-700 border-blue-200/70',
    emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200/70',
    amber: 'bg-amber-50 text-amber-700 border-amber-200/70',
    violet: 'bg-violet-50 text-violet-700 border-violet-200/70',
    slate: 'bg-slate-100 text-slate-700 border-slate-200/80',
  };

  return (
    <div
      className={`w-9 h-9 rounded-xl border flex items-center justify-center text-xs font-bold shrink-0 shadow-2xs ${tones[tone]}`}
      aria-hidden="true"
    >
      {getInitials(name)}
    </div>
  );
}

export function StatusIndicator({
  label,
  tone = 'neutral',
}: {
  label: string;
  tone?: 'success' | 'warning' | 'danger' | 'info' | 'neutral';
}) {
  const toneStyles: Record<string, string> = {
    success: 'text-emerald-700 bg-emerald-50/90 border-emerald-200/80',
    warning: 'text-amber-700 bg-amber-50/90 border-amber-200/80',
    danger: 'text-rose-700 bg-rose-50/90 border-rose-200/80',
    info: 'text-blue-700 bg-blue-50/90 border-blue-200/80',
    neutral: 'text-slate-600 bg-slate-100/90 border-slate-200/80',
  };

  return (
    <span
      className={`inline-flex items-center px-2.5 py-1 text-xs font-semibold border rounded-lg whitespace-nowrap shrink-0 ${toneStyles[tone]}`}
    >
      {label}
    </span>
  );
}

export function PrintLetterhead({
  reportTitle,
  subtitle,
}: {
  reportTitle: string;
  subtitle?: string;
}) {
  const { settings } = useAppConfig();
  const todayFormatted = formatShamsiDate(new Date(), true);
  const contactParts = [settings.library_address, settings.library_phone].filter(Boolean).join(' · ');

  return (
    <div className="hidden print:block mb-6 pb-4 border-b-2 border-slate-800">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            {settings.library_name || 'پوهنتون غرجستان — کتابخانه مرکزی'}
          </h1>
          <p className="text-sm text-slate-700 mt-1">{reportTitle}</p>
          {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
          {contactParts && <p className="text-[11px] text-slate-500 mt-1">{contactParts}</p>}
        </div>
        <div className="text-left text-xs text-slate-600 tabular-nums shrink-0">
          <div>تاریخ چاپ: {todayFormatted}</div>
          <div className="mt-0.5">{settings.print_footer_note || 'سیستم مدیریت کتابخانه مرکزی'}</div>
        </div>
      </div>
    </div>
  );
}

export function PrintButton({
  label = 'چاپ / خروجی PDF',
  helpId = 'common.print',
}: {
  label?: string;
  helpId?: string;
}) {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      data-help={helpId}
      title={label}
      className="no-print inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl shadow-2xs hover:bg-slate-50 hover:border-slate-300 transition-all whitespace-nowrap shrink-0 cursor-pointer"
    >
      <Printer className="w-4 h-4 text-slate-500" />
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}

export function Modal({
  open,
  title,
  onClose,
  children,
  maxWidth = 'max-w-2xl',
  helpId,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
  helpId?: string;
}) {
  useHelpModal(open, helpId);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-[2px] p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className={`w-full ${maxWidth} bg-white border border-slate-200/80 rounded-2xl shadow-[0_24px_60px_-15px_rgba(15,23,42,0.22)] overflow-hidden my-auto`}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/70">
              <h3 className="text-base font-bold text-slate-900">{title}</h3>
              <button
                type="button"
                data-help="modal.close"
                onClick={onClose}
                className="p-1.5 text-slate-400 hover:text-slate-900 hover:bg-slate-200/70 rounded-xl transition-colors cursor-pointer"
                aria-label="بستن"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 max-h-[82vh] overflow-y-auto">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function ConfirmDeleteModal({
  open,
  title,
  message,
  confirmLabel = 'بله، حذف شود',
  deleting = false,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  deleting?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal
      open={open}
      title={title}
      onClose={() => !deleting && onCancel()}
      maxWidth="max-w-md"
      helpId="modal.confirmDelete"
    >
      <div className="space-y-4">
        <div className="p-4 rounded-xl bg-rose-50/80 border border-rose-200/80 text-rose-950 text-xs leading-6 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          <div>{message}</div>
        </div>
        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            disabled={deleting}
            onClick={onCancel}
            data-help="confirmDelete.cancel"
            className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer disabled:opacity-60"
          >
            انصراف
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={onConfirm}
            data-help="confirmDelete.confirm"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl cursor-pointer disabled:opacity-60"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{deleting ? 'در حال حذف...' : confirmLabel}</span>
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
  actionHelpId,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  actionHelpId?: string;
}) {
  return (
    <div className="no-print card-3d flex flex-col items-center justify-center py-14 px-6 text-center">
      <p className="text-base font-bold text-slate-900">{title}</p>
      <p className="text-sm text-slate-500 mt-2 max-w-md leading-6">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          data-help={actionHelpId}
          className="mt-5 px-5 py-2.5 text-sm font-semibold rounded-xl btn-3d-primary cursor-pointer"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function BarcodeGraphic({ code }: { code: string }) {
  const bars: number[] = [];
  for (let i = 0; i < code.length; i++) {
    const charCode = code.charCodeAt(i);
    bars.push((charCode % 3) + 1, ((charCode >> 2) % 2) + 1, ((charCode >> 4) % 3) + 1);
  }
  let x = 6;
  const rects: Array<{ x: number; width: number }> = [];
  bars.forEach((w, idx) => {
    if (idx % 2 === 0) {
      rects.push({ x, width: w * 1.4 });
    }
    x += w * 1.4 + 1.2;
  });

  return (
    <div className="inline-flex flex-col items-center bg-white border border-slate-200 rounded-xl px-5 py-3.5 shadow-xs">
      <svg width={Math.max(140, x + 6)} height="44" viewBox={`0 0 ${Math.max(140, x + 6)} 44`} aria-label={`بارکد ${code}`}>
        {rects.map((r, i) => (
          <rect key={i} x={r.x} y={4} width={r.width} height={36} fill="#0F172A" />
        ))}
      </svg>
      <span className="font-mono-code text-xs font-semibold text-slate-700 mt-1.5 tracking-wider">{code}</span>
    </div>
  );
}
