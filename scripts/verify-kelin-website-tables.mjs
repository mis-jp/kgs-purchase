import mysql from 'mysql2/promise';

const password = String(process.env.MYSQL_PASSWORD || '').replace(/^['"]|['"]$/g, '');
const conn = await mysql.createConnection({
  host: process.env.MYSQL_HOST,
  port: Number(process.env.MYSQL_PORT || 3306),
  user: process.env.MYSQL_USER,
  password,
  database: process.env.MYSQL_PURCHASE_DATABASE || 'db_purchase',
  connectTimeout: 20000,
});

for (const table of ['admin_users', 'inquiries', 'inquiry_messages', 'inquiry_export_log', 'vendors']) {
  const [rows] = await conn.query(`SELECT COUNT(*) AS n FROM \`${table}\``);
  console.log(`${table}=${rows[0].n}`);
}
await conn.end();
