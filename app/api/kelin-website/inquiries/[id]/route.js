import { requireAdmin } from '../../_lib/auth';
import { query, queryInsert } from '../../_lib/db';
import { jsonOk, jsonError } from '../../_lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function ensureConversationMessages(inquiry) {
  const existing = await query(
    'SELECT COUNT(*) AS c FROM inquiry_messages WHERE inquiry_id = ?',
    [inquiry.id]
  );

  if (Number(existing[0]?.c || 0) === 0 && inquiry.message) {
    await queryInsert(
      `INSERT INTO inquiry_messages (inquiry_id, sender_type, sender_name, body, created_at)
       VALUES (?, 'visitor', ?, ?, ?)`,
      [inquiry.id, inquiry.name, inquiry.message, inquiry.created_at]
    );
  }

  if (inquiry.admin_reply) {
    const adminCount = await query(
      `SELECT COUNT(*) AS c
       FROM inquiry_messages
       WHERE inquiry_id = ? AND sender_type = 'admin' AND body = ?`,
      [inquiry.id, inquiry.admin_reply]
    );
    if (Number(adminCount[0]?.c || 0) === 0) {
      await queryInsert(
        `INSERT INTO inquiry_messages (inquiry_id, sender_type, sender_name, body, created_at)
         VALUES (?, 'admin', 'Kelin Support', ?, COALESCE(?, NOW()))`,
        [inquiry.id, inquiry.admin_reply, inquiry.replied_at]
      );
    }
  }
}

export async function GET(request, { params }) {
  try {
    await requireAdmin(request);
    const { id } = await params;
    const rows = await query('SELECT * FROM inquiries WHERE id = ? LIMIT 1', [id]);
    if (!rows.length) return jsonError('Inquiry not found', 404);

    await ensureConversationMessages(rows[0]);

    await query(
      `UPDATE inquiries
       SET status = CASE WHEN status = 'new' THEN 'read' ELSE status END,
           unread_for_admin = 0
       WHERE id = ?`,
      [id]
    );

    const messages = await query(
      `SELECT id, inquiry_id, sender_type, sender_name, body, created_at
       FROM inquiry_messages
       WHERE inquiry_id = ?
       ORDER BY created_at ASC, id ASC`,
      [id]
    );

    return jsonOk({
      ok: true,
      item: {
        ...rows[0],
        status: rows[0].status === 'new' ? 'read' : rows[0].status,
        unread_for_admin: 0,
      },
      messages,
    });
  } catch (error) {
    return jsonError(error, error.status || 500);
  }
}

export async function PATCH(request, { params }) {
  try {
    await requireAdmin(request);
    const { id } = await params;
    const body = await request.json();
    const status = (body.status || '').trim();

    if (!['new', 'read', 'replied', 'archived'].includes(status)) {
      return jsonError('Invalid status', 400);
    }

    const rows = await query('SELECT id FROM inquiries WHERE id = ? LIMIT 1', [id]);
    if (!rows.length) return jsonError('Inquiry not found', 404);

    await query('UPDATE inquiries SET status = ? WHERE id = ?', [status, id]);
    return jsonOk({ ok: true, id: Number(id), status });
  } catch (error) {
    return jsonError(error, error.status || 500);
  }
}
