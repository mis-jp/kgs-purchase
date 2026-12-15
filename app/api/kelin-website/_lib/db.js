import mysql from 'mysql2/promise';

/**
 * Dedicated pool for Kelin website inquiry CMS tables in db_purchase.
 * Does not touch purchase/inventory business tables.
 */
function createPool() {
  return mysql.createPool({
    host: process.env.MYSQL_HOST,
    port: parseInt(process.env.MYSQL_PORT || '3306', 10),
    user: process.env.MYSQL_USER,
    password: String(process.env.MYSQL_PASSWORD || '').replace(/^['"]|['"]$/g, ''),
    database: process.env.MYSQL_PURCHASE_DATABASE || 'db_purchase',
    waitForConnections: true,
    connectionLimit: 5,
    queueLimit: 0,
    connectTimeout: 30000,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000,
    timezone: '+08:00',
  });
}

const globalKey = '__kelinWebsitePurchasePool';

export function getPool() {
  if (!globalThis[globalKey]) globalThis[globalKey] = createPool();
  return globalThis[globalKey];
}

export async function query(sql, params = []) {
  const [rows] = await getPool().query(sql, params);
  return rows;
}

export async function queryInsert(sql, params = []) {
  const [result] = await getPool().query(sql, params);
  return {
    insertId: result.insertId,
    affectedRows: result.affectedRows,
    rows: result,
  };
}

export function isDbConnectionError(error) {
  const code = String(error?.code || '');
  const message = String(error?.message || '');
  return (
    code === 'ETIMEDOUT' ||
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND' ||
    code === 'EHOSTUNREACH' ||
    code === 'ECONNRESET' ||
    code === 'ER_ACCESS_DENIED_ERROR' ||
    /connect etimedout/i.test(message) ||
    /timeout/i.test(message)
  );
}
