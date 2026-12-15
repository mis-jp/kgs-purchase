import { query, isDbConnectionError } from '../_lib/db';
import { jsonOk, jsonError } from '../_lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const rows = await query('SELECT 1 AS ok');
    return jsonOk({
      ok: true,
      service: 'kelin-website',
      database: 'db_purchase',
      ping: rows[0]?.ok === 1,
    });
  } catch (error) {
    if (isDbConnectionError(error)) {
      return jsonError('Cannot reach db_purchase', 503);
    }
    return jsonError(error);
  }
}
