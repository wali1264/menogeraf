import type { AppMode, ModuleId } from '../types/library.ts';

export interface ModuleConfig {
  id: ModuleId;
  title: string;
  shortTitle: string;
  group: 'core' | 'extended';
  description: string;
}

export const FACULTIES = [
  'کمپیوتر ساینس',
  'حقوق و علوم سیاسی',
  'اقتصاد و مدیریت',
  'انجنیری',
  'طب و علوم صحی',
  'عمومی و روش تحقیق',
] as const;

export const ROLE_LABELS: Record<'manager' | 'librarian' | 'assistant', string> = {
  manager: 'مدیر کتابخانه',
  librarian: 'کتابدار مسئول',
  assistant: 'همکار اجرایی',
};

/**
 * Central Feature Registry:
 * Separating 'core' (Professor's 5 requested modules + dashboard)
 * from 'extended' (Recommended full version modules).
 * Removing any extended module requires only deleting its module folder and removing its entry below.
 */
export const MODULE_REGISTRY: ModuleConfig[] = [
  {
    id: 'dashboard',
    title: 'پیشخوان مدیریتی',
    shortTitle: 'پیشخوان',
    group: 'core',
    description: 'نمای کلی وضعیت کتابخانه، شیفت‌های امروز، مراجعین و صف رزرو',
  },
  {
    id: 'books',
    title: 'مدیریت کتاب‌ها',
    shortTitle: 'کتاب‌ها',
    group: 'core',
    description: 'ثبت، جست‌وجو، بارکدخوانی و چاپ فهرست کتب پوهنځی‌ها',
  },
  {
    id: 'reservations',
    title: 'مدیریت رزرو کتاب‌ها',
    shortTitle: 'رزرو کتاب‌ها',
    group: 'core',
    description: 'نوبت‌دهی و صف انتظار برای کتب در حال امانت و پرمخاطب',
  },
  {
    id: 'visitors',
    title: 'مدیریت مراجعه‌کنندگان',
    shortTitle: 'مراجعه‌کنندگان',
    group: 'core',
    description: 'ثبت ورود و خروج روزانه محصلین و استادان در سالن مطالعه',
  },
  {
    id: 'employees',
    title: 'مدیریت کارمندان',
    shortTitle: 'کارمندان',
    group: 'core',
    description: 'پرونده پرسنل، نقش‌های کاری و سطح دسترسی حساب‌های کاربری',
  },
  {
    id: 'shifts',
    title: 'مدیریت شیفت‌ها',
    shortTitle: 'شیفت‌ها',
    group: 'core',
    description: 'تنظیم برنامه نوبت‌کاری صبح و بعدازظهر و ثبت گزارش شیفت',
  },
  // Extended Recommended Modules (Independent of Core)
  {
    id: 'loans',
    title: 'امانت و بازگشت کتاب',
    shortTitle: 'امانت و بازگشت',
    group: 'extended',
    description: 'ثبت امانت با بارکدخوان، تمدید مهلت و اتصال خودکار به صف رزرو',
  },
  {
    id: 'members',
    title: 'مدیریت اعضای کتابخانه',
    shortTitle: 'اعضا',
    group: 'extended',
    description: 'پرونده عضویت محصلین و اساتید و کنترل سقف امانت',
  },
  {
    id: 'fines',
    title: 'جریمه‌های تاخیر',
    shortTitle: 'جریمه‌ها',
    group: 'extended',
    description: 'محاسبه خودکار جریمه روزانه (افغانی) و ثبت تسویه مالی',
  },
  {
    id: 'reports',
    title: 'گزارش‌های تحلیلی و چاپ',
    shortTitle: 'گزارش‌ها',
    group: 'extended',
    description: 'آمار تفکیکی پوهنځی‌ها، گردش کتاب و خروجی چاپی رسمی A4',
  },
  {
    id: 'settings',
    title: 'پشتیبان‌گیری و تنظیمات',
    shortTitle: 'تنظیمات و بکاپ',
    group: 'extended',
    description: 'تهیه نسخه پشتیبان SQLite، گزارش سوابق فعالیت و قوانین سیستم',
  },
];

export function getVisibleModules(mode: AppMode): ModuleConfig[] {
  if (mode === 'professor') {
    return MODULE_REGISTRY.filter((m) => m.group === 'core');
  }
  return MODULE_REGISTRY;
}
