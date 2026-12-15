import { query, queryInsert } from '../../_lib/db';
import { jsonOk, jsonError } from '../../_lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request, { params }) {
  try {
    const { token } = await params;
    const rows = await query(
      `SELECT id, name, email, subject, company, status, created_at
       FROM inquiries WHERE reply_token = ? LIMIT 1`,
      [token]
    );
    if (!rows.length) return jsonError('Conversation not found', 404);

    const messages = await query(
      `SELECT id, sender_type, sender_name, body, created_at
       FROM inquiry_messages
       WHERE inquiry_id = ?
       ORDER BY created_at ASC, id ASC`,
      [rows[0].id]
    );

    return jsonOk({ ok: true, inquiry: rows[0], messages });
  } catch {
    return jsonError('Failed to load conversation', 500);
  }
}

export async function POST(request, { params }) {
  try {
    const { token } = await params;
    const body = await request.json();
    const message = (body.message || '').trim();
    if (!message) return jsonError('Message is required', 400);

    const rows = await query('SELECT * FROM inquiries WHERE reply_token = ? LIMIT 1', [token]);
    if (!rows.length) return jsonError('Conversation not found', 404);

    const inquiry = rows[0];
    await queryInsert(
      `INSERT INTO inquiry_messages (inquiry_id, sender_type, sender_name, body)
       VALUES (?, 'visitor', ?, ?)`,
      [inquiry.id, inquiry.name, message]
    );

    await query(
      `UPDATE inquiries
       SET unread_for_admin = 1,
           last_message_at = NOW(),
           status = CASE WHEN status = 'replied' THEN 'read' ELSE status END,
           message = ?
       WHERE id = ?`,
      [message, inquiry.id]
    );

    const messages = await query(
      `SELECT id, sender_type, sender_name, body, created_at
       FROM inquiry_messages
       WHERE inquiry_id = ?
       ORDER BY created_at ASC, id ASC`,
      [inquiry.id]
    );

    return jsonOk({ ok: true, messages });
  } catch (error) {
    console.error('[kelin-website] visitor reply failed:', error);
    return jsonError('Failed to send reply', 500);
  }
}
