import { SignJWT, jwtVerify } from 'jose';
import bcrypt from 'bcryptjs';
import { query } from './db';

const COOKIE_NAME = 'kelin_website_admin_session';
const TEN_YEARS_SECONDS = 60 * 60 * 24 * 365 * 10;

function getSecret() {
  const secret =
    process.env.KELIN_WEBSITE_JWT_SECRET ||
    process.env.ADMIN_JWT_SECRET ||
    process.env.SYNC_SECRET ||
    'kelin-website-admin-dev-secret';
  return new TextEncoder().encode(secret);
}

function getApiKey() {
  return (
    process.env.KELIN_WEBSITE_API_KEY ||
    process.env.SYNC_SECRET ||
    ''
  );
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
  return new SignJWT({
    sub: String(user.id),
    username: user.username,
    email: user.email || '',
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${TEN_YEARS_SECONDS}s`)
    .sign(getSecret());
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
  const apiKey = getApiKey();
  const headerKey =
    request.headers.get('x-kelin-website-key') ||
    request.headers.get('x-api-key') ||
    '';
  if (apiKey && headerKey && headerKey === apiKey) {
    return { id: 0, username: 'service', email: '', via: 'api-key' };
  }

  const auth = request.headers.get('authorization') || '';
  const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const cookieHeader = request.headers.get('cookie') || '';
  const cookieMatch = cookieHeader.match(
    new RegExp(`(?:^|;\\s*)${COOKIE_NAME}=([^;]+)`)
  );
  const token = bearer || (cookieMatch ? decodeURIComponent(cookieMatch[1]) : '');
  if (!token) return null;

  try {
    const { payload } = await jwtVerify(token, getSecret());
    return {
      id: Number(payload.sub),
      username: payload.username,
      email: payload.email,
      via: 'jwt',
    };
  } catch {
    return null;
  }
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
