import { ArrowRight, Clock, Layers } from 'lucide-react';
import type { ModuleConfig } from '../../config/modules.ts';

export function UnderDevelopmentView({
  module,
  onGoDashboard,
  onSwitchToProfessor,
}: {
  module: ModuleConfig;
  onGoDashboard: () => void;
  onSwitchToProfessor: () => void;
}) {
  return (
    <div className="card-3d px-6 py-14 sm:py-16 flex flex-col items-center text-center max-w-2xl mx-auto mt-4">
      <div className="w-14 h-14 rounded-2xl bg-amber-50 border border-amber-200/80 text-amber-600 flex items-center justify-center mb-5 shadow-xs">
        <Clock className="w-7 h-7" />
      </div>

      <h2 className="text-lg sm:text-xl font-extrabold text-slate-900">
        این بخش در حال حاضر تکمیل نیست و نیاز به توسعه دارد
      </h2>

      <p className="text-sm text-slate-600 mt-3 max-w-lg leading-7">
        بخش <span className="font-bold text-slate-900">«{module.title}»</span> جزو امکانات تکمیلی و پیشنهادی سامانه
        است که در نسخه فعلی هنوز پیاده‌سازی نهایی نشده و پس از بررسی و تایید استاد راهنما در مرحله بعدی تکمیل خواهد
        شد.
      </p>

      <div className="mt-4 px-4 py-2.5 bg-slate-50 border border-slate-200/80 rounded-xl text-xs text-slate-500 max-w-md">
        هدف برنامه‌ریزی‌شده: {module.description}
      </div>

      <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          onClick={onGoDashboard}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold rounded-xl btn-3d-primary cursor-pointer"
        >
          <ArrowRight className="w-4 h-4" />
          <span>بازگشت به پیشخوان مدیریتی</span>
        </button>
        <button
          type="button"
          onClick={onSwitchToProfessor}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 border border-slate-200/80 rounded-xl hover:bg-slate-200/80 transition-colors cursor-pointer"
        >
          <Layers className="w-4 h-4 text-slate-500" />
          <span>نمای بخش‌های اصلی (سفارشی استاد)</span>
        </button>
      </div>
    </div>
  );
}
