import mysql from "mysql2/promise";
import { customerMonitoringCacheHash } from "../lib/customer-monitoring-cache.js";
import {
    CLASS_ROLLUP_INSERT,
    CUSTOMER_ROLLUP_INSERT,
    ROLLUP_CREATE,
    personRollupInsert,
} from "../lib/customer-product-rollup.js";

const pool = mysql.createPool({
    host: process.env.MYSQL_HOST,
    port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER,
    password: process.env.MYSQL_PASSWORD,
    database: process.env.MYSQL_PURCHASE_DATABASE || "db_purchase",
    timezone: "+08:00",
    connectionLimit: 2,
});

for (const sql of ROLLUP_CREATE) await pool.query(sql);

async function fingerprint(year) {
    const [[product]] = await pool.query(
        `SELECT COUNT(*) AS months,
                COALESCE(SUM(line_count), 0) AS \`lines\`,
                COALESCE(SUM(invoice_count), 0) AS invoices,
                COALESCE(DATE_FORMAT(MAX(checked_at), '%Y-%m-%dT%H:%i:%s'), '') AS checked
         FROM cm_product_months WHERE sync_year = ?`,
        [year]
    );
    const [[sync]] = await pool.query(
        `SELECT COUNT(*) AS months,
                COALESCE(SUM(order_count), 0) AS orders,
                COALESCE(SUM(line_count), 0) AS \`lines\`,
                COALESCE(DATE_FORMAT(MAX(synced_at), '%Y-%m-%dT%H:%i:%s'), '') AS synced
         FROM cm_sync_months WHERE sync_year = ? AND error_message IS NULL`,
        [year]
    );
    const raw = `p:${product?.months}:${product?.lines}:${product?.invoices}:${product?.checked}|s:${sync?.months}:${sync?.orders}:${sync?.lines}:${sync?.synced}`;
    return customerMonitoringCacheHash("fingerprint", year, raw);
}

const years = process.argv.slice(2).map(Number).filter(Boolean);
const list = years.length ? years : [2021, 2022, 2023, 2024, 2025, 2026];

for (const year of list) {
    const start = `${year}-01-01`;
    const end = `${year}-12-31`;
    const started = Date.now();
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();
        for (const table of ["cm_customer_month", "cm_person_month", "cm_class_month"]) {
            await connection.query(
                `DELETE FROM ${table} WHERE (sync_year * 100 + sync_month) BETWEEN ? AND ?`,
                [year * 100 + 1, year * 100 + 12]
            );
        }
        await connection.query(CUSTOMER_ROLLUP_INSERT, [start, end]);
        await connection.query(personRollupInsert("salesperson"), ["S", start, end]);
        await connection.query(personRollupInsert("created_by"), ["C", start, end]);
        await connection.query(CLASS_ROLLUP_INSERT, [start, end]);
        await connection.commit();
    } catch (err) {
        await connection.rollback();
        throw err;
    } finally {
        connection.release();
    }
    const hash = await fingerprint(year);
    await pool.query(
        `INSERT INTO cm_roll_years (sync_year, fingerprint, built_at) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE fingerprint = VALUES(fingerprint), built_at = VALUES(built_at)`,
        [year, hash, new Date()]
    );
    console.log(`built ${year} in ${Date.now() - started} ms`);
}

const [compare] = await pool.query(`
    SELECT y.sync_year AS year,
           ROUND(y.total, 2) AS savedTotal,
           ROUND(r.total, 2) AS rollTotal,
           y.invoices AS savedInvoices,
           r.invoices AS rollInvoices
    FROM (
        SELECT sync_year, SUM(line_total) AS total, SUM(invoice_count) AS invoices
        FROM cm_product_months
        GROUP BY sync_year
    ) y
    JOIN (
        SELECT sync_year, SUM(line_total) AS total, SUM(invoices) AS invoices
        FROM cm_customer_month
        GROUP BY sync_year
    ) r ON r.sync_year = y.sync_year
    ORDER BY year
`);
console.table(compare);

const readStarted = Date.now();
const [top] = await pool.query(`
    SELECT MAX(customer_name) AS name, ROUND(SUM(line_total), 2) AS total, SUM(invoices) AS invoices
    FROM cm_customer_month
    WHERE sync_year = 2026
    GROUP BY customer_key
    ORDER BY total DESC
    LIMIT 8
`);
console.log(`top read ${Date.now() - readStarted} ms`);
for (const row of top) console.log(`${row.total}\t${row.invoices}\t${row.name}`);

await pool.end();
