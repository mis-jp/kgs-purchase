import {
  COOKIE_NAME,
  adminCookieOptions,
  createAdminToken,
  verifyAdminCredentials,
} from '../../_lib/auth';
import { isDbConnectionError } from '../../_lib/db';
import { jsonOk, jsonError } from '../../_lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const body = await request.json();
    const username = (body.username || '').trim();
    const password = body.password || '';

    if (!username || !password) {
      return jsonError('Username and password are required', 400);
    }

    const user = await verifyAdminCredentials(username, password);
    if (!user) {
      return jsonError('Invalid credentials', 401);
    }

    const token = await createAdminToken(user);
    const response = jsonOk({
      ok: true,
      token,
      user: { id: user.id, username: user.username, email: user.email },
    });
    response.cookies.set(COOKIE_NAME, token, adminCookieOptions());
    return response;
  } catch (error) {
    if (isDbConnectionError(error)) {
      return jsonError('Cannot reach inquiry database (db_purchase)', 503);
    }
    return jsonError('Login failed', 500);
  }
}
