import crypto from 'node:crypto';
import { db } from './connection.ts';
import { DEFAULT_ROLE_SEED } from '../security/permissions.ts';

function generateMasterKey(): string {
  const part1 = crypto.randomBytes(2).toString('hex').toUpperCase();
  const part2 = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `GHU-${part1}-${part2}`;
}

export const DEFAULT_FACULTIES = [
  'کمپیوتر ساینس',
  'حقوق و علوم سیاسی',
  'اقتصاد و مدیریت',
  'انجنیری',
  'طب و علوم صحی',
  'عمومی و روش تحقیق',
] as const;

export const DEFAULT_LIBRARY_SETTINGS: Record<string, string> = {
  library_name: 'کتابخانه مرکزی پوهنتون غرجستان',
  daily_fine_afn: '20',
  max_loan_days: '14',
  reservation_hold_hours: '48',
  default_renew_days: '7',
  default_member_validity_days: '365',
  default_max_loans_student: '3',
  default_max_loans_professor: '6',
  default_max_loans_staff: '4',
  library_phone: '',
  library_address: '',
  print_footer_note: 'سیستم مدیریت کتابخانه مرکزی',
  book_languages_json: JSON.stringify(['فارسی / دری', 'انگلیسی', 'پشتو', 'عربی']),
  shift_halls_json: JSON.stringify([
    'سالن مطالعه عمومی',
    'میز امانت مرکزی',
    'بخش منابع دیجیتال',
    'سالن مطالعه اساتید',
  ]),
  fine_reasons_json: JSON.stringify([
    'تاخیر در بازگشت کتاب',
    'آسیب جزئی / پارگی صفحات کتاب',
    'مفقود شدن کتاب و دریافت جبران خسارت',
    'جریمه انضباطی سالن مطالعه',
    'سایر موارد',
  ]),
  visitor_purposes_json: JSON.stringify([
    'مطالعه سالن',
    'تحقیق و مونوگراف',
    'امانت و بازگشت',
    'منابع دیجیتال',
    'رزرو کتاب',
  ]),
};

export function seedInitialData(): void {
  const recoveryRow = db.prepare('SELECT master_key FROM auth_recovery WHERE id = 1').get() as
    | { master_key: string }
    | undefined;
  if (!recoveryRow) {
    db.prepare('INSERT INTO auth_recovery (id, master_key) VALUES (1, ?)').run(generateMasterKey());
  }

  // Seed default roles safely (without overwriting admin customizations)
  const insertRole = db.prepare(
    `INSERT OR IGNORE INTO roles (slug, label, is_admin, is_system, default_modules, default_permissions, sort_order)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  for (const role of DEFAULT_ROLE_SEED) {
    insertRole.run(
      role.slug,
      role.label,
      role.is_admin,
      role.is_system,
      JSON.stringify(role.default_modules),
      JSON.stringify(role.default_permissions),
      role.sort_order
    );
  }

  // Seed default faculties only when table is empty
  const facultiesCount = Number(
    (db.prepare('SELECT COUNT(*) AS cnt FROM faculties').get() as { cnt: number }).cnt
  );
  if (facultiesCount === 0) {
    const insertFaculty = db.prepare(
      'INSERT OR IGNORE INTO faculties (name, is_active, sort_order) VALUES (?, 1, ?)'
    );
    DEFAULT_FACULTIES.forEach((name, idx) => {
      insertFaculty.run(name, idx + 1);
    });
  }

  // Ensure every default setting key exists without overwriting customized values
  const insertSetting = db.prepare('INSERT OR IGNORE INTO library_settings (key, value) VALUES (?, ?)');
  for (const [key, value] of Object.entries(DEFAULT_LIBRARY_SETTINGS)) {
    insertSetting.run(key, value);
  }
}
