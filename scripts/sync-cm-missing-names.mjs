/**
 * Fetch Acumatica customer records that are on saved orders but still have no name.
 * Prints counts only.
 */
import fs from "fs";
import path from "path";
import mysql from "mysql2/promise";

process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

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

function getF(obj, keyName) {
    if (!obj) return "";
    const k = Object.keys(obj).find((i) => i.toLowerCase() === keyName.toLowerCase());
    if (!k) return "";
    const val = obj[k];
    if (val == null) return "";
    if (typeof val === "object" && !Array.isArray(val)) {
        if ("value" in val) return val.value ?? "";
        return val;
    }
    return val;
}

function contactValue(row, keyName) {
    const contact = getF(row, "MainContact");
    const source = Array.isArray(contact) ? contact[0] : contact;
    const value = getF(source, keyName);
    return typeof value === "object" ? "" : String(value || "").trim();
}

const env = loadEnv(path.join(process.cwd(), ".env"));
const base = String(env.ACUMATICA_BASE_URL || "").replace(/\/$/, "");
const API = `${base}/entity/Default/20.200.001`;
const company = env.ACUMATICA_COMPANY || "KGSC";
const pool = mysql.createPool({
    host: env.MYSQL_HOST,
    port: parseInt(env.MYSQL_PORT || "3306", 10),
    user: env.MYSQL_USER,
    password: env.MYSQL_PASSWORD,
    database: env.MYSQL_PURCHASE_DATABASE || "db_purchase",
    timezone: "+08:00",
    connectTimeout: 20000,
    connectionLimit: 4,
});

let cookie = "";

async function login() {
    const attempts = [
        [env.ACUMATICA_USERNAME, env.ACUMATICA_PASSWORD],
        [env.ACU_USERNAME, env.ACU_PASSWORD],
    ];
    let last = "login failed";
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
    for (let attempt = 1; attempt <= 4; attempt += 1) {
        try {
            const res = await fetch(url, { headers: { Cookie: cookie, Accept: "application/json" } });
            if (res.status === 401) {
                await login();
                continue;
            }
            const text = await res.text();
            let json = null;
            try { json = JSON.parse(text); } catch { /* */ }
            return { status: res.status, json };
        } catch (err) {
            lastError = err;
            await new Promise((resolve) => setTimeout(resolve, attempt * 2000));
        }
    }
    throw lastError || new Error("request failed");
}

const [missing] = await pool.query(
    `SELECT o.customer_id AS customerId
     FROM cm_orders o
     LEFT JOIN cm_customers c
       ON c.customer_id = o.customer_id AND TRIM(COALESCE(c.customer_name, '')) <> ''
     WHERE o.order_date BETWEEN '2026-01-01' AND '2026-12-31'
       AND TRIM(COALESCE(o.customer_id, '')) <> ''
       AND c.customer_id IS NULL
     GROUP BY o.customer_id
     ORDER BY SUM(o.order_total) DESC`
);
const ids = missing.map((row) => row.customerId);
console.log(`missing ${ids.length}`);
await login();
console.log("login ok");

let cursor = 0;
let saved = 0;
let absent = 0;
async function worker() {
    while (cursor < ids.length) {
        const id = ids[cursor];
        cursor += 1;
        const safe = String(id).replace(/'/g, "''");
        const url = `${API}/Customer?$top=1&$expand=MainContact&$select=CustomerID,CustomerName,Status,CustomerClass,MainContact/Email,MainContact/Phone1&$filter=${encodeURIComponent(`CustomerID eq '${safe}'`)}`;
        try {
            const result = await getJson(url);
            const row = (result.json?.value || (Array.isArray(result.json) ? result.json : []))[0];
            const customerId = String(getF(row, "CustomerID") || "").trim().slice(0, 40);
            const customerName = String(getF(row, "CustomerName") || "").trim().slice(0, 255);
            if (!customerId || !customerName) {
                absent += 1;
                continue;
            }
            await pool.query(
                `INSERT INTO cm_customers (customer_id, customer_name, customer_status, customer_class, email, phone, synced_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE
                    customer_name = VALUES(customer_name),
                    customer_status = VALUES(customer_status),
                    customer_class = VALUES(customer_class),
                    email = VALUES(email),
                    phone = VALUES(phone),
                    synced_at = VALUES(synced_at)`,
                [
                    customerId,
                    customerName,
                    String(getF(row, "Status") || "").trim().slice(0, 40),
                    String(getF(row, "CustomerClass") || "").trim().slice(0, 80),
                    contactValue(row, "Email").slice(0, 255),
                    (contactValue(row, "Phone1") || contactValue(row, "Phone2")).slice(0, 40),
                    new Date(),
                ]
            );
            saved += 1;
            if (saved % 25 === 0) console.log(`filled ${saved} absent ${absent}`);
        } catch {
            absent += 1;
        }
    }
}
await Promise.all(Array.from({ length: Math.min(4, ids.length) }, () => worker()));
console.log("done", { missing: ids.length, saved, absent });
await fetch(`${base}/entity/auth/logout`, { method: "POST", headers: { Cookie: cookie } }).catch(() => {});
await pool.end();
