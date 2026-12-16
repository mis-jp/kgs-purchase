import { requireAdmin } from '../../_lib/auth';
import { query, queryInsert } from '../../_lib/db';
import { jsonOk, jsonError } from '../../_lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    await requireAdmin(request);
    const { searchParams } = new URL(request.url);
    const lookbackDays = Math.max(1, Number(searchParams.get('lookbackDays') || 30));
    const emails = await query(
      `SELECT DISTINCT LOWER(email) AS email
       FROM inquiries
       WHERE email IS NOT NULL AND email <> ''
         AND COALESCE(last_message_at, created_at) >= (NOW() - INTERVAL ? DAY)`,
      [lookbackDays]
    );
    return jsonOk({
      ok: true,
      emails: emails.map((row) => String(row.email || '').toLowerCase()).filter(Boolean),
    });
  } catch (error) {
    return jsonError(error, error.status || 500);
  }
}

export async function POST(request) {
  try {
    await requireAdmin(request);
    const body = await request.json();
    const emailMessageId = String(body.emailMessageId || '').trim().toLowerCase();
    if (!emailMessageId) return jsonError('emailMessageId is required', 400);

    const existing = await query(
      'SELECT id FROM inquiry_messages WHERE email_message_id = ? LIMIT 1',
      [emailMessageId]
    );
    if (existing.length) return jsonOk({ ok: true, imported: false, reason: 'duplicate' });

    let inquiry = null;
    if (body.inquiryId) {
      const rows = await query('SELECT * FROM inquiries WHERE id = ? LIMIT 1', [body.inquiryId]);
      inquiry = rows[0] || null;
    }
    if (!inquiry && body.lastOutboundMessageId) {
      const rows = await query(
        'SELECT * FROM inquiries WHERE last_outbound_message_id = ? LIMIT 1',
        [String(body.lastOutboundMessageId).replace(/^<|>$/g, '').toLowerCase()]
      );
      inquiry = rows[0] || null;
    }
    if (!inquiry && body.referenceMessageId) {
      const byMsg = await query(
        'SELECT inquiry_id FROM inquiry_messages WHERE email_message_id = ? LIMIT 1',
        [String(body.referenceMessageId).replace(/^<|>$/g, '').toLowerCase()]
      );
      if (byMsg.length) {
        const rows = await query('SELECT * FROM inquiries WHERE id = ? LIMIT 1', [byMsg[0].inquiry_id]);
        inquiry = rows[0] || null;
      }
    }
    if (!inquiry && body.fromEmail) {
      const rows = await query(
        `SELECT * FROM inquiries
         WHERE LOWER(email) = ?
         ORDER BY COALESCE(last_message_at, created_at) DESC
         LIMIT 12`,
        [String(body.fromEmail).toLowerCase()]
      );
      inquiry = rows[0] || null;
    }
    if (!inquiry) return jsonOk({ ok: true, imported: false, reason: 'no-match' });

    const createdAt = body.createdAt ? new Date(body.createdAt) : new Date();
    await queryInsert(
      `INSERT INTO inquiry_messages
        (inquiry_id, sender_type, sender_name, body, email_message_id, source, created_at)
       VALUES (?, 'visitor', ?, ?, ?, 'email', ?)`,
      [
        inquiry.id,
        inquiry.name || body.fromEmail || 'Visitor',
        String(body.message || '').trim(),
        emailMessageId,
        createdAt,
      ]
    );
    await query(
      `UPDATE inquiries
       SET unread_for_admin = 1,
           last_message_at = GREATEST(COALESCE(last_message_at, '1970-01-01'), ?)
       WHERE id = ?`,
      [createdAt, inquiry.id]
    );

    return jsonOk({ ok: true, imported: true, inquiryId: inquiry.id });
  } catch (error) {
    return jsonError(error, error.status || 500);
  }
}
