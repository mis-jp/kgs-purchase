import crypto from 'crypto';
import { requireAdmin } from '../_lib/auth';
import { query, queryInsert, isDbConnectionError } from '../_lib/db';
import { jsonOk, jsonError } from '../_lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function required(value, label) {
  if (value === undefined || value === null || String(value).trim() === '') {
    return `${label} is required`;
  }
  return null;
}

export async function POST(request) {
  try {
    const contentType = request.headers.get('content-type') || '';
    let body = {};
    if (contentType.includes('application/json')) {
      body = await request.json();
    } else {
      const formData = await request.formData();
      body = Object.fromEntries(formData.entries());
    }

    const firstName = (body.firstName || body.first_name || '').trim();
    const lastName = (body.lastName || body.last_name || '').trim();
    const name = (body.name || `${firstName} ${lastName}`.trim()).trim();
    const email = (body.email || '').trim();
    const company = (body.company || '').trim();
    const address = (body.address || '').trim();
    const countryCode = (body.countryCode || body.country_code || '+63').trim();
    const phone = (body.phone || '').trim();
    const subject = (body.subject || body._subject || 'Website Inquiry').trim();
    const message = (body.message || '').trim();
    const inquiryType = (body.inquiryType || body.inquiry_type || 'general').trim();
    const productName =
      (body.productName || body.product_name || body['Machine Model'] || body.machine || '').trim() ||
      null;
    const pageSource =
      (body.pageSource || body['Page Source'] || body.page_source || '').trim() || null;
    const pageUrl = (body.pageUrl || body['Page URL'] || body.page_url || '').trim() || null;
    const replyToken = crypto.randomBytes(24).toString('hex');

    const errors = [
      required(name, 'Name'),
      required(email, 'Email'),
      required(company, 'Company'),
      required(address, 'Address'),
      required(countryCode, 'Country code'),
      required(phone, 'Phone'),
      required(subject, 'Subject'),
      required(message, 'Message'),
      required(inquiryType, 'Inquiry type'),
    ].filter(Boolean);

    if (errors.length) {
      return jsonError(errors[0], 400);
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return jsonError('Invalid email address', 400);
    }

    const result = await queryInsert(
      `INSERT INTO inquiries
        (name, first_name, last_name, email, company, address, country_code, phone, subject, message,
         inquiry_type, product_name, page_source, page_url, reply_token, unread_for_admin, last_message_at, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NOW(), 'new')`,
      [
        name,
        firstName || null,
        lastName || null,
        email,
        company,
        address,
        countryCode,
        phone,
        subject,
        message,
        inquiryType,
        productName,
        pageSource,
        pageUrl,
        replyToken,
      ]
    );

    await queryInsert(
      `INSERT INTO inquiry_messages (inquiry_id, sender_type, sender_name, body)
       VALUES (?, 'visitor', ?, ?)`,
      [result.insertId, name, message]
    );

    const countRows = await query(
      'SELECT COUNT(*) AS total FROM inquiries WHERE export_batch IS NULL'
    );
    const pendingCount = Number(countRows[0]?.total || 0);

    return jsonOk({
      ok: true,
      id: result.insertId,
      pendingCount,
      exportThresholdReached: pendingCount >= 100 && pendingCount % 100 === 0,
      inquiry: {
        id: result.insertId,
        name,
        email,
        company,
        address,
        country_code: countryCode,
        phone,
        subject,
        message,
        inquiry_type: inquiryType,
        product_name: productName,
        page_source: pageSource,
        page_url: pageUrl,
        reply_token: replyToken,
      },
    });
  } catch (error) {
    console.error('[kelin-website] create inquiry failed:', error);
    if (isDbConnectionError(error)) {
      return jsonError('Cannot reach inquiry database', 503);
    }
    return jsonError('Failed to submit inquiry', 500);
  }
}

export async function GET(request) {
  try {
    await requireAdmin(request);
    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');
    const unread = searchParams.get('unread');
    const q = (searchParams.get('q') || '').trim();
    const page = Math.max(1, Number(searchParams.get('page') || 1));
    const limit = Math.min(100, Math.max(1, Number(searchParams.get('limit') || 20)));
    const offset = (page - 1) * limit;

    const where = [];
    const params = [];

    if (status && status !== 'all') {
      where.push('status = ?');
      params.push(status);
    }
    if (unread === '1') {
      where.push('unread_for_admin = 1');
    }
    if (q) {
      where.push(
        '(name LIKE ? OR email LIKE ? OR company LIKE ? OR subject LIKE ? OR message LIKE ?)'
      );
      const like = `%${q}%`;
      params.push(like, like, like, like, like);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const countRows = await query(`SELECT COUNT(*) AS total FROM inquiries ${whereSql}`, params);
    const rows = await query(
      `SELECT * FROM inquiries ${whereSql}
       ORDER BY unread_for_admin DESC, COALESCE(last_message_at, created_at) DESC
       LIMIT ${limit} OFFSET ${offset}`,
      params
    );

    const pendingRows = await query(
      'SELECT COUNT(*) AS total FROM inquiries WHERE export_batch IS NULL'
    );
    const unreadRows = await query(
      'SELECT COUNT(*) AS total FROM inquiries WHERE unread_for_admin = 1'
    );
    const pendingCount = Number(pendingRows[0]?.total || 0);

    return jsonOk({
      ok: true,
      items: rows,
      total: Number(countRows[0]?.total || 0),
      page,
      limit,
      pendingCount,
      unreadCount: Number(unreadRows[0]?.total || 0),
      exportPrompt: pendingCount >= 100,
    });
  } catch (error) {
    return jsonError(error, error.status || 500);
  }
}
