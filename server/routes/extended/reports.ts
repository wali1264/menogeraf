import { Router } from 'express';
import { db } from '../../db/connection.ts';
import { requireAccess, requireAuth } from '../../security/auth.ts';
import { cleanString, getLocalIsoDate, isValidIsoDate, toJalaliYearMonth } from '../../utils/validation.ts';
import { syncReservations } from '../core/reservations.ts';

export const reportsRouter = Router();

function syncLiveStatusesForReports(): void {
  syncReservations();
  const todayStr = getLocalIsoDate();
  db.prepare(
    `UPDATE loans
     SET status = 'تاخیردار'
     WHERE status IN ('امانت', 'تمدید شده')
       AND due_date < ?`
  ).run(todayStr);

  db.prepare(
    `UPDATE members
     SET status = 'منقضی'
     WHERE status = 'فعال'
       AND expiry_date != ''
       AND expiry_date < ?`
  ).run(todayStr);
}

function getDailyFinePolicy(): { library_name: string; daily_fine_afn: number } {
  const rows = db
    .prepare("SELECT key, value FROM library_settings WHERE key IN ('library_name', 'daily_fine_afn')")
    .all() as unknown as Array<{ key: string; value: string }>;
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const rawFine = map.get('daily_fine_afn');
  const parsedFine = rawFine !== undefined ? Number(rawFine) : 20;
  const dailyFine = Number.isFinite(parsedFine) && parsedFine >= 0 ? parsedFine : 20;
  return {
    library_name: map.get('library_name') || 'کتابخانه مرکزی پوهنتون غرجستان',
    daily_fine_afn: dailyFine,
  };
}

reportsRouter.get('/', requireAuth, requireAccess({ anyModule: ['reports'] }), (req, res) => {
  syncLiveStatusesForReports();
  const policy = getDailyFinePolicy();
  const todayStr = getLocalIsoDate();

  const rawFrom = cleanString(req.query.from, 20);
  const rawTo = cleanString(req.query.to, 20);
  const faculty = cleanString(req.query.faculty, 80);

  const fromDate = rawFrom && isValidIsoDate(rawFrom) ? rawFrom : '';
  const toDate = rawTo && isValidIsoDate(rawTo) ? rawTo : '';
  if (fromDate && toDate && fromDate > toDate) {
    res.status(400).json({ error: 'تاریخ شروع گزارش نمی‌تواند بزرگ‌تر از تاریخ پایان باشد.' });
    return;
  }
  const activeFaculty = faculty && faculty !== 'همه' ? faculty : '';

  // 1. Books inventory & circulation by faculty
  let booksFacultySql = `
    SELECT b.faculty,
           COUNT(DISTINCT b.id) AS titles,
           COALESCE(SUM(b.total_copies), 0) AS total_copies,
           COALESCE(SUM(b.available_copies), 0) AS available_copies,
           COALESCE(SUM(b.total_copies - b.available_copies), 0) AS loaned_copies,
           (
             SELECT COUNT(*)
             FROM loans l
             JOIN books lb ON lb.id = l.book_id
             WHERE lb.faculty = b.faculty
               AND l.status IN ('امانت', 'تمدید شده', 'تاخیردار')
           ) AS active_loans_count
    FROM books b
    WHERE 1=1
  `;
  const booksFacultyParams: unknown[] = [];
  if (activeFaculty) {
    booksFacultySql += ' AND b.faculty = ?';
    booksFacultyParams.push(activeFaculty);
  }
  booksFacultySql += ' GROUP BY b.faculty ORDER BY total_copies DESC';
  const booksByFaculty = db.prepare(booksFacultySql).all(...booksFacultyParams);

  // 2. Inventory summary
  let invSql = `
    SELECT COUNT(*) AS total_titles,
           COALESCE(SUM(total_copies), 0) AS total_copies,
           COALESCE(SUM(available_copies), 0) AS available_copies
    FROM books WHERE 1=1
  `;
  const invParams: unknown[] = [];
  if (activeFaculty) {
    invSql += ' AND faculty = ?';
    invParams.push(activeFaculty);
  }
  const invRow = db.prepare(invSql).get(...invParams) as {
    total_titles: number;
    total_copies: number;
    available_copies: number;
  };

  // 3. Members summary & breakdown by member_type
  let memberSummarySql = `
    SELECT COUNT(*) AS total_members,
           SUM(CASE WHEN status = 'فعال' THEN 1 ELSE 0 END) AS active_members,
           SUM(CASE WHEN status = 'تعلیق' THEN 1 ELSE 0 END) AS suspended_members,
           SUM(CASE WHEN status = 'منقضی' THEN 1 ELSE 0 END) AS expired_members
    FROM members WHERE 1=1
  `;
  const memberParams: unknown[] = [];
  if (activeFaculty) {
    memberSummarySql += ' AND faculty = ?';
    memberParams.push(activeFaculty);
  }
  const memberSummaryRow = db.prepare(memberSummarySql).get(...memberParams) as {
    total_members: number;
    active_members: number;
    suspended_members: number;
    expired_members: number;
  };

  let membersByTypeSql = 'SELECT member_type, COUNT(*) AS count FROM members WHERE 1=1';
  if (activeFaculty) membersByTypeSql += ' AND faculty = ?';
  membersByTypeSql += ' GROUP BY member_type ORDER BY count DESC';
  const membersByType = db.prepare(membersByTypeSql).all(...memberParams);

  // 4. Loans stats (period + faculty filtered)
  let loanWhere = ' WHERE 1=1';
  const loanParams: unknown[] = [];
  if (activeFaculty) {
    loanWhere += ' AND m.faculty = ?';
    loanParams.push(activeFaculty);
  }
  if (fromDate) {
    loanWhere += ' AND l.loan_date >= ?';
    loanParams.push(fromDate);
  }
  if (toDate) {
    loanWhere += ' AND l.loan_date <= ?';
    loanParams.push(toDate);
  }

  const loanStatsRow = db
    .prepare(
      `SELECT COUNT(*) AS total_loans,
              SUM(CASE WHEN l.status IN ('امانت', 'تمدید شده') THEN 1 ELSE 0 END) AS active_loans,
              SUM(CASE WHEN l.status = 'تاخیردار' THEN 1 ELSE 0 END) AS overdue_loans,
              SUM(CASE WHEN l.status = 'برگشت‌داده‌شده' THEN 1 ELSE 0 END) AS returned_loans
       FROM loans l
       JOIN members m ON m.id = l.member_id
       ${loanWhere}`
    )
    .get(...loanParams) as {
    total_loans: number;
    active_loans: number;
    overdue_loans: number;
    returned_loans: number;
  };

  // 5. Fines stats (period + faculty filtered)
  let fineWhere = ' WHERE 1=1';
  const fineParams: unknown[] = [];
  if (activeFaculty) {
    fineWhere += ' AND m.faculty = ?';
    fineParams.push(activeFaculty);
  }
  if (fromDate) {
    fineWhere += ' AND substr(f.recorded_at, 1, 10) >= ?';
    fineParams.push(fromDate);
  }
  if (toDate) {
    fineWhere += ' AND substr(f.recorded_at, 1, 10) <= ?';
    fineParams.push(toDate);
  }

  const fineStatsRow = db
    .prepare(
      `SELECT COALESCE(SUM(f.amount_afn), 0) AS total_fines_afn,
              COALESCE(SUM(f.paid_amount_afn), 0) AS collected_afn,
              COALESCE(SUM(CASE WHEN f.status = 'پرداخت‌نشده' THEN MAX(0, f.amount_afn - f.paid_amount_afn) ELSE 0 END), 0) AS unpaid_afn,
              COALESCE(SUM(CASE WHEN f.status = 'بخشوده‌شده' THEN MAX(0, f.amount_afn - f.paid_amount_afn) ELSE 0 END), 0) AS waived_afn
       FROM fines f
       JOIN members m ON m.id = f.member_id
       ${fineWhere}`
    )
    .get(...fineParams) as {
    total_fines_afn: number;
    collected_afn: number;
    unpaid_afn: number;
    waived_afn: number;
  };

  // 6. Visitors by purpose (period + faculty filtered)
  let visitorWhere = ' WHERE 1=1';
  const visitorParams: unknown[] = [];
  if (activeFaculty) {
    visitorWhere += ' AND faculty = ?';
    visitorParams.push(activeFaculty);
  }
  if (fromDate) {
    visitorWhere += ' AND visit_date >= ?';
    visitorParams.push(fromDate);
  }
  if (toDate) {
    visitorWhere += ' AND visit_date <= ?';
    visitorParams.push(toDate);
  }

  const visitorsByPurpose = db
    .prepare(
      `SELECT purpose, COUNT(*) AS count
       FROM visitors ${visitorWhere}
       GROUP BY purpose ORDER BY count DESC`
    )
    .all(...visitorParams) as unknown as Array<{ purpose: string; count: number }>;

  const totalVisitors = visitorsByPurpose.reduce((acc, v) => acc + Number(v.count || 0), 0);

  // 7. Reservations summary
  let resWhere = ' WHERE 1=1';
  const resParams: unknown[] = [];
  if (activeFaculty) {
    resWhere += ' AND faculty = ?';
    resParams.push(activeFaculty);
  }
  if (fromDate) {
    resWhere += ' AND substr(reserved_at, 1, 10) >= ?';
    resParams.push(fromDate);
  }
  if (toDate) {
    resWhere += ' AND substr(reserved_at, 1, 10) <= ?';
    resParams.push(toDate);
  }
  const reservationsSummary = db
    .prepare(
      `SELECT status, COUNT(*) AS count
       FROM reservations ${resWhere}
       GROUP BY status ORDER BY count DESC`
    )
    .all(...resParams) as unknown as Array<{ status: string; count: number }>;

  // 8. Top Borrowed Books (Top 10)
  let topBooksWhere = ' WHERE 1=1';
  const topBooksParams: unknown[] = [];
  if (activeFaculty) {
    topBooksWhere += ' AND b.faculty = ?';
    topBooksParams.push(activeFaculty);
  }
  const loanDateSubClause = [
    fromDate ? ' AND l.loan_date >= ?' : '',
    toDate ? ' AND l.loan_date <= ?' : '',
  ].join('');
  const loanDateSubParams = [...(fromDate ? [fromDate] : []), ...(toDate ? [toDate] : [])];
  const resDateSubClause = [
    fromDate ? ' AND substr(r.reserved_at, 1, 10) >= ?' : '',
    toDate ? ' AND substr(r.reserved_at, 1, 10) <= ?' : '',
  ].join('');
  const resDateSubParams = [...(fromDate ? [fromDate] : []), ...(toDate ? [toDate] : [])];

  const topBorrowedBooks = db
    .prepare(
      `WITH book_stats AS (
         SELECT b.id, b.title, b.author, b.barcode, b.faculty, b.total_copies, b.available_copies,
                (SELECT COUNT(*) FROM loans l WHERE l.book_id = b.id${loanDateSubClause}) AS loans_count,
                (SELECT COUNT(*) FROM reservations r WHERE r.book_id = b.id${resDateSubClause}) AS reservations_count
         FROM books b
         ${topBooksWhere}
       )
       SELECT * FROM book_stats
       WHERE loans_count > 0 OR reservations_count > 0
       ORDER BY loans_count DESC, reservations_count DESC, id ASC
       LIMIT 10`
    )
    .all(...loanDateSubParams, ...resDateSubParams, ...topBooksParams);

  // 9. Top Active Members (Top 10)
  let topMembersWhere = ' WHERE 1=1';
  const topMembersParams: unknown[] = [];
  if (activeFaculty) {
    topMembersWhere += ' AND m.faculty = ?';
    topMembersParams.push(activeFaculty);
  }
  const topActiveMembers = db
    .prepare(
      `WITH member_stats AS (
         SELECT m.id, m.full_name, m.member_code, m.member_type, m.faculty,
                (SELECT COUNT(*) FROM loans l WHERE l.member_id = m.id${loanDateSubClause}) AS loans_count,
                (SELECT COUNT(*) FROM loans l WHERE l.member_id = m.id AND l.status IN ('امانت', 'تمدید شده', 'تاخیردار')) AS active_loans_count,
                COALESCE((SELECT SUM(MAX(0, f.amount_afn - f.paid_amount_afn)) FROM fines f WHERE f.member_id = m.id AND f.status = 'پرداخت‌نشده'), 0) AS unpaid_fines_afn
         FROM members m
         ${topMembersWhere}
       )
       SELECT * FROM member_stats
       WHERE loans_count > 0
       ORDER BY loans_count DESC, active_loans_count DESC, id ASC
       LIMIT 10`
    )
    .all(...loanDateSubParams, ...topMembersParams);

  // 10. Overdue Loans Follow-up List
  const overdueLoansRaw = db
    .prepare(
      `SELECT l.id, l.loan_date, l.due_date, l.status,
              b.title AS book_title, b.barcode AS book_barcode,
              m.full_name AS member_name, m.member_code, m.faculty AS member_faculty, m.phone AS member_phone
       FROM loans l
       JOIN books b ON b.id = l.book_id
       JOIN members m ON m.id = l.member_id
       ${loanWhere} AND l.status = 'تاخیردار'
       ORDER BY l.due_date ASC
       LIMIT 250`
    )
    .all(...loanParams) as unknown as Array<{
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
  }>;

  const todayMs = Date.parse(`${todayStr}T00:00:00Z`);
  const overdueLoansList = overdueLoansRaw.map((row) => {
    const dueMs = Date.parse(`${row.due_date.slice(0, 10)}T00:00:00Z`);
    const daysOverdue = Number.isNaN(dueMs) ? 0 : Math.max(0, Math.floor((todayMs - dueMs) / 86400000));
    return {
      ...row,
      days_overdue: daysOverdue,
      estimated_fine_afn: daysOverdue * policy.daily_fine_afn,
    };
  });

  // 11. Unpaid Fines List
  const unpaidFinesList = db
    .prepare(
      `SELECT f.id, f.days_overdue, f.amount_afn, f.paid_amount_afn, f.recorded_at, f.notes,
              MAX(0, f.amount_afn - f.paid_amount_afn) AS remaining_afn,
              m.full_name AS member_name, m.member_code, m.faculty, m.phone AS member_phone,
              COALESCE(b.title, 'خسارت / جریمه متفرقه کتابخانه') AS book_title
       FROM fines f
       JOIN members m ON m.id = f.member_id
       LEFT JOIN loans l ON l.id = f.loan_id
       LEFT JOIN books b ON b.id = l.book_id
       ${fineWhere} AND f.status = 'پرداخت‌نشده'
       ORDER BY remaining_afn DESC, f.id DESC
       LIMIT 250`
    )
    .all(...fineParams);

  // 12. Monthly Circulation & Visitor Trends (grouped accurately by Jalali/Shamsi month)
  const loanDates = db
    .prepare(
      `SELECT l.loan_date
       FROM loans l
       JOIN members m ON m.id = l.member_id
       ${loanWhere}`
    )
    .all(...loanParams) as unknown as Array<{ loan_date: string }>;

  const visitorDates = db
    .prepare(
      `SELECT visit_date
       FROM visitors ${visitorWhere}`
    )
    .all(...visitorParams) as unknown as Array<{ visit_date: string }>;

  const fineRows = db
    .prepare(
      `SELECT f.recorded_at, f.amount_afn
       FROM fines f
       JOIN members m ON m.id = f.member_id
       ${fineWhere}`
    )
    .all(...fineParams) as unknown as Array<{ recorded_at: string; amount_afn: number }>;

  const loanMap = new Map<string, number>();
  for (const row of loanDates) {
    const ym = toJalaliYearMonth(row.loan_date);
    if (ym) loanMap.set(ym, (loanMap.get(ym) ?? 0) + 1);
  }

  const visitorMap = new Map<string, number>();
  for (const row of visitorDates) {
    const ym = toJalaliYearMonth(row.visit_date);
    if (ym) visitorMap.set(ym, (visitorMap.get(ym) ?? 0) + 1);
  }

  const fineMap = new Map<string, number>();
  for (const row of fineRows) {
    const ym = toJalaliYearMonth(row.recorded_at);
    if (ym) fineMap.set(ym, (fineMap.get(ym) ?? 0) + Number(row.amount_afn || 0));
  }

  const monthsSet = new Set<string>([...loanMap.keys(), ...visitorMap.keys(), ...fineMap.keys()]);

  const monthlyTrend = Array.from(monthsSet)
    .filter(Boolean)
    .sort()
    .slice(-6)
    .map((month) => ({
      month,
      loans_count: loanMap.get(month) ?? 0,
      visitors_count: visitorMap.get(month) ?? 0,
      fines_afn: fineMap.get(month) ?? 0,
    }));

  const waitingReservations =
    reservationsSummary.find((r) => r.status === 'در صف انتظار')?.count ?? 0;
  const readyReservations =
    reservationsSummary.find((r) => r.status === 'آماده تحویل')?.count ?? 0;

  res.json({
    filters: { from: fromDate, to: toDate, faculty: activeFaculty || 'همه' },
    policy,
    summary: {
      totalTitles: Number(invRow.total_titles || 0),
      totalCopies: Number(invRow.total_copies || 0),
      availableCopies: Number(invRow.available_copies || 0),
      loanedCopies: Math.max(0, Number(invRow.total_copies || 0) - Number(invRow.available_copies || 0)),
      totalMembers: Number(memberSummaryRow.total_members || 0),
      activeMembers: Number(memberSummaryRow.active_members || 0),
      suspendedMembers: Number(memberSummaryRow.suspended_members || 0),
      expiredMembers: Number(memberSummaryRow.expired_members || 0),
      totalLoans: Number(loanStatsRow.total_loans || 0),
      activeLoans: Number(loanStatsRow.active_loans || 0),
      overdueLoans: Number(loanStatsRow.overdue_loans || 0),
      returnedLoans: Number(loanStatsRow.returned_loans || 0),
      totalFinesAfn: Number(fineStatsRow.total_fines_afn || 0),
      collectedFinesAfn: Number(fineStatsRow.collected_afn || 0),
      unpaidFinesAfn: Number(fineStatsRow.unpaid_afn || 0),
      waivedFinesAfn: Number(fineStatsRow.waived_afn || 0),
      totalVisitors,
      waitingReservations: Number(waitingReservations),
      readyReservations: Number(readyReservations),
    },
    booksByFaculty,
    visitorsByPurpose,
    membersByType,
    reservationsSummary,
    topBorrowedBooks,
    topActiveMembers,
    overdueLoansList,
    unpaidFinesList,
    monthlyTrend,
  });
});
