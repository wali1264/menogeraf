import { Router } from 'express';
import { db } from '../../db/connection.ts';
import { requireAuth } from '../../security/auth.ts';

export const reportsRouter = Router();

reportsRouter.get('/', requireAuth, (_req, res) => {
  const booksByFaculty = db
    .prepare(
      `SELECT faculty,
              COUNT(*) AS titles,
              COALESCE(SUM(total_copies), 0) AS total_copies,
              COALESCE(SUM(available_copies), 0) AS available_copies
       FROM books GROUP BY faculty ORDER BY total_copies DESC`
    )
    .all();

  const visitorsByPurpose = db
    .prepare(
      `SELECT purpose, COUNT(*) AS count
       FROM visitors GROUP BY purpose ORDER BY count DESC`
    )
    .all();

  const reservationsSummary = db
    .prepare(
      `SELECT status, COUNT(*) AS count
       FROM reservations GROUP BY status`
    )
    .all();

  const loanStats = db
    .prepare(
      `SELECT COUNT(*) AS total_loans,
              SUM(CASE WHEN status IN ('امانت', 'تمدید شده') THEN 1 ELSE 0 END) AS active_loans,
              SUM(CASE WHEN status = 'تاخیردار' THEN 1 ELSE 0 END) AS overdue_loans,
              SUM(CASE WHEN status = 'برگشت‌داده‌شده' THEN 1 ELSE 0 END) AS returned_loans
       FROM loans`
    )
    .get();

  const fineStats = db
    .prepare(
      `SELECT COALESCE(SUM(amount_afn), 0) AS total_fines_afn,
              COALESCE(SUM(paid_amount_afn), 0) AS collected_afn,
              COALESCE(SUM(CASE WHEN status = 'پرداخت‌نشده' THEN amount_afn ELSE 0 END), 0) AS unpaid_afn
       FROM fines`
    )
    .get();

  const memberCount = db.prepare('SELECT COUNT(*) AS total_members FROM members').get();

  res.json({
    booksByFaculty,
    visitorsByPurpose,
    reservationsSummary,
    loanStats,
    fineStats,
    memberCount,
  });
});
