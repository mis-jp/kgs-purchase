import { requireAdmin } from '../../_lib/auth';
import { jsonOk, jsonError } from '../../_lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    const user = await requireAdmin(request);
    return jsonOk({
      ok: true,
      user: { id: user.id, username: user.username, email: user.email },
    });
  } catch (error) {
    return jsonError(error, error.status || 401);
  }
}
