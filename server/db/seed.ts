import crypto from 'node:crypto';
import { db } from './connection.ts';

function generateMasterKey(): string {
  const part1 = crypto.randomBytes(2).toString('hex').toUpperCase();
  const part2 = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `GHU-${part1}-${part2}`;
}

export function seedInitialData(): void {
  const recoveryRow = db.prepare('SELECT master_key FROM auth_recovery WHERE id = 1').get() as
    | { master_key: string }
    | undefined;
  if (!recoveryRow) {
    db.prepare('INSERT INTO auth_recovery (id, master_key) VALUES (1, ?)').run(generateMasterKey());
  }

  const empCount = Number((db.prepare('SELECT COUNT(*) AS cnt FROM employees').get() as { cnt: number }).cnt);

  if (empCount === 0) {
    // Notice: password_hash is NULL initially so the Manager claims their password via first-run setup
    // or logs in using ADMIN_PASSCODE environment variable.
    const insertEmp = db.prepare(`
      INSERT INTO employees (employee_code, full_name, position, department, phone, email, hire_date, role, username, password_hash, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 1)
    `);

    insertEmp.run(
      'GH-EMP-101',
      'استاد محمدحسین رضایی',
      'مدیر مسئول کتابخانه مرکزی',
      'مدیریت کتابخانه مرکزی',
      '0799112233',
      'm.rezaei@gharjistan.edu.af',
      '2022-03-21',
      'manager',
      'admin'
    );
    insertEmp.run(
      'GH-EMP-102',
      'سمیرا کریمی',
      'کتابدار ارشد بخش مرجع و رزرو',
      'بخش فهرست‌نویسی و امانت',
      '0788223344',
      's.karimi@gharjistan.edu.af',
      '2023-04-10',
      'librarian',
      'samira'
    );
    insertEmp.run(
      'GH-EMP-103',
      'احمدجاوید ناصری',
      'مسئول سالن مطالعه و شیفت عصر',
      'سالن مطالعه عمومی',
      '0777334455',
      'a.naseri@gharjistan.edu.af',
      '2023-09-01',
      'librarian',
      'jawid'
    );
    insertEmp.run(
      'GH-EMP-104',
      'فرشته محمدی',
      'کارشناس ثبت منابع دیجیتال',
      'بخش تکنالوژی و آرشیف',
      '0794556677',
      'f.mohammadi@gharjistan.edu.af',
      '2024-05-15',
      'assistant',
      null
    );
  }

  const bookCount = Number((db.prepare('SELECT COUNT(*) AS cnt FROM books').get() as { cnt: number }).cnt);
  if (bookCount === 0) {
    const insertBook = db.prepare(`
      INSERT INTO books (isbn, barcode, title, author, publisher, publish_year, faculty, category, language, shelf_location, total_copies, available_copies, description)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const books: Array<[string, string, string, string, string, number, string, string, string, string, number, number, string]> = [
      ['978-0262046305', 'GHU-10001', 'مقدمه‌ای بر الگوریتم‌ها (CLRS)', 'توماس اچ. کورمن و همکاران', 'MIT Press / ترجمه دانشگاهی', 2022, 'کمپیوتر ساینس', 'مرجع درسی', 'فارسی / دری', 'ردیف A-01', 4, 2, 'منبع اصلی کورس ساختمان داده‌ها و تحلیل الگوریتم‌ها'],
      ['978-6004521109', 'GHU-10002', 'سیستم‌های پایگاه داده پیشرفته', 'رامیز المصری و شامکانت نواته', 'نشر دانش', 2023, 'کمپیوتر ساینس', 'تخصصی', 'فارسی / دری', 'ردیف A-02', 3, 1, 'طراحی دیتابیس، نرمال‌سازی و SQL'],
      ['978-0134685991', 'GHU-10003', 'مهندسی نرم‌افزار مدرن (سامرویل)', 'ایان سامرویل', 'Pearson Academic', 2021, 'کمپیوتر ساینس', 'مرجع درسی', 'انگلیسی', 'ردیف A-04', 2, 0, 'معماری نرم‌افزار، متدولوژی‌های چابک و تست سیستم'],
      ['978-9641208844', 'GHU-10004', 'حقوق اساسی و ساختار نظام‌های سیاسی', 'دکتر ابوالفضل قاضی', 'انتشارات میزان', 2022, 'حقوق و علوم سیاسی', 'مرجع درسی', 'فارسی / دری', 'ردیف B-01', 5, 4, 'مبانی حقوق عمومی، تفکیک قوا و قانون اساسی'],
      ['978-9643179922', 'GHU-10005', 'حقوق بین‌الملل عمومی (جلد اول)', 'دکتر محمدرضا ضیایی بیگدلی', 'گنج دانش', 2023, 'حقوق و علوم سیاسی', 'تخصصی', 'فارسی / دری', 'ردیف B-03', 3, 2, 'معاهدات بین‌المللی، حقوق دیپلماتیک و سازمان‌های جهانی'],
      ['978-1264268351', 'GHU-10006', 'اصول اقتصاد کلان (منکیو)', 'ان. گریگوری منکیو', 'نشر نی', 2022, 'اقتصاد و مدیریت', 'مرجع درسی', 'فارسی / دری', 'ردیف C-01', 4, 3, 'تورم، سیاست‌های پولی و رشد اقتصادی'],
      ['978-9643415022', 'GHU-10007', 'مدیریت مالی و سرمایه‌گذاری شرکتی', 'دکتر رضا تهرانی', 'نگاه دانش', 2021, 'اقتصاد و مدیریت', 'تخصصی', 'فارسی / دری', 'ردیف C-04', 3, 2, 'تحلیل صورت‌های مالی و بودجه‌بندی سرمایه‌ای'],
      ['978-0073397924', 'GHU-10008', 'تحلیل سازه‌ها و مقاومت مصالح', 'راسِل سی. هیبلر', 'پیرسون / نشر دانشگاهی', 2022, 'انجنیری', 'مرجع درسی', 'فارسی / دری', 'ردیف D-02', 4, 3, 'محاسبه تنش، خمش تیرها و تحلیل خرپا'],
      ['978-1260463279', 'GHU-10009', 'هوش مصنوعی: رویکردی مدرن', 'استوارت راسل و پیتر نورویگ', 'Pearson', 2023, 'کمپیوتر ساینس', 'تخصصی', 'انگلیسی', 'ردیف A-06', 2, 0, 'الگوریتم‌های جست‌وجو، یادگیری ماشین و استنتاج منطقی'],
      ['978-9644448126', 'GHU-10010', 'روش تحقیق علمی و نگارش مونوگراف', 'دکتر حافظ‌نیا', 'انتشارات سمت', 2024, 'عمومی و روش تحقیق', 'راهنمای پژوهش', 'فارسی / دری', 'ردیف E-01', 6, 5, 'اصول طراحی پژوهش، استناددهی و دفاعیه مونوگراف']
    ];

    for (const b of books) {
      insertBook.run(...b);
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const inTwoWeeks = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
  const fiveDaysAgo = new Date(Date.now() - 5 * 86400000).toISOString().slice(0, 10);

  const shiftCount = Number((db.prepare('SELECT COUNT(*) AS cnt FROM shifts').get() as { cnt: number }).cnt);
  if (shiftCount === 0) {
    const insertShift = db.prepare(`
      INSERT INTO shifts (employee_id, shift_date, shift_type, start_time, end_time, hall_name, status, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertShift.run(1, today, 'صبح', '08:00', '12:30', 'مدیریت و سالن مرکزی', 'در حال اجرا', 'نظارت بر تحویل کتاب‌های جدید و تایید رزروها');
    insertShift.run(2, today, 'صبح', '08:00', '13:00', 'میز امانت و رزرواسیون', 'در حال اجرا', 'پاسخ‌گویی به صف رزرو کتب کمپیوتر ساینس');
    insertShift.run(3, today, 'بعدازظهر', '13:00', '17:30', 'سالن مطالعه عمومی', 'برنامه‌ریزی‌شده', 'تحویل شیفت بعدازظهر و ثبت مراجعین');
    insertShift.run(2, tomorrow, 'صبح', '08:00', '13:00', 'میز امانت و رزرواسیون', 'برنامه‌ریزی‌شده', 'شیفت عادی صبح');
  }

  const visitorCount = Number((db.prepare('SELECT COUNT(*) AS cnt FROM visitors').get() as { cnt: number }).cnt);
  if (visitorCount === 0) {
    const insertVisitor = db.prepare(`
      INSERT INTO visitors (full_name, visitor_code, visitor_type, faculty, purpose, visit_date, check_in_time, check_out_time, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertVisitor.run('شریفه حسینی', 'GH-1403-204', 'محصل', 'کمپیوتر ساینس', 'تحقیق و مونوگراف', today, '08:25', '', 'استفاده از بخش کتب مرجع الگوریتم');
    insertVisitor.run('ضیاالحق رحیمی', 'GH-1403-118', 'محصل', 'حقوق و علوم سیاسی', 'مطالعه سالن', today, '09:10', '11:45', 'مطالعه منابع حقوق اساسی');
    insertVisitor.run('استاد عبدالقدیر صدیقی', 'GH-PRF-042', 'استاد', 'اقتصاد و مدیریت', 'رزرو کتاب', today, '09:40', '10:05', 'درخواست کتب جدید اقتصاد کلان');
    insertVisitor.run('مریم کاظمی', 'GH-1403-319', 'محصل', 'انجنیری', 'مطالعه سالن', today, '10:15', '', 'آمادگی امتحان وسط سمستر');
  }

  const resCount = Number((db.prepare('SELECT COUNT(*) AS cnt FROM reservations').get() as { cnt: number }).cnt);
  if (resCount === 0) {
    const insertRes = db.prepare(`
      INSERT INTO reservations (book_id, requester_name, requester_code, faculty, phone, priority_number, reserved_at, expires_at, status, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    // Book 3 & 9 have 0 available copies — active waiting queue!
    insertRes.run(3, 'نجیب‌الله یوسفی', 'GH-1403-105', 'کمپیوتر ساینس', '0791234567', 1, `${today} 08:40`, inTwoWeeks, 'در صف انتظار', 'نیازمند منبع برای فصل سوم مونوگراف');
    insertRes.run(3, 'زهرا امیری', 'GH-1403-277', 'کمپیوتر ساینس', '0781234568', 2, `${today} 09:50`, inTwoWeeks, 'در صف انتظار', 'نفر دوم صف انتظار کتاب مهندسی نرم‌افزار');
    insertRes.run(9, 'بهرام شریفی', 'GH-1402-089', 'کمپیوتر ساینس', '0772345678', 1, `${today} 10:05`, inTwoWeeks, 'در صف انتظار', 'پروژه یادگیری ماشین');
    insertRes.run(1, 'فاطمه جعفری', 'GH-1403-192', 'کمپیوتر ساینس', '0799887766', 1, `${fiveDaysAgo} 11:00`, tomorrow, 'آماده تحویل', 'نسخه برگشت داده شده و در میز رزرو نگهداری می‌شود');
  }

  // Extended seed data (Members, Loans, Fines, Settings)
  const memberCount = Number((db.prepare('SELECT COUNT(*) AS cnt FROM members').get() as { cnt: number }).cnt);
  if (memberCount === 0) {
    const insertMember = db.prepare(`
      INSERT INTO members (member_code, full_name, member_type, faculty, semester_or_rank, phone, email, max_loans, status, joined_date, expiry_date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertMember.run('GH-1403-105', 'نجیب‌الله یوسفی', 'محصل', 'کمپیوتر ساینس', 'سمستر هفتم', '0791234567', 'n.yousufi@student.gharjistan.edu.af', 4, 'فعال', '2024-03-21', '2027-03-20');
    insertMember.run('GH-1403-277', 'زهرا امیری', 'محصل', 'کمپیوتر ساینس', 'سمستر ششم', '0781234568', 'z.amiri@student.gharjistan.edu.af', 3, 'فعال', '2024-03-21', '2027-03-20');
    insertMember.run('GH-1403-118', 'ضیاالحق رحیمی', 'محصل', 'حقوق و علوم سیاسی', 'سمستر پنجم', '0779112233', 'z.rahimi@student.gharjistan.edu.af', 3, 'فعال', '2024-09-01', '2027-09-01');
    insertMember.run('GH-PRF-042', 'استاد عبدالقدیر صدیقی', 'استاد', 'اقتصاد و مدیریت', 'پوهنمل', '0798001122', 'q.sediqi@gharjistan.edu.af', 8, 'فعال', '2023-01-15', '2028-01-15');
  }

  const loanCount = Number((db.prepare('SELECT COUNT(*) AS cnt FROM loans').get() as { cnt: number }).cnt);
  if (loanCount === 0) {
    const insertLoan = db.prepare(`
      INSERT INTO loans (book_id, member_id, issued_by, loan_date, due_date, return_date, status, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const twentyDaysAgo = new Date(Date.now() - 20 * 86400000).toISOString().slice(0, 10);
    insertLoan.run(3, 3, 2, twentyDaysAgo, fiveDaysAgo, '', 'تاخیردار', 'تاخیر ۵ روزه در بازگشت');
    insertLoan.run(9, 1, 2, fiveDaysAgo, inTwoWeeks, '', 'امانت', 'امانت عادی ۱۴ روزه');
    insertLoan.run(4, 4, 1, fiveDaysAgo, inTwoWeeks, '', 'امانت', 'امانت استادی');
  }

  const fineCount = Number((db.prepare('SELECT COUNT(*) AS cnt FROM fines').get() as { cnt: number }).cnt);
  if (fineCount === 0) {
    db.prepare(`
      INSERT INTO fines (loan_id, member_id, days_overdue, amount_afn, paid_amount_afn, status, notes)
      VALUES (1, 3, 5, 100, 0, 'پرداخت‌نشده', 'جریمه ۵ روز تاخیر (روزی ۲۰ افغانی)')
    `).run();
  }

  const settingsCount = Number((db.prepare('SELECT COUNT(*) AS cnt FROM library_settings').get() as { cnt: number }).cnt);
  if (settingsCount === 0) {
    const insertSetting = db.prepare('INSERT INTO library_settings (key, value) VALUES (?, ?)');
    insertSetting.run('library_name', 'کتابخانه مرکزی پوهنتون غرجستان');
    insertSetting.run('daily_fine_afn', '20');
    insertSetting.run('max_loan_days', '14');
    insertSetting.run('reservation_hold_hours', '48');
  }
}
