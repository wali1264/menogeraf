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
  ready_reservations_count?: number;
  waiting_reservations_count?: number;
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
  overdue_loans_count?: number;
  unpaid_fines_afn?: number;
}

export interface Loan {
  id: number;
  book_id: number;
  book_title: string;
  book_barcode: string;
  book_author?: string;
  book_faculty?: string;
  shelf_location?: string;
  member_id: number;
  member_name: string;
  member_code: string;
  member_faculty: string;
  member_type?: string;
  member_phone?: string;
  max_loans?: number;
  issued_by_name?: string;
  loan_date: string;
  due_date: string;
  return_date: string;
  status: 'امانت' | 'تمدید شده' | 'برگشت‌داده‌شده' | 'تاخیردار';
  notes: string;
  days_remaining?: number;
  days_overdue?: number;
  estimated_fine_afn?: number;
  waiting_reservations_count?: number;
  recorded_fine_afn?: number | null;
  recorded_fine_status?: string | null;
}

export interface LoanPolicy {
  library_name: string;
  max_loan_days: number;
  daily_fine_afn: number;
}

export interface ReturnPreview {
  loan: Loan;
  days_overdue: number;
  daily_fine_afn: number;
  fine_amount_afn: number;
  next_reservation: {
    id: number;
    requester_name: string;
    requester_code: string;
    phone: string;
    faculty: string;
  } | null;
}

export type LoanPrefill =
  | { kind: 'book'; book: Book }
  | { kind: 'reservation'; reservation: Reservation }
  | { kind: 'member'; member: Member };

export interface MemberProfile {
  member: Member;
  loans: Loan[];
  reservations: Reservation[];
  fines: Fine[];
}

export interface Fine {
  id: number;
  loan_id: number | null;
  member_id: number;
  member_name: string;
  member_code: string;
  member_phone?: string;
  faculty: string;
  book_title: string;
  book_barcode?: string;
  days_overdue: number;
  amount_afn: number;
  paid_amount_afn: number;
  remaining_afn?: number;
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
    activeMembers?: number;
    activeLoans?: number;
    overdueLoans?: number;
    unpaidFinesAfn?: number;
  };
  todayShifts: Shift[];
  priorityReservations: Reservation[];
  facultyBreakdown: Array<{ faculty: string; titles_count: number; copies_count: number }>;
  recentVisitors: Visitor[];
  overdueLoansPreview?: Array<{
    id: number;
    book_title: string;
    book_barcode: string;
    member_name: string;
    member_code: string;
    due_date: string;
  }>;
}

export interface ReportsData {
  filters: {
    from: string;
    to: string;
    faculty: string;
  };
  policy: {
    library_name: string;
    daily_fine_afn: number;
  };
  summary: {
    totalTitles: number;
    totalCopies: number;
    availableCopies: number;
    loanedCopies: number;
    totalMembers: number;
    activeMembers: number;
    suspendedMembers: number;
    expiredMembers: number;
    totalLoans: number;
    activeLoans: number;
    overdueLoans: number;
    returnedLoans: number;
    totalFinesAfn: number;
    collectedFinesAfn: number;
    unpaidFinesAfn: number;
    waivedFinesAfn: number;
    totalVisitors: number;
    waitingReservations: number;
    readyReservations: number;
  };
  booksByFaculty: Array<{
    faculty: string;
    titles: number;
    total_copies: number;
    available_copies: number;
    loaned_copies: number;
    active_loans_count: number;
  }>;
  visitorsByPurpose: Array<{ purpose: string; count: number }>;
  membersByType: Array<{ member_type: string; count: number }>;
  reservationsSummary: Array<{ status: string; count: number }>;
  topBorrowedBooks: Array<{
    id: number;
    title: string;
    author: string;
    barcode: string;
    faculty: string;
    total_copies: number;
    available_copies: number;
    loans_count: number;
    reservations_count: number;
  }>;
  topActiveMembers: Array<{
    id: number;
    full_name: string;
    member_code: string;
    member_type: string;
    faculty: string;
    loans_count: number;
    active_loans_count: number;
    unpaid_fines_afn: number;
  }>;
  overdueLoansList: Array<{
    id: number;
    loan_date: string;
    due_date: string;
    status: string;
    book_title: string;
    book_barcode: string;
    member_name: string;
    member_code: string;
    member_faculty: string;
    member_phone: string;
    days_overdue: number;
    estimated_fine_afn: number;
  }>;
  unpaidFinesList: Array<{
    id: number;
    days_overdue: number;
    amount_afn: number;
    paid_amount_afn: number;
    remaining_afn: number;
    recorded_at: string;
    notes: string;
    member_name: string;
    member_code: string;
    faculty: string;
    member_phone: string;
    book_title: string;
  }>;
  monthlyTrend: Array<{
    month: string;
    loans_count: number;
    visitors_count: number;
    fines_afn: number;
  }>;
}
