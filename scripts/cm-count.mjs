import fs from "fs";
import path from "path";
import mysql from "mysql2/promise";

function loadEnv(file) {
    const env = {};
    for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
        const t = line.trim();
        if (!t || t.startsWith("#")) continue;
        const i = t.indexOf("=");
        if (i < 0) continue;
        let v = t.slice(i + 1).trim();
        if ((v.startsWith("'") && v.endsWith("'")) || (v.startsWith('"') && v.endsWith('"'))) v = v.slice(1, -1);
        env[t.slice(0, i).trim()] = v;
    }
    return env;
}

const env = loadEnv(path.join(process.cwd(), ".env"));
const pool = mysql.createPool({
    host: env.MYSQL_HOST,
    port: parseInt(env.MYSQL_PORT || "3306", 10),
    user: env.MYSQL_USER,
    password: env.MYSQL_PASSWORD,
    database: env.MYSQL_PURCHASE_DATABASE || "db_purchase",
    timezone: "+08:00",
});
const [rows] = await pool.query(
    `SELECT DATE_FORMAT(MIN(order_date), '%Y-%m-%d') AS minDate,
            DATE_FORMAT(MAX(order_date), '%Y-%m-%d') AS maxDate,
            COUNT(*) AS orders,
            COUNT(DISTINCT customer_id) AS customers,
            COUNT(DISTINCT branch_id) AS branches
     FROM cm_orders`
);
const [months] = await pool.query(
    `SELECT sync_year AS year, sync_month AS month, order_count AS orders
     FROM cm_sync_months ORDER BY sync_year, sync_month`
);
const [[names]] = await pool.query(
    `SELECT COUNT(*) AS named,
            SUM(TRIM(COALESCE(email, '')) <> '') AS withEmail,
            SUM(TRIM(COALESCE(phone, '')) <> '') AS withPhone
     FROM cm_customers`
);
const [[match]] = await pool.query(
    `SELECT COUNT(DISTINCT o.customer_id) AS orderCustomers,
            COUNT(DISTINCT CASE WHEN TRIM(COALESCE(c.customer_name, '')) <> '' THEN o.customer_id END) AS namedCustomers
     FROM cm_orders o
     LEFT JOIN cm_customers c ON c.customer_id = o.customer_id
     WHERE o.order_date BETWEEN '2026-01-01' AND '2026-12-31'`
);
const [sampleOrders] = await pool.query(
    `SELECT customer_id AS customerId, CHAR_LENGTH(customer_id) AS len
     FROM cm_orders WHERE customer_id LIKE 'MAIN%' ORDER BY order_date DESC LIMIT 5`
);
const [sampleCustomers] = await pool.query(
    `SELECT customer_id AS customerId, CHAR_LENGTH(customer_name) AS nameLen, CHAR_LENGTH(COALESCE(email,'')) AS emailLen
     FROM cm_customers WHERE customer_id IN (${sampleOrders.map(() => "?").join(",")})`,
    sampleOrders.map((row) => row.customerId)
);
const [prefixes] = await pool.query(
    `SELECT LEFT(customer_id, 4) AS prefix, COUNT(*) AS n
     FROM cm_customers GROUP BY LEFT(customer_id, 4) ORDER BY n DESC LIMIT 8`
);
const [top] = await pool.query(
    `SELECT o.customer_id AS customerId,
            CHAR_LENGTH(COALESCE(c.customer_name, '')) AS nameLen,
            COUNT(*) AS orders,
            ROUND(SUM(o.order_total), 2) AS amount
     FROM cm_orders o
     LEFT JOIN cm_customers c ON c.customer_id = o.customer_id
     WHERE o.order_date BETWEEN '2026-01-01' AND '2026-12-31'
     GROUP BY o.customer_id, c.customer_name
     ORDER BY amount DESC
     LIMIT 12`
);
const [missing] = await pool.query(
    `SELECT LEFT(o.customer_id, 4) AS prefix, COUNT(DISTINCT o.customer_id) AS n
     FROM cm_orders o
     LEFT JOIN cm_customers c ON c.customer_id = o.customer_id AND TRIM(COALESCE(c.customer_name,'')) <> ''
     WHERE o.order_date BETWEEN '2026-01-01' AND '2026-12-31' AND c.customer_id IS NULL
     GROUP BY LEFT(o.customer_id, 4)
     ORDER BY n DESC
     LIMIT 8`
);
console.log(JSON.stringify({ summary: rows[0], names, match, top, missing }, null, 2));
await pool.end();
