import { requireAdmin } from '../../_lib/auth';
import { query, queryInsert } from '../../_lib/db';
import { jsonOk, jsonError } from '../../_lib/http';
import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function toCsv(rows) {
  const headers = [
    'id',
    'name',
    'email',
    'company',
    'address',
    'country_code',
    'phone',
    'subject',
    'message',
    'inquiry_type',
    'product_name',
    'page_source',
    'page_url',
    'status',
    'admin_reply',
    'created_at',
    'replied_at',
  ];

  const escape = (value) => {
    const str = value === null || value === undefined ? '' : String(value);
    if (/[",\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
    return str;
  };

  const lines = [headers.join(',')];
  for (const row of rows) {
    lines.push(headers.map((key) => escape(row[key])).join(','));
  }
  return lines.join('\n');
}

export async function GET(request) {
  try {
    const admin = await requireAdmin(request);
    const rows = await query(
      `SELECT * FROM inquiries
       WHERE export_batch IS NULL
       ORDER BY created_at ASC`
    );

    if (!rows.length) return jsonError('No inquiries to export', 400);

    const batchRows = await query(
      'SELECT COALESCE(MAX(batch_number), 0) + 1 AS next_batch FROM inquiry_export_log'
    );
    const batchNumber = Number(batchRows[0]?.next_batch || 1);
    const fileName = `inquiries-export-batch-${batchNumber}-${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;

    await query('UPDATE inquiries SET export_batch = ? WHERE export_batch IS NULL', [
      batchNumber,
    ]);

    await queryInsert(
      `INSERT INTO inquiry_export_log (batch_number, inquiry_count, exported_by, file_name)
       VALUES (?, ?, ?, ?)`,
      [batchNumber, rows.length, admin.id || null, fileName]
    );

    const csv = toCsv(rows);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    return jsonError(error, error.status || 500);
  }
}
