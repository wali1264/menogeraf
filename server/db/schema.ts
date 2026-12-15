import { db } from './connection.ts';

/**
 * Initializes all SQLite tables.
 * Design principle: Core tables (books, employees, shifts, visitors, reservations)
 * have ZERO mandatory foreign-key dependencies on extended tables (members, loans, fines).
 * This ensures extended modules can be removed cleanly without breaking core functionality.
 */
export function initializeSchema(): void {
  db.exec(`
    -- =========================================================================
    -- CORE TABLES (Professor's 5 Modules + Authentication + Roles/Faculties)
    -- =========================================================================

    CREATE TABLE IF NOT EXISTS roles (
      slug TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      is_admin INTEGER NOT NULL DEFAULT 0,
      is_system INTEGER NOT NULL DEFAULT 0,
      default_modules TEXT NOT NULL DEFAULT '[]',
      default_permissions TEXT NOT NULL DEFAULT '{}',
      sort_order INTEGER NOT NULL DEFAULT 100,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS faculties (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 100,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS employees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_code TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      position TEXT NOT NULL,
      department TEXT NOT NULL DEFAULT 'کتابخانه مرکزی',
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      hire_date TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'librarian',
      username TEXT UNIQUE,
      password_hash TEXT,
      allowed_modules TEXT NULL,
      permissions_json TEXT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS books (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      isbn TEXT NOT NULL,
      barcode TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      author TEXT NOT NULL,
      publisher TEXT NOT NULL DEFAULT '',
      publish_year INTEGER NOT NULL DEFAULT 1403,
      faculty TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'تخصصی',
      language TEXT NOT NULL DEFAULT 'فارسی / دری',
      shelf_location TEXT NOT NULL DEFAULT '',
      total_copies INTEGER NOT NULL DEFAULT 1 CHECK (total_copies >= 0),
      available_copies INTEGER NOT NULL DEFAULT 1 CHECK (available_copies >= 0),
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS shifts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL,
      shift_date TEXT NOT NULL,
      shift_type TEXT NOT NULL CHECK (shift_type IN ('صبح', 'بعدازظهر', 'عصر/اضافی')),
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      hall_name TEXT NOT NULL DEFAULT 'سالن مطالعه عمومی',
      status TEXT NOT NULL DEFAULT 'برنامه‌ریزی‌شده' CHECK (status IN ('برنامه‌ریزی‌شده', 'در حال اجرا', 'تکمیل‌شده', 'غایب')),
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS visitors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      visitor_code TEXT NOT NULL DEFAULT '',
      visitor_type TEXT NOT NULL CHECK (visitor_type IN ('محصل', 'استاد', 'مهمان')),
      faculty TEXT NOT NULL,
      purpose TEXT NOT NULL,
      visit_date TEXT NOT NULL,
      check_in_time TEXT NOT NULL,
      check_out_time TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS reservations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      book_id INTEGER NOT NULL,
      requester_name TEXT NOT NULL,
      requester_code TEXT NOT NULL,
      faculty TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      member_id INTEGER NULL,
      priority_number INTEGER NOT NULL DEFAULT 1,
      reserved_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'در صف انتظار' CHECK (status IN ('در صف انتظار', 'آماده تحویل', 'تحویل‌داده‌شده', 'لغو شده', 'منقضی')),
      notes TEXT NOT NULL DEFAULT '',
      created_by INTEGER NULL,
      FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS auth_recovery (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      master_key TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- =========================================================================
    -- EXTENDED TABLES (Recommended Full Edition — Independent of Core)
    -- =========================================================================

    CREATE TABLE IF NOT EXISTS members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_code TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      member_type TEXT NOT NULL CHECK (member_type IN ('محصل', 'استاد', 'کارمند علمی')),
      faculty TEXT NOT NULL,
      semester_or_rank TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      max_loans INTEGER NOT NULL DEFAULT 3 CHECK (max_loans >= 1),
      status TEXT NOT NULL DEFAULT 'فعال' CHECK (status IN ('فعال', 'تعلیق', 'منقضی')),
      joined_date TEXT NOT NULL,
      expiry_date TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS loans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      book_id INTEGER NOT NULL,
      member_id INTEGER NOT NULL,
      issued_by INTEGER NULL,
      loan_date TEXT NOT NULL,
      due_date TEXT NOT NULL,
      return_date TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'امانت' CHECK (status IN ('امانت', 'تمدید شده', 'برگشت‌داده‌شده', 'تاخیردار')),
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE RESTRICT,
      FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE RESTRICT,
      FOREIGN KEY (issued_by) REFERENCES employees(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS fines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      loan_id INTEGER NULL,
      member_id INTEGER NOT NULL,
      days_overdue INTEGER NOT NULL DEFAULT 0,
      amount_afn INTEGER NOT NULL DEFAULT 0,
      paid_amount_afn INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'پرداخت‌نشده' CHECK (status IN ('پرداخت‌نشده', 'تسویه‌شده', 'بخشوده‌شده')),
      recorded_at TEXT NOT NULL DEFAULT (datetime('now')),
      paid_at TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE CASCADE,
      FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_id INTEGER NULL,
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL DEFAULT '',
      details TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS library_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Performance indexes for fast search, barcode lookup, and reporting
    CREATE INDEX IF NOT EXISTS idx_books_barcode ON books(barcode);
    CREATE INDEX IF NOT EXISTS idx_books_faculty ON books(faculty);
    CREATE INDEX IF NOT EXISTS idx_shifts_date ON shifts(shift_date);
    CREATE INDEX IF NOT EXISTS idx_visitors_date ON visitors(visit_date);
    CREATE INDEX IF NOT EXISTS idx_reservations_book_status ON reservations(book_id, status);
    CREATE INDEX IF NOT EXISTS idx_loans_status ON loans(status);
    CREATE INDEX IF NOT EXISTS idx_fines_status_member ON fines(status, member_id);
  `);

  // Safe migration for existing databases where fines.loan_id was originally NOT NULL
  const finesColumns = db.prepare('PRAGMA table_info(fines)').all() as unknown as Array<{
    name: string;
    notnull: number;
  }>;
  const loanIdCol = finesColumns.find((col) => col.name === 'loan_id');
  if (loanIdCol && loanIdCol.notnull === 1) {
    db.exec('PRAGMA foreign_keys = OFF;');
    try {
      db.exec(`
        BEGIN TRANSACTION;
        CREATE TABLE fines_migrated (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          loan_id INTEGER NULL,
          member_id INTEGER NOT NULL,
          days_overdue INTEGER NOT NULL DEFAULT 0,
          amount_afn INTEGER NOT NULL DEFAULT 0,
          paid_amount_afn INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'پرداخت‌نشده' CHECK (status IN ('پرداخت‌نشده', 'تسویه‌شده', 'بخشوده‌شده')),
          recorded_at TEXT NOT NULL DEFAULT (datetime('now')),
          paid_at TEXT NOT NULL DEFAULT '',
          notes TEXT NOT NULL DEFAULT '',
          FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE CASCADE,
          FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
        );
        INSERT INTO fines_migrated (id, loan_id, member_id, days_overdue, amount_afn, paid_amount_afn, status, recorded_at, paid_at, notes)
        SELECT id, loan_id, member_id, days_overdue, amount_afn, paid_amount_afn, status, recorded_at, paid_at, notes FROM fines;
        DROP TABLE fines;
        ALTER TABLE fines_migrated RENAME TO fines;
        CREATE INDEX IF NOT EXISTS idx_fines_status_member ON fines(status, member_id);
        COMMIT;
      `);
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  // Safe migration for existing databases where employees had CHECK (role IN (...)) or lacked permission columns
  const empTableDdl = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'employees'")
    .get() as { sql?: string } | undefined;
  const empCols = (
    db.prepare('PRAGMA table_info(employees)').all() as unknown as Array<{ name: string }>
  ).map((c) => c.name);
  if (
    (empTableDdl?.sql && empTableDdl.sql.includes('CHECK (role IN')) ||
    !empCols.includes('allowed_modules') ||
    !empCols.includes('permissions_json')
  ) {
    const hasAllowed = empCols.includes('allowed_modules');
    const hasPerms = empCols.includes('permissions_json');
    db.exec('PRAGMA foreign_keys = OFF;');
    try {
      db.exec(`
        BEGIN TRANSACTION;
        CREATE TABLE employees_migrated (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          employee_code TEXT NOT NULL UNIQUE,
          full_name TEXT NOT NULL,
          position TEXT NOT NULL,
          department TEXT NOT NULL DEFAULT 'کتابخانه مرکزی',
          phone TEXT NOT NULL DEFAULT '',
          email TEXT NOT NULL DEFAULT '',
          hire_date TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'librarian',
          username TEXT UNIQUE,
          password_hash TEXT,
          allowed_modules TEXT NULL,
          permissions_json TEXT NULL,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        INSERT INTO employees_migrated (
          id, employee_code, full_name, position, department, phone, email, hire_date, role, username, password_hash, allowed_modules, permissions_json, is_active, created_at
        )
        SELECT
          id, employee_code, full_name, position, department, phone, email, hire_date, role, username, password_hash,
          ${hasAllowed ? 'allowed_modules' : 'NULL'},
          ${hasPerms ? 'permissions_json' : 'NULL'},
          is_active, created_at
        FROM employees;
        DROP TABLE employees;
        ALTER TABLE employees_migrated RENAME TO employees;
        COMMIT;
      `);
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  // Safe migration for existing databases where visitors had hardcoded CHECK (purpose IN (...))
  const visitorTableDdl = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'visitors'")
    .get() as { sql?: string } | undefined;
  if (visitorTableDdl?.sql && visitorTableDdl.sql.includes('CHECK (purpose IN')) {
    db.exec('PRAGMA foreign_keys = OFF;');
    try {
      db.exec(`
        BEGIN TRANSACTION;
        CREATE TABLE visitors_migrated (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          full_name TEXT NOT NULL,
          visitor_code TEXT NOT NULL DEFAULT '',
          visitor_type TEXT NOT NULL CHECK (visitor_type IN ('محصل', 'استاد', 'مهمان')),
          faculty TEXT NOT NULL,
          purpose TEXT NOT NULL,
          visit_date TEXT NOT NULL,
          check_in_time TEXT NOT NULL,
          check_out_time TEXT NOT NULL DEFAULT '',
          notes TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        INSERT INTO visitors_migrated (id, full_name, visitor_code, visitor_type, faculty, purpose, visit_date, check_in_time, check_out_time, notes, created_at)
        SELECT id, full_name, visitor_code, visitor_type, faculty, purpose, visit_date, check_in_time, check_out_time, notes, created_at FROM visitors;
        DROP TABLE visitors;
        ALTER TABLE visitors_migrated RENAME TO visitors;
        CREATE INDEX IF NOT EXISTS idx_visitors_date ON visitors(visit_date);
        COMMIT;
      `);
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }
}
