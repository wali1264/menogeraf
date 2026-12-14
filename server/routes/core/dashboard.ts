import { Router } from 'express';
import { db } from '../../db/connection.ts';
import { requireAuth } from '../../security/auth.ts';
import { getLocalIsoDate } from '../../utils/validation.ts';
import { syncReservations } from './reservations.ts';

export const dashboardRouter = Router();

dashboardRouter.get('/core', requireAuth, (_req, res) => {
  syncReservations();
  const today = getLocalIsoDate();

  const bookStats = db
    .prepare(
      `SELECT COUNT(*) AS total_titles,
              COALESCE(SUM(total_copies), 0) AS total_copies,
              COALESCE(SUM(available_copies), 0) AS available_copies
       FROM books`
    )
    .get() as { total_titles: number; total_copies: number; available_copies: number };

  const employeeStats = db
    .prepare('SELECT COUNT(*) AS total_employees, SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) AS active_employees FROM employees')
    .get() as { total_employees: number; active_employees: number };

  const todayShifts = db
    .prepare(
      `SELECT s.*, e.full_name AS employee_name, e.position AS employee_position
       FROM shifts s JOIN employees e ON e.id = s.employee_id
       WHERE s.shift_date = ?
       ORDER BY s.start_time ASC`
    )
    .all(today);

  const visitorStats = db
    .prepare(
      `SELECT COUNT(*) AS today_visitors,
              SUM(CASE WHEN check_out_time IS NULL OR check_out_time = '' THEN 1 ELSE 0 END) AS currently_inside
       FROM visitors WHERE visit_date = ?`
    )
    .get(today) as { today_visitors: number; currently_inside: number };

  const reservationStats = db
    .prepare(
      `SELECT SUM(CASE WHEN status = 'در صف انتظار' THEN 1 ELSE 0 END) AS waiting_count,
              SUM(CASE WHEN status = 'آماده تحویل' THEN 1 ELSE 0 END) AS ready_count
       FROM reservations`
    )
    .get() as { waiting_count: number; ready_count: number };

  const priorityReservations = db
    .prepare(
      `SELECT r.*, b.title AS book_title, b.barcode AS book_barcode, b.available_copies
       FROM reservations r
       JOIN books b ON b.id = r.book_id
       WHERE r.status IN ('آماده تحویل', 'در صف انتظار')
       ORDER BY CASE r.status WHEN 'آماده تحویل' THEN 1 ELSE 2 END ASC, r.priority_number ASC
       LIMIT 6`
    )
    .all();

  const facultyBreakdown = db
    .prepare(
      `SELECT faculty, COUNT(*) AS titles_count, COALESCE(SUM(total_copies), 0) AS copies_count
       FROM books GROUP BY faculty ORDER BY copies_count DESC`
    )
    .all();

  const recentVisitors = db
    .prepare('SELECT * FROM visitors ORDER BY visit_date DESC, id DESC LIMIT 5')
    .all();

  // Integrated Circulation, Members & Fines overview (non-blocking if extended tables absent)
  let extendedStats = {
    activeMembers: 0,
    activeLoans: 0,
    overdueLoans: 0,
    unpaidFinesAfn: 0,
  };
  let overdueLoansPreview: Array<{
    id: number;
    book_title: string;
    book_barcode: string;
    member_name: string;
    member_code: string;
    due_date: string;
  }> = [];

  try {
    db.prepare(
      "UPDATE loans SET status = 'تاخیردار' WHERE status IN ('امانت', 'تمدید شده') AND due_date < ?"
    ).run(today);
    db.prepare(
      "UPDATE members SET status = 'منقضی' WHERE status = 'فعال' AND expiry_date != '' AND expiry_date < ?"
    ).run(today);

    const mRow = db
      .prepare("SELECT COUNT(*) AS cnt FROM members WHERE status = 'فعال'")
      .get() as { cnt: number };
    const lRow = db
      .prepare(
        `SELECT SUM(CASE WHEN status IN ('امانت', 'تمدید شده', 'تاخیردار') THEN 1 ELSE 0 END) AS active_loans,
                SUM(CASE WHEN status = 'تاخیردار' THEN 1 ELSE 0 END) AS overdue_loans
         FROM loans`
      )
      .get() as { active_loans: number; overdue_loans: number };
    const fRow = db
      .prepare(
        "SELECT COALESCE(SUM(MAX(0, amount_afn - paid_amount_afn)), 0) AS unpaid_afn FROM fines WHERE status = 'پرداخت‌نشده'"
      )
      .get() as { unpaid_afn: number };

    extendedStats = {
      activeMembers: Number(mRow?.cnt || 0),
      activeLoans: Number(lRow?.active_loans || 0),
      overdueLoans: Number(lRow?.overdue_loans || 0),
      unpaidFinesAfn: Number(fRow?.unpaid_afn || 0),
    };

    overdueLoansPreview = db
      .prepare(
        `SELECT l.id, l.due_date, b.title AS book_title, b.barcode AS book_barcode,
                m.full_name AS member_name, m.member_code
         FROM loans l
         JOIN books b ON b.id = l.book_id
         JOIN members m ON m.id = l.member_id
         WHERE l.status = 'تاخیردار'
         ORDER BY l.due_date ASC
         LIMIT 5`
      )
      .all() as unknown as typeof overdueLoansPreview;
  } catch {
    // Extended tables optional
  }

  res.json({
    stats: {
      totalTitles: Number(bookStats.total_titles || 0),
      totalCopies: Number(bookStats.total_copies || 0),
      availableCopies: Number(bookStats.available_copies || 0),
      activeEmployees: Number(employeeStats.active_employees || 0),
      totalEmployees: Number(employeeStats.total_employees || 0),
      todayShiftsCount: todayShifts.length,
      todayVisitors: Number(visitorStats.today_visitors || 0),
      currentlyInside: Number(visitorStats.currently_inside || 0),
      waitingReservations: Number(reservationStats.waiting_count || 0),
      readyReservations: Number(reservationStats.ready_count || 0),
      ...extendedStats,
    },
    todayShifts,
    priorityReservations,
    facultyBreakdown,
    recentVisitors,
    overdueLoansPreview,
  });
});
