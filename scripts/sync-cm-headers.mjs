/**
 * One-off: save 2026 completed SO headers into cm_orders so the page can read them.
 * Prints counts only.
 */
import fs from "fs";
import path from "path";
import mysql from "mysql2/promise";

process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

function loadEnv(file) {
    const env = {};
    const text = fs.readFileSync(file, "utf8");
    for (const line of text.split(/\r?\n/)) {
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

function getF(obj, keyName) {
    if (!obj) return "";
    const k = Object.keys(obj).find((i) => i.toLowerCase() === keyName.toLowerCase());
    if (!k) return "";
    const val = obj[k];
    if (val == null) return "";
    if (typeof val === "object" && !Array.isArray(val)) return val.value ?? "";
    return val;
}

function branchFrom(orderNbr) {
    const prefix = String(orderNbr || "").trim().toUpperCase().match(/^[A-Z]+/)?.[0] || "";
    return prefix || "UNASSIGNED";
}

const env = loadEnv(path.join(process.cwd(), ".env"));
const base = String(env.ACUMATICA_BASE_URL || "").replace(/\/$/, "");
const API = `${base}/entity/Default/20.200.001`;
const company = env.ACUMATICA_COMPANY || "KGSC";
const YEAR = 2026;
const LAST_MONTH = 11;
const forceMonth = Number(process.argv[2] || 0);

const pool = mysql.createPool({
    host: env.MYSQL_HOST,
    port: parseInt(env.MYSQL_PORT || "3306", 10),
    user: env.MYSQL_USER,
    password: env.MYSQL_PASSWORD,
    database: env.MYSQL_PURCHASE_DATABASE || "db_purchase",
    timezone: "+08:00",
    connectionLimit: 4,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000,
});

let cookie = "";

async function login() {
    const attempts = [
        [env.ACUMATICA_USERNAME, env.ACUMATICA_PASSWORD],
        [env.ACU_USERNAME, env.ACU_PASSWORD],
    ];
    let last = "Acumatica login failed";
    for (let round = 1; round <= 4; round += 1) {
        for (const [name, password] of attempts) {
            if (!name || !password) continue;
            try {
                const res = await fetch(`${base}/entity/auth/login`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json", Accept: "application/json" },
                    body: JSON.stringify({ name, password, company }),
                });
                if (!res.ok) {
                    last = `status ${res.status}`;
                    continue;
                }
                const cookies = (res.headers.getSetCookie?.() || []).map((c) => c.split(";")[0]).join("; ");
                cookie = cookies || res.headers.get("set-cookie") || "";
                if (cookie) return;
            } catch (err) {
                last = err.cause?.code || err.message;
            }
        }
        console.log(`login retry ${round} ${last}`);
        await new Promise((resolve) => setTimeout(resolve, round * 3000));
    }
    throw new Error(last);
}

async function getJson(url) {
    let lastError = null;
    for (let attempt = 1; attempt <= 5; attempt += 1) {
        try {
            const res = await fetch(url, { headers: { Cookie: cookie, Accept: "application/json" } });
            if (res.status === 401) {
                await login();
                continue;
            }
            const text = await res.text();
            let json = null;
            try { json = JSON.parse(text); } catch { /* */ }
            if (res.status >= 500 && attempt < 5) {
                await new Promise((resolve) => setTimeout(resolve, attempt * 2000));
                continue;
            }
            return { status: res.status, json, text: text.slice(0, 180) };
        } catch (err) {
            lastError = err;
            console.log(`retry ${attempt} ${err.cause?.code || err.message}`);
            await new Promise((resolve) => setTimeout(resolve, attempt * 3000));
            if (attempt === 3) {
                try { await login(); } catch { /* */ }
            }
        }
    }
    throw lastError || new Error("Acumatica request failed");
}

async function fetchMonth(month) {
    const key = `${YEAR}-${String(month).padStart(2, "0")}`;
    const lastDay = new Date(Date.UTC(YEAR, month, 0)).getUTCDate();
    const start = `${key}-01`;
    const end = `${key}-${String(lastDay).padStart(2, "0")}`;
    const filter = [
        "Status eq 'Completed'",
        "OrderType eq 'SO'",
        `Date ge datetimeoffset'${start}T00:00:00+08:00'`,
        `Date le datetimeoffset'${end}T23:59:59+08:00'`,
    ].join(" and ");
    const select = "OrderType,OrderNbr,Status,CustomerID,Date,OrderTotal,OrderedQty,Description,CustomerOrder";
    const orders = [];
    const seen = new Set();
    let skip = 0;
    let pages = 0;
    while (pages < 400) {
        pages += 1;
        const url = `${API}/SalesOrder?$select=${select}&$top=200&$skip=${skip}&$filter=${encodeURIComponent(filter)}`;
        const result = await getJson(url);
        const rows = result.json?.value || (Array.isArray(result.json) ? result.json : []);
        if (result.status !== 200) {
            throw new Error(`${key} page ${pages} status ${result.status} ${result.json?.exceptionMessage || result.text || ""}`);
        }
        for (const row of rows) {
            const orderNbr = String(getF(row, "OrderNbr") || "").trim();
            const date = String(getF(row, "Date") || "").slice(0, 10);
            if (!orderNbr || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
            const id = `${String(getF(row, "OrderType") || "SO").trim()}|${orderNbr}`;
            if (seen.has(id)) continue;
            seen.add(id);
            orders.push({
                orderType: String(getF(row, "OrderType") || "SO").trim().slice(0, 8),
                orderNbr: orderNbr.slice(0, 30),
                status: String(getF(row, "Status") || "").slice(0, 40),
                customerId: String(getF(row, "CustomerID") || "").trim().slice(0, 40),
                date,
                orderTotal: Number(getF(row, "OrderTotal") || 0) || 0,
                orderedQty: Number(getF(row, "OrderedQty") || 0) || 0,
                description: String(getF(row, "Description") || "").slice(0, 255),
                customerOrder: String(getF(row, "CustomerOrder") || "").slice(0, 80),
                branchId: branchFrom(orderNbr).slice(0, 20),
            });
        }
        if (rows.length < 200) break;
        const next = skip + rows.length;
        if (next <= skip) break;
        skip = next;
    }
    return { key, start, end, orders, pages };
}

async function saveMonth(payload) {
    try {
        await saveMonthOnce(payload);
    } catch (err) {
        if (!/closed state|ECONNRESET|PROTOCOL_CONNECTION_LOST|ETIMEDOUT/i.test(String(err.message))) throw err;
        console.log(`retry save ${payload.key}`);
        await saveMonthOnce(payload);
    }
}

async function saveMonthOnce({ key, start, end, orders }) {
    const [year, month] = key.split("-").map(Number);
    const now = new Date();
    const conn = await pool.getConnection();
    try {
        await conn.query("SELECT 1");
        await conn.beginTransaction();
        await conn.query(`DELETE FROM cm_orders WHERE order_date BETWEEN ? AND ?`, [start, end]);
        const rows = orders.map((order) => [
            order.orderType, order.orderNbr, order.status, order.customerId, order.date,
            order.orderTotal, order.orderedQty, order.description, order.customerOrder, order.branchId, now,
        ]);
        for (let i = 0; i < rows.length; i += 200) {
            const part = rows.slice(i, i + 200);
            const tuple = part.map(() => "(?, ?)").join(", ");
            const keys = part.flatMap((row) => [row[0], row[1]]);
            await conn.query(`DELETE FROM cm_orders WHERE (order_type, order_nbr) IN (${tuple})`, keys);
        }
        for (let i = 0; i < rows.length; i += 400) {
            await conn.query(
                `INSERT INTO cm_orders
                 (order_type, order_nbr, status, customer_id, order_date, order_total, ordered_qty, description, customer_order, branch_id, synced_at)
                 VALUES ?`,
                [rows.slice(i, i + 400)]
            );
        }
        await conn.query(
            `INSERT INTO cm_sync_months (sync_year, sync_month, order_count, line_count, synced_at, error_message)
             VALUES (?, ?, ?, 0, ?, NULL)
             ON DUPLICATE KEY UPDATE order_count = VALUES(order_count), synced_at = VALUES(synced_at), error_message = NULL`,
            [year, month, rows.length, now]
        );
        await conn.commit();
    } catch (err) {
        try { await conn.rollback(); } catch { /* connection already closed */ }
        throw err;
    } finally {
        try { conn.release(); } catch { conn.destroy(); }
    }
}

async function saveNames() {
    const [missing] = await pool.query(
        `SELECT DISTINCT o.customer_id AS customerId
         FROM cm_orders o
         LEFT JOIN cm_customers c ON c.customer_id = o.customer_id AND TRIM(COALESCE(c.customer_name, '')) <> ''
         WHERE o.order_date BETWEEN ? AND ? AND c.customer_id IS NULL AND TRIM(COALESCE(o.customer_id, '')) <> ''`,
        [`${YEAR}-01-01`, `${YEAR}-12-31`]
    );
    const ids = missing.map((row) => row.customerId);
    console.log(`names to fetch ${ids.length}`);
    let cursor = 0;
    let saved = 0;
    async function worker() {
        while (cursor < ids.length) {
            const id = ids[cursor];
            cursor += 1;
            const safe = String(id).replace(/'/g, "''");
            const url = `${API}/Customer?$top=1&$select=CustomerID,CustomerName,Status&$filter=${encodeURIComponent(`CustomerID eq '${safe}'`)}`;
            try {
                const result = await getJson(url);
                const row = (result.json?.value || (Array.isArray(result.json) ? result.json : []))[0];
                const customerId = String(getF(row, "CustomerID") || id).trim().slice(0, 40);
                const customerName = String(getF(row, "CustomerName") || "").trim().slice(0, 255);
                const customerStatus = String(getF(row, "Status") || "").trim().slice(0, 40);
                if (!customerId || !customerName) continue;
                await pool.query(
                    `INSERT INTO cm_customers (customer_id, customer_name, customer_status, synced_at)
                     VALUES (?, ?, ?, ?)
                     ON DUPLICATE KEY UPDATE customer_name = VALUES(customer_name), customer_status = VALUES(customer_status), synced_at = VALUES(synced_at)`,
                    [customerId, customerName, customerStatus, new Date()]
                );
                saved += 1;
                if (saved % 50 === 0) console.log(`names saved ${saved}`);
            } catch (err) {
                console.log(`name skip ${saved} err`);
            }
        }
    }
    await Promise.all(Array.from({ length: Math.min(4, ids.length) }, () => worker()));
    console.log(`names saved ${saved}`);
}

await login();
console.log("login ok");
const [already] = await pool.query(
    `SELECT sync_month AS month FROM cm_sync_months WHERE sync_year = ? AND error_message IS NULL`,
    [YEAR]
);
const done = new Set(already.map((row) => Number(row.month)));
for (let month = LAST_MONTH; month >= 1; month -= 1) {
    if (forceMonth && month !== forceMonth) continue;
    if (!forceMonth && done.has(month)) {
        console.log(`skip ${YEAR}-${String(month).padStart(2, "0")}`);
        continue;
    }
    const started = Date.now();
    const loaded = await fetchMonth(month);
    await saveMonth(loaded);
    console.log(`saved ${loaded.key} orders=${loaded.orders.length} pages=${loaded.pages} ms=${Date.now() - started}`);
}
await saveNames();
const [[counts]] = await pool.query(
    `SELECT
        (SELECT COUNT(*) FROM cm_orders WHERE order_date BETWEEN '2026-01-01' AND '2026-12-31') AS orders,
        (SELECT COUNT(*) FROM cm_customers) AS customers,
        (SELECT COUNT(*) FROM cm_sync_months WHERE sync_year = 2026) AS months`
);
console.log("done", counts);
await fetch(`${base}/entity/auth/logout`, { method: "POST", headers: { Cookie: cookie } }).catch(() => {});
await pool.end();
