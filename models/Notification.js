import db from '../config/database.js';

export default class Notification {
    static async refreshPaymentReminders() {
        await db.execute(`
            INSERT IGNORE INTO dashboard_notifications
                (source_type, source_id, reminder_type, student_id, student_name, title, amount, due_date, message)
            SELECT 'scheduled_payment', sp.id,
                   CASE WHEN sp.scheduled_date = CURDATE() THEN 'DUE_TODAY' ELSE 'ONE_DAY_BEFORE' END,
                   s.id, s.student_name, COALESCE(sp.reference_number, 'Scheduled payment'),
                   GREATEST(sp.scheduled_amount - sp.received_amount, 0), sp.scheduled_date,
                   CASE WHEN sp.scheduled_date = CURDATE() THEN 'Payment is due today.' ELSE 'Payment is due tomorrow.' END
            FROM scheduled_payments sp
            JOIN students s ON s.id = sp.student_id
            WHERE s.is_archived = FALSE AND sp.status IN ('UPCOMING', 'PARTIAL')
              AND sp.scheduled_amount > sp.received_amount
              AND sp.scheduled_date IN (CURDATE(), DATE_ADD(CURDATE(), INTERVAL 1 DAY))
        `);
        await db.execute(`
            INSERT IGNORE INTO dashboard_notifications
                (source_type, source_id, reminder_type, student_id, student_name, title, amount, due_date, message)
            SELECT 'student_installment', i.id,
                   CASE WHEN i.due_date = CURDATE() THEN 'DUE_TODAY' ELSE 'ONE_DAY_BEFORE' END,
                   s.id, s.student_name, i.title,
                   GREATEST(i.amount - COALESCE(p.paid, 0), 0), i.due_date,
                   CASE WHEN i.due_date = CURDATE() THEN 'Installment is due today.' ELSE 'Installment is due tomorrow.' END
            FROM student_installments i
            JOIN students s ON s.id = i.student_id
            LEFT JOIN (
                SELECT installment_id, SUM(amount) AS paid
                FROM student_payments WHERE status = 'PAID' GROUP BY installment_id
            ) p ON p.installment_id = i.id
            WHERE s.is_archived = FALSE AND i.is_cancelled = FALSE
              AND i.due_date IN (CURDATE(), DATE_ADD(CURDATE(), INTERVAL 1 DAY))
              AND i.amount > COALESCE(p.paid, 0)
        `);
    }

    static async listRecent(limit = 12) {
        const safeLimit = Math.max(1, Math.min(50, Number(limit) || 12));
        const [rows] = await db.query(`
            SELECT id, student_id, student_name, title, amount, due_date, message,
                   reminder_type, is_read, created_at
            FROM dashboard_notifications
            ORDER BY is_read ASC, due_date ASC, id DESC
            LIMIT ${safeLimit}
        `);
        return rows;
    }

    static async markRead(id) {
        await db.execute('UPDATE dashboard_notifications SET is_read = TRUE, read_at = CURRENT_TIMESTAMP WHERE id = ?', [id]);
    }

    static async markAllRead() {
        await db.execute('UPDATE dashboard_notifications SET is_read = TRUE, read_at = CURRENT_TIMESTAMP WHERE is_read = FALSE');
    }
}
