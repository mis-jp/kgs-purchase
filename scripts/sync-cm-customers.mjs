/**
 * Save Acumatica customer name, class, email, and phone for the monitoring page.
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
    connectionLimit: 4,
});

let cookie = "";

async function login() {
    const attempts = [
        [env.ACUMATICA_USERNAME, env.ACUMATICA_PASSWORD],
        [env.ACU_USERNAME, env.ACU_PASSWORD],
    ];
    for (const [name, password] of attempts) {
        if (!name || !password) continue;
        const res = await fetch(`${base}/entity/auth/login`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({ name, password, company }),
        });
        if (!res.ok) continue;
        const cookies = (res.headers.getSetCookie?.() || []).map((c) => c.split(";")[0]).join("; ");
        cookie = cookies || res.headers.get("set-cookie") || "";
        if (cookie) return;
    }
    throw new Error("Acumatica login failed");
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

for (const sql of [
    "ALTER TABLE cm_customers ADD COLUMN customer_class VARCHAR(80) NULL",
    "ALTER TABLE cm_customers ADD COLUMN email VARCHAR(255) NULL",
    "ALTER TABLE cm_customers ADD COLUMN phone VARCHAR(40) NULL",
]) {
    try {
        await pool.query(sql);
    } catch (err) {
        if (!/Duplicate column/i.test(String(err.message || ""))) throw err;
    }
}

await login();
console.log("login ok");

const withContact = "CustomerID,CustomerName,Status,CustomerClass,MainContact/Email,MainContact/Phone1";
const plain = "CustomerID,CustomerName,Status,CustomerClass";
async function saveRows(batchRows) {
    if (!batchRows.length) return;
    await pool.query(
        `INSERT INTO cm_customers (customer_id, customer_name, customer_status, customer_class, email, phone, synced_at)
         VALUES ?
         ON DUPLICATE KEY UPDATE
            customer_name = VALUES(customer_name),
            customer_status = VALUES(customer_status),
            customer_class = VALUES(customer_class),
            email = VALUES(email),
            phone = VALUES(phone),
            synced_at = VALUES(synced_at)`,
        [batchRows]
    );
}

let expand = true;
const seen = new Set();
let saved = 0;
let skip = 0;
let pages = 0;
while (pages < 400) {
    pages += 1;
    const select = expand ? withContact : plain;
    const extra = expand ? "&$expand=MainContact" : "";
    const url = `${API}/Customer?$select=${select}${extra}&$top=200&$skip=${skip}`;
    const result = await getJson(url);
    const batch = result.json?.value || (Array.isArray(result.json) ? result.json : []);
    const pageRows = [];
    if (result.status !== 200) {
        if (expand) {
            expand = false;
            pages -= 1;
            console.log("contact fields unavailable, saving name and class");
            continue;
        }
        throw new Error(`customers page ${pages} status ${result.status}`);
    }
    for (const row of batch) {
        const customerId = String(getF(row, "CustomerID") || "").trim().slice(0, 40);
        const customerName = String(getF(row, "CustomerName") || "").trim().slice(0, 255);
        if (!customerId || !customerName || seen.has(customerId)) continue;
        seen.add(customerId);
        pageRows.push([
            customerId,
            customerName,
            String(getF(row, "Status") || "").trim().slice(0, 40),
            String(getF(row, "CustomerClass") || "").trim().slice(0, 80),
            contactValue(row, "Email").slice(0, 255),
            (contactValue(row, "Phone1") || contactValue(row, "Phone2")).slice(0, 40),
            new Date(),
        ]);
    }
    await saveRows(pageRows);
    saved += pageRows.length;
    console.log(`page ${pages} batch=${batch.length} saved=${saved}`);
    if (batch.length < 200) break;
    const next = skip + batch.length;
    if (next <= skip) break;
    skip = next;
}

const [[counts]] = await pool.query(
    `SELECT
        (SELECT COUNT(*) FROM cm_customers WHERE TRIM(COALESCE(customer_name, '')) <> '') AS named,
        (SELECT COUNT(DISTINCT o.customer_id)
           FROM cm_orders o
           INNER JOIN cm_customers c ON c.customer_id = o.customer_id
          WHERE TRIM(COALESCE(c.customer_name, '')) <> '') AS onOrders
     `
);
console.log("done", { saved, named: counts.named, onOrders: counts.onOrders, contact: expand });
await fetch(`${base}/entity/auth/logout`, { method: "POST", headers: { Cookie: cookie } }).catch(() => {});
await pool.end();
