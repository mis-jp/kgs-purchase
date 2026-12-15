import { COOKIE_NAME, adminCookieOptions } from '../../_lib/auth';
import { jsonOk } from '../../_lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST() {
  const response = jsonOk({ ok: true });
  response.cookies.set(COOKIE_NAME, '', adminCookieOptions(0));
  return response;
}
