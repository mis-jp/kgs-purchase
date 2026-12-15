import crypto from 'crypto';
import { requireAdmin } from '../../../_lib/auth';
import { query, queryInsert } from '../../../_lib/db';
import { jsonOk, jsonError } from '../../../_lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request, { params }) {
  try {
    const admin = await requireAdmin(request);
    const { id } = await params;
    const body = await request.json();
    const reply = (body.reply || '').trim();

    if (!reply) return jsonError('Reply message is required', 400);

    const rows = await query('SELECT * FROM inquiries WHERE id = ? LIMIT 1', [id]);
    if (!rows.length) return jsonError('Inquiry not found', 404);

    const inquiry = rows[0];
    let replyToken = inquiry.reply_token;
    if (!replyToken) {
      replyToken = crypto.randomBytes(24).toString('hex');
      await query('UPDATE inquiries SET reply_token = ? WHERE id = ?', [replyToken, id]);
    }

    await queryInsert(
      `INSERT INTO inquiry_messages (inquiry_id, sender_type, sender_name, body, source)
       VALUES (?, 'admin', ?, ?, 'cms')`,
      [id, admin.username || 'Kelin Support', reply]
    );

    await query(
      `UPDATE inquiries
       SET admin_reply = ?, replied_at = NOW(), replied_by = ?, status = 'replied',
           unread_for_admin = 0, last_message_at = NOW()
       WHERE id = ?`,
      [reply, admin.id || null, id]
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
      replyToken,
      emailSent: false,
      note: 'Reply saved in db_purchase. Email sending remains on the public website app.',
      messages,
    });
  } catch (error) {
    return jsonError(error, error.status || 500);
  }
}
