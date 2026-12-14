import { Clock, RefreshCw, ShieldAlert } from 'lucide-react';
import { motion } from 'motion/react';

export function TrialLockScreen({
  clockRollback,
  tampered,
  onRetry,
  retrying,
}: {
  clockRollback?: boolean;
  tampered?: boolean;
  onRetry: () => void;
  retrying?: boolean;
}) {
  return (
    <div className="min-h-screen bg-[#F3F6FA] flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0, y: 14, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-[460px] bg-white border border-slate-200/80 rounded-3xl p-8 shadow-[0_24px_60px_-15px_rgba(15,23,42,0.14)] text-center space-y-5"
      >
        <div className="w-14 h-14 rounded-2xl bg-amber-50 border border-amber-200/80 text-amber-600 flex items-center justify-center mx-auto">
          {clockRollback || tampered ? <ShieldAlert className="w-7 h-7" /> : <Clock className="w-7 h-7" />}
        </div>

        <div className="space-y-2">
          <h1 className="text-xl font-extrabold text-slate-900">
            {clockRollback
              ? 'ناهمخوانی تاریخ سیستم'
              : tampered
              ? 'عدم اعتبار وضعیت نسخه آزمایشی'
              : 'پایان مهلت نسخه آزمایشی'}
          </h1>
          <p className="text-sm text-slate-600 leading-7">
            {clockRollback
              ? 'تاریخ و ساعت کامپیوتر با آخرین زمان ثبت‌شده هم‌خوانی ندارد. لطفاً تاریخ سیستم را به زمان واقعی برگردانید و دوباره بررسی کنید.'
              : 'مهلت استفاده از نسخه آزمایشی ۷ روزه این سامانه به پایان رسیده است. تمامی اطلاعات و سوابق ثبت‌شده شما به‌صورت کامل محفوظ است.'}
          </p>
        </div>

        <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 text-xs text-slate-500 leading-6">
          برای ادامه استفاده بدون محدودیت، لطفاً پس از تهیه نسخه نهایی، آن را جایگزین و نصب نمایید.
        </div>

        {clockRollback && (
          <button
            type="button"
            onClick={onRetry}
            disabled={retrying}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-bold rounded-xl btn-3d-primary disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${retrying ? 'animate-spin' : ''}`} />
            <span>{retrying ? 'در حال بررسی...' : 'بررسی مجدد تاریخ سیستم'}</span>
          </button>
        )}
      </motion.div>
    </div>
  );
}
