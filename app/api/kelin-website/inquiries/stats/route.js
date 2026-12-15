import { requireAdmin } from '../../_lib/auth';
import { query } from '../../_lib/db';
import { jsonOk, jsonError } from '../../_lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    await requireAdmin(request);

    const totalsRows = await query(`
      SELECT
        COUNT(*) AS total,
        COALESCE(SUM(CASE WHEN unread_for_admin = 1 THEN 1 ELSE 0 END), 0) AS unread,
        COALESCE(SUM(CASE WHEN status = 'new' THEN 1 ELSE 0 END), 0) AS status_new,
        COALESCE(SUM(CASE WHEN status = 'read' THEN 1 ELSE 0 END), 0) AS status_read,
        COALESCE(SUM(CASE WHEN status = 'replied' THEN 1 ELSE 0 END), 0) AS status_replied,
        COALESCE(SUM(CASE WHEN created_at >= (NOW() - INTERVAL 7 DAY) THEN 1 ELSE 0 END), 0) AS last_7_days,
        COALESCE(SUM(CASE WHEN created_at >= (NOW() - INTERVAL 30 DAY) THEN 1 ELSE 0 END), 0) AS last_30_days
      FROM inquiries
    `);
    const totals = totalsRows[0] || {};

    const byType = await query(`
      SELECT inquiry_type AS label, COUNT(*) AS count
      FROM inquiries
      GROUP BY inquiry_type
      ORDER BY count DESC
      LIMIT 8
    `);

    const bySource = await query(`
      SELECT COALESCE(NULLIF(page_source, ''), 'Unknown') AS label, COUNT(*) AS count
      FROM inquiries
      GROUP BY COALESCE(NULLIF(page_source, ''), 'Unknown')
      ORDER BY count DESC
      LIMIT 8
    `);

    const daily = await query(`
      SELECT DATE(created_at) AS day, COUNT(*) AS count
      FROM inquiries
      WHERE created_at >= (CURDATE() - INTERVAL 13 DAY)
      GROUP BY DATE(created_at)
      ORDER BY day ASC
    `);

    const responseTimes = await query(`
      SELECT
        AVG(TIMESTAMPDIFF(SECOND, created_at, replied_at) / 3600.0) AS avg_hours_to_reply,
        COUNT(*) AS replied_count
      FROM inquiries
      WHERE replied_at IS NOT NULL
    `);

    return jsonOk({
      ok: true,
      stats: {
        totals: {
          total: Number(totals.total || 0),
          unread: Number(totals.unread || 0),
          status_new: Number(totals.status_new || 0),
          status_read: Number(totals.status_read || 0),
          status_replied: Number(totals.status_replied || 0),
          last_7_days: Number(totals.last_7_days || 0),
          last_30_days: Number(totals.last_30_days || 0),
        },
        byType,
        bySource,
        daily,
        responseTimes: responseTimes[0] || {},
      },
    });
  } catch (error) {
    return jsonError(error, error.status || 500);
  }
}
