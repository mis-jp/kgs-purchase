import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { query } from './db';

const COOKIE_NAME = 'kelin_website_admin_session';
const TEN_YEARS_SECONDS = 60 * 60 * 24 * 365 * 10;

function getSecret() {
  return (
    process.env.KELIN_WEBSITE_JWT_SECRET ||
    process.env.ADMIN_JWT_SECRET ||
    process.env.SYNC_SECRET ||
    'kelin-website-admin-dev-secret'
  );
}

function getApiKey() {
  return process.env.KELIN_WEBSITE_API_KEY || process.env.SYNC_SECRET || '';
}

function b64url(input) {
  return Buffer.from(input).toString('base64url');
}

function signJwt(payload) {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', getSecret()).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

function verifyJwt(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = crypto.createHmac('sha256', getSecret()).update(`${header}.${body}`).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (payload.exp && Number(payload.exp) * 1000 < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

export async function verifyAdminCredentials(username, password) {
  const rows = await query(
    'SELECT id, username, password_hash, email FROM admin_users WHERE username = ? LIMIT 1',
    [username]
  );
  if (!rows.length) return null;
  const user = rows[0];
  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) return null;
  return { id: user.id, username: user.username, email: user.email };
}

export async function createAdminToken(user) {
  const now = Math.floor(Date.now() / 1000);
  return signJwt({
    sub: String(user.id),
    username: user.username,
    email: user.email || '',
    iat: now,
    exp: now + TEN_YEARS_SECONDS,
  });
}

export function adminCookieOptions(maxAge = TEN_YEARS_SECONDS) {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge,
  };
}

export { COOKIE_NAME };

export async function getAdminFromRequest(request) {
  const auth = request.headers.get('authorization') || '';
  const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const cookieHeader = request.headers.get('cookie') || '';
  const cookieMatch = cookieHeader.match(new RegExp(`(?:^|;\\s*)${COOKIE_NAME}=([^;]+)`));
  const token = bearer || (cookieMatch ? decodeURIComponent(cookieMatch[1]) : '');
  if (token) {
    const payload = verifyJwt(token);
    if (payload) {
      return {
        id: Number(payload.sub),
        username: payload.username,
        email: payload.email,
        via: 'jwt',
      };
    }
  }

  const apiKey = getApiKey();
  const headerKey =
    request.headers.get('x-kelin-website-key') ||
    request.headers.get('x-api-key') ||
    '';
  if (apiKey && headerKey && headerKey === apiKey) {
    return { id: 0, username: 'service', email: '', via: 'api-key' };
  }

  return null;
}

export async function requireAdmin(request) {
  const session = await getAdminFromRequest(request);
  if (!session) {
    const error = new Error('Unauthorized');
    error.status = 401;
    throw error;
  }
  return session;
}
