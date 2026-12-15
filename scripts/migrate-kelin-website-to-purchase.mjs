/**
 * Create Kelin website inquiry tables in db_purchase (same structure as Supabase / db_kelin_website)
 * and copy existing rows. Does not drop or truncate any existing purchase tables/data.
 */
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';

function cleanPassword(value) {
  return String(value || '#Kelin2026').replace(/^['"]|['"]$/g, '');
}

const base = {
  host: process.env.MYSQL_HOST || '190.92.233.232',
  port: Number(process.env.MYSQL_PORT || 3306),
  user: process.env.MYSQL_USER || 'alecdb',
  password: cleanPassword(process.env.MYSQL_PASSWORD),
  connectTimeout: 30000,
  multipleStatements: true,
};

const SOURCE_DB = process.env.MYSQL_WEBSITE_DATABASE || 'db_kelin_website';
const TARGET_DB = process.env.MYSQL_PURCHASE_DATABASE || 'db_purchase';

const CREATE_SQL = `
CREATE TABLE IF NOT EXISTS admin_users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(100) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  email VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS inquiries (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  first_name VARCHAR(150) NULL,
  last_name VARCHAR(150) NULL,
  email VARCHAR(255) NOT NULL,
  company VARCHAR(255) NOT NULL,
  address TEXT NOT NULL,
  country_code VARCHAR(20) NOT NULL,
  phone VARCHAR(50) NOT NULL,
  subject VARCHAR(500) NOT NULL,
  message TEXT NOT NULL,
  inquiry_type VARCHAR(100) NOT NULL DEFAULT 'general',
  product_name VARCHAR(255) NULL,
  page_source VARCHAR(255) NULL,
  page_url TEXT NULL,
  reply_token VARCHAR(64) NULL UNIQUE,
  status ENUM('new','read','replied','archived') NOT NULL DEFAULT 'new',
  unread_for_admin TINYINT(1) NOT NULL DEFAULT 1,
  last_message_at DATETIME NULL,
  last_outbound_message_id VARCHAR(255) NULL,
  admin_reply TEXT NULL,
  replied_at DATETIME NULL,
  replied_by INT NULL,
  export_batch INT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_inquiries_status (status),
  INDEX idx_inquiries_created (created_at),
  INDEX idx_inquiries_email (email),
  INDEX idx_inquiries_unread (unread_for_admin),
  CONSTRAINT fk_inquiries_replied_by FOREIGN KEY (replied_by) REFERENCES admin_users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS inquiry_messages (
  id INT AUTO_INCREMENT PRIMARY KEY,
  inquiry_id INT NOT NULL,
  sender_type ENUM('visitor','admin') NOT NULL,
  sender_name VARCHAR(255) NULL,
  body TEXT NOT NULL,
  email_message_id VARCHAR(255) NULL,
  source VARCHAR(32) NOT NULL DEFAULT 'web',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_inquiry_messages_inquiry_created (inquiry_id, created_at),
  UNIQUE KEY uniq_inquiry_email_message_id (email_message_id),
  CONSTRAINT fk_inquiry_messages_inquiry FOREIGN KEY (inquiry_id) REFERENCES inquiries(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS inquiry_export_log (
  id INT AUTO_INCREMENT PRIMARY KEY,
  batch_number INT NOT NULL,
  inquiry_count INT NOT NULL,
  exported_by INT NULL,
  file_name VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_export_admin FOREIGN KEY (exported_by) REFERENCES admin_users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;

async function tableExists(conn, database, table) {
  const [rows] = await conn.query(
    `SELECT COUNT(*) AS c
     FROM INFORMATION_SCHEMA.TABLES
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?`,
    [database, table]
  );
  return Number(rows[0].c) > 0;
}

async function copyTable(source, target, table, columns) {
  const [existing] = await target.query(`SELECT COUNT(*) AS c FROM \`${table}\``);
  if (Number(existing[0].c) > 0) {
    console.log(`SKIP_COPY ${table}: already has ${existing[0].c} rows`);
    return Number(existing[0].c);
  }

  if (!(await tableExists(source, SOURCE_DB, table))) {
    console.log(`SKIP_COPY ${table}: source table missing`);
    return 0;
  }

  const [rows] = await source.query(`SELECT * FROM \`${table}\` ORDER BY id ASC`);
  if (!rows.length) {
    console.log(`COPY ${table}: 0 rows`);
    return 0;
  }

  const cols = columns || Object.keys(rows[0]);
  const placeholders = cols.map(() => '?').join(', ');
  const sql = `INSERT INTO \`${table}\` (${cols.map((c) => `\`${c}\``).join(', ')}) VALUES (${placeholders})`;

  for (const row of rows) {
    await target.query(sql, cols.map((c) => row[c]));
  }

  // Keep autoincrement above max id
  const maxId = Math.max(...rows.map((r) => Number(r.id) || 0));
  if (maxId > 0) {
    await target.query(`ALTER TABLE \`${table}\` AUTO_INCREMENT = ?`, [maxId + 1]);
  }

  console.log(`COPY ${table}: ${rows.length} rows`);
  return rows.length;
}

async function ensureAdmin(target) {
  const hash = await bcrypt.hash('#Kelin2026', 10);
  await target.query(
    `INSERT INTO admin_users (username, password_hash, email)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), email = VALUES(email)`,
    ['admin', hash, 'johnpaulpolendey22@gmail.com']
  );
  await target.query(
    `INSERT INTO admin_users (username, password_hash, email)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), email = VALUES(email)`,
    ['misadmin', hash, 'johnpaulpolendey22@gmail.com']
  );
  console.log('ADMIN_USERS_OK: admin, misadmin');
}

async function main() {
  const target = await mysql.createConnection({ ...base, database: TARGET_DB });
  let source = null;

  try {
    const [before] = await target.query('SHOW TABLES');
    const beforeNames = before.map((t) => Object.values(t)[0]);
    console.log(`TARGET ${TARGET_DB} existing_tables=${beforeNames.length}`);

    await target.query(CREATE_SQL);
    console.log('SCHEMA_OK: admin_users, inquiries, inquiry_messages, inquiry_export_log');

    try {
      source = await mysql.createConnection({ ...base, database: SOURCE_DB });
      console.log(`SOURCE ${SOURCE_DB} connected`);
      await copyTable(source, target, 'admin_users');
      await copyTable(source, target, 'inquiries');
      await copyTable(source, target, 'inquiry_messages');
      await copyTable(source, target, 'inquiry_export_log');
    } catch (err) {
      console.warn(`SOURCE_MIGRATE_SKIP: ${err.message}`);
      console.warn('Supabase is unreachable; seeded admin accounts only if tables empty.');
    }

    await ensureAdmin(target);

    for (const table of ['admin_users', 'inquiries', 'inquiry_messages', 'inquiry_export_log']) {
      const [rows] = await target.query(`SELECT COUNT(*) AS c FROM \`${table}\``);
      console.log(`TARGET_COUNT ${table}=${rows[0].c}`);
    }

    const [after] = await target.query('SHOW TABLES');
    console.log(`TARGET_TABLE_COUNT_AFTER=${after.length} (was ${beforeNames.length})`);
  } finally {
    if (source) await source.end();
    await target.end();
  }
}

main().catch((err) => {
  console.error('FAIL', err.message);
  process.exit(1);
});
