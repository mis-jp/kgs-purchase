import bcrypt from "bcryptjs";
import { createHash, randomBytes, randomUUID } from "crypto";
import type { NextRequest } from "next/server";
import { getPool, type RowDataPacket } from "./db";
import { getSessionToken } from "./http";
import { ensureRdReady } from "./schema";
import type { RdRole, RdSessionUser, RdUser } from "./types";

const SESSION_DAYS = 14;

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function mapUser(row: RowDataPacket): RdUser {
  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email),
    role: row.role === "ADMIN" ? "ADMIN" : "EMPLOYEE",
    isActive: row.is_active === 1 || row.is_active === true,
    jobTitle: row.job_title ?? null,
    department: row.department ?? null,
    phone: row.phone ?? null,
    bio: row.bio ?? null,
    avatarColor: row.avatar_color ?? null,
    lastLoginAt: row.last_login_at
      ? new Date(row.last_login_at).toISOString()
      : null,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export function hashPassword(plain: string): string {
  return bcrypt.hashSync(String(plain), 10);
}

export function verifyPassword(plain: string, hash: string): boolean {
  if (!plain || !hash) return false;
  try {
    return bcrypt.compareSync(String(plain), String(hash));
  } catch {
    return false;
  }
}

async function issueSession(
  row: RowDataPacket,
): Promise<{ token: string; user: RdUser; expiresAt: string }> {
  const token = randomBytes(32).toString("base64url");
  const tokenHash = hashToken(token);
  const id = randomUUID();
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  const pool = getPool();

  await pool.execute(
    `INSERT INTO rd_sessions (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)`,
    [id, row.id, tokenHash, expires],
  );
  await pool.execute(
    `UPDATE rd_users SET last_login_at = CURRENT_TIMESTAMP(3) WHERE id = ?`,
    [row.id],
  );

  const user = mapUser({ ...row, last_login_at: new Date() });
  return { token, user, expiresAt: expires.toISOString() };
}

export async function login(
  emailRaw: string,
  password: string,
): Promise<{ token: string; user: RdUser; expiresAt: string }> {
  await ensureRdReady();
  const email = String(emailRaw || "").trim().toLowerCase();
  if (!email || !password) {
    throw Object.assign(new Error("Email and password are required."), {
      status: 400,
    });
  }

  const pool = getPool();
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT * FROM rd_users WHERE email = ? LIMIT 1",
    [email],
  );
  const row = rows[0];
  if (!row || !verifyPassword(password, String(row.password_hash))) {
    throw Object.assign(new Error("Invalid email or password."), {
      status: 401,
    });
  }
  if (!(row.is_active === 1 || row.is_active === true)) {
    throw Object.assign(new Error("This account is deactivated."), {
      status: 401,
    });
  }

  return issueSession(row);
}

/**
 * KelinConnect mobile bridge: match an already-signed-in KC email to an
 * active rd_users row and issue an RD session (no second password).
 * Does not create users — R&D Admin grants access on the web app.
 */
export async function loginFromKelinEmail(
  emailRaw: string,
): Promise<{ token: string; user: RdUser; expiresAt: string }> {
  await ensureRdReady();
  const email = String(emailRaw || "").trim().toLowerCase();
  if (!email || !email.includes("@")) {
    throw Object.assign(new Error("A valid email is required."), {
      status: 400,
    });
  }

  const pool = getPool();
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT * FROM rd_users WHERE LOWER(TRIM(email)) = ? LIMIT 1",
    [email],
  );
  const row = rows[0];
  if (!row) {
    throw Object.assign(
      new Error("R&D access required. Ask your R&D Admin to add you."),
      { status: 403 },
    );
  }
  if (!(row.is_active === 1 || row.is_active === true)) {
    throw Object.assign(new Error("This R&D account is deactivated."), {
      status: 403,
    });
  }

  return issueSession(row);
}

/**
 * Try several KelinConnect emails; prefer an active ADMIN match.
 * Additive helper for mobile accounts that expose more than one email field.
 */
export async function loginFromKelinEmployeeId(
  employeeIdRaw: string,
): Promise<{ token: string; user: RdUser; expiresAt: string }> {
  await ensureRdReady();
  const employeeId = String(employeeIdRaw || "").trim().toUpperCase();
  if (!employeeId) {
    throw Object.assign(new Error("A valid employee ID is required."), {
      status: 400,
    });
  }
  const pool = getPool();
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT * FROM rd_users WHERE UPPER(TRIM(employee_id)) = ? LIMIT 1",
    [employeeId],
  );
  const row = rows[0];
  if (!row) {
    throw Object.assign(
      new Error("R&D access required. Ask your R&D Admin to add you."),
      { status: 403 },
    );
  }
  if (!(row.is_active === 1 || row.is_active === true)) {
    throw Object.assign(new Error("This R&D account is deactivated."), {
      status: 403,
    });
  }
  return issueSession(row);
}

export async function loginFromKelinEmails(
  emailsRaw: unknown,
  employeeIdsRaw?: unknown,
): Promise<{ token: string; user: RdUser; expiresAt: string }> {
  const list: string[] = [];
  const seen = new Set<string>();
  const push = (value: unknown) => {
    const email = String(value || "")
      .trim()
      .toLowerCase();
    if (!email || !email.includes("@") || seen.has(email)) return;
    seen.add(email);
    list.push(email);
  };

  if (Array.isArray(emailsRaw)) {
    for (const item of emailsRaw) push(item);
  } else {
    push(emailsRaw);
  }

  const employeeIds: string[] = [];
  const seenIds = new Set<string>();
  const pushId = (value: unknown) => {
    const id = String(value || "").trim().toUpperCase();
    if (!id || seenIds.has(id)) return;
    seenIds.add(id);
    employeeIds.push(id);
  };
  if (Array.isArray(employeeIdsRaw)) {
    for (const item of employeeIdsRaw) pushId(item);
  } else if (employeeIdsRaw != null) {
    pushId(employeeIdsRaw);
  }

  if (!list.length && !employeeIds.length) {
    throw Object.assign(new Error("A valid email or employee ID is required."), {
      status: 400,
    });
  }

  let lastDenied: Error | null = null;
  let bestEmployee: {
    token: string;
    user: RdUser;
    expiresAt: string;
  } | null = null;

  for (const email of list) {
    try {
      const session = await loginFromKelinEmail(email);
      if (session.user.role === "ADMIN") return session;
      bestEmployee ??= session;
    } catch (err) {
      lastDenied = err instanceof Error ? err : new Error(String(err));
      const status = (err as { status?: number })?.status;
      if (status !== 403 && status !== 404) throw err;
    }
  }

  for (const employeeId of employeeIds) {
    try {
      const session = await loginFromKelinEmployeeId(employeeId);
      if (session.user.role === "ADMIN") return session;
      bestEmployee ??= session;
    } catch (err) {
      lastDenied = err instanceof Error ? err : new Error(String(err));
      const status = (err as { status?: number })?.status;
      if (status !== 403 && status !== 404) throw err;
    }
  }

  if (bestEmployee) return bestEmployee;
  throw (
    lastDenied ??
    Object.assign(
      new Error("R&D access required. Ask your R&D Admin to add you."),
      { status: 403 },
    )
  );
}

export async function logout(token: string | null): Promise<void> {
  await ensureRdReady();
  if (!token) return;
  const pool = getPool();
  await pool.execute(`DELETE FROM rd_sessions WHERE token_hash = ?`, [
    hashToken(token),
  ]);
}

export async function resolveSession(
  token: string | null,
): Promise<RdSessionUser | null> {
  await ensureRdReady();
  if (!token) return null;
  const pool = getPool();
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT u.id, u.name, u.email, u.role, u.is_active
     FROM rd_sessions s
     INNER JOIN rd_users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > NOW()
     LIMIT 1`,
    [hashToken(token)],
  );
  const row = rows[0];
  if (!row) return null;
  if (!(row.is_active === 1 || row.is_active === true)) return null;
  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email),
    role: (row.role === "ADMIN" ? "ADMIN" : "EMPLOYEE") as RdRole,
    isActive: true,
  };
}

export async function requireAuth(req: NextRequest): Promise<RdSessionUser> {
  const user = await resolveSession(getSessionToken(req));
  if (!user) {
    throw Object.assign(new Error("Unauthorized."), { status: 401 });
  }
  return user;
}

export async function requireAdmin(req: NextRequest): Promise<RdSessionUser> {
  const user = await requireAuth(req);
  if (user.role !== "ADMIN") {
    throw Object.assign(new Error("Admin access required."), { status: 403 });
  }
  return user;
}

export { mapUser };
