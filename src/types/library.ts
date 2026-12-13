export type UserRole = 'manager' | 'librarian' | 'assistant';

export type AppMode = 'professor' | 'recommended';

export type ModuleId =
  | 'dashboard'
  | 'books'
  | 'employees'
  | 'shifts'
  | 'visitors'
  | 'reservations'
  | 'members'
  | 'loans'
  | 'fines'
  | 'reports'
  | 'settings';

export interface SessionUser {
  id: number;
  username: string;
  fullName: string;
  role: UserRole;
  position: string;
}

export interface Book {
  id: number;
  isbn: string;
  barcode: string;
  title: string;
  author: string;
  publisher: string;
  publish_year: number;
  faculty: string;
  category: string;
  language: string;
  shelf_location: string;
  total_copies: number;
  available_copies: number;
  description: string;
  created_at: string;
  updated_at: string;
}

export interface Employee {
  id: number;
  employee_code: string;
  full_name: string;
  position: string;
  department: string;
  phone: string;
  email: string;
  hire_date: string;
  role: UserRole;
  username: string | null;
  is_active: number;
  has_password?: number;
  created_at: string;
}

export interface Shift {
  id: number;
  employee_id: number;
  employee_name: string;
  employee_code: string;
  employee_position: string;
  shift_date: string;
  shift_type: 'صبح' | 'بعدازظهر' | 'عصر/اضافی';
  start_time: string;
  end_time: string;
  hall_name: string;
  status: 'برنامه‌ریزی‌شده' | 'در حال اجرا' | 'تکمیل‌شده' | 'غایب';
  notes: string;
}

export interface Visitor {
  id: number;
  full_name: string;
  visitor_code: string;
  visitor_type: 'محصل' | 'استاد' | 'مهمان';
  faculty: string;
  purpose: 'مطالعه سالن' | 'تحقیق و مونوگراف' | 'امانت و بازگشت' | 'منابع دیجیتال' | 'رزرو کتاب';
  visit_date: string;
  check_in_time: string;
  check_out_time: string;
  notes: string;
}

export interface Reservation {
  id: number;
  book_id: number;
  book_title: string;
  book_barcode: string;
  book_author: string;
  available_copies: number;
  shelf_location: string;
  requester_name: string;
  requester_code: string;
  faculty: string;
  phone: string;
  priority_number: number;
  reserved_at: string;
  expires_at: string;
  status: 'در صف انتظار' | 'آماده تحویل' | 'تحویل‌داده‌شده' | 'لغو شده' | 'منقضی';
  notes: string;
}

export interface Member {
  id: number;
  member_code: string;
  full_name: string;
  member_type: 'محصل' | 'استاد' | 'کارمند علمی';
  faculty: string;
  semester_or_rank: string;
  phone: string;
  email: string;
  max_loans: number;
  status: 'فعال' | 'تعلیق' | 'منقضی';
  joined_date: string;
  expiry_date: string;
  active_loans_count?: number;
}

export interface Loan {
  id: number;
  book_id: number;
  book_title: string;
  book_barcode: string;
  member_id: number;
  member_name: string;
  member_code: string;
  member_faculty: string;
  issued_by_name?: string;
  loan_date: string;
  due_date: string;
  return_date: string;
  status: 'امانت' | 'تمدید شده' | 'برگشت‌داده‌شده' | 'تاخیردار';
  notes: string;
}

export interface Fine {
  id: number;
  loan_id: number;
  member_id: number;
  member_name: string;
  member_code: string;
  faculty: string;
  book_title: string;
  days_overdue: number;
  amount_afn: number;
  paid_amount_afn: number;
  status: 'پرداخت‌نشده' | 'تسویه‌شده' | 'بخشوده‌شده';
  recorded_at: string;
  paid_at: string;
  notes: string;
}

export interface AuditLog {
  id: number;
  actor_id: number | null;
  actor_name: string;
  actor_role: string;
  action: string;
  entity_type: string;
  entity_id: string;
  details: string;
  created_at: string;
}

export interface CoreDashboardData {
  stats: {
    totalTitles: number;
    totalCopies: number;
    availableCopies: number;
    activeEmployees: number;
    totalEmployees: number;
    todayShiftsCount: number;
    todayVisitors: number;
    currentlyInside: number;
    waitingReservations: number;
    readyReservations: number;
  };
  todayShifts: Shift[];
  priorityReservations: Reservation[];
  facultyBreakdown: Array<{ faculty: string; titles_count: number; copies_count: number }>;
  recentVisitors: Visitor[];
}
