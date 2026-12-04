import fs from "fs";
import path from "path";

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
    if (Array.isArray(val)) return val;
    if (typeof val === "object") return val.value ?? "";
    return val;
}

function rowsOf(json) {
    if (Array.isArray(json)) return json;
    if (Array.isArray(json?.value)) return json.value;
    return [];
}

const env = loadEnv(path.join(process.cwd(), ".env"));
const base = String(env.ACUMATICA_BASE_URL || "").replace(/\/$/, "");
const API = `${base}/entity/Default/20.200.001`;

let loginRes;
for (let attempt = 1; attempt <= 3; attempt++) {
    try {
        loginRes = await fetch(`${base}/entity/auth/login`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({
                name: env.ACUMATICA_USERNAME,
                password: env.ACUMATICA_PASSWORD,
                company: env.ACUMATICA_COMPANY || "KGSC",
            }),
        });
        break;
    } catch (err) {
        console.log("login try", attempt, err.cause?.code || err.message);
        if (attempt === 3) throw err;
    }
}
console.log("login", loginRes.status);
if (!loginRes.ok) process.exit(1);
const cookie = (loginRes.headers.getSetCookie?.() || []).map((c) => c.split(";")[0]).join("; ");

async function get(url) {
    let last;
    for (let attempt = 1; attempt <= 3; attempt++) {
        try {
            const res = await fetch(url, { headers: { Cookie: cookie, Accept: "application/json" } });
            const text = await res.text();
            let json = null;
            try { json = JSON.parse(text); } catch { /* */ }
            return { status: res.status, json, text: text.slice(0, 300) };
        } catch (err) {
            last = err;
            console.log("retry", attempt, err.cause?.code || err.message);
        }
    }
    throw last;
}

async function sample(name, filter) {
    const url = `${API}/SalesOrder?$top=5&$select=OrderType,OrderNbr,Status,Date&$filter=${encodeURIComponent(filter)}`;
    const r = await get(url);
    const rows = rowsOf(r.json);
    console.log(name, r.status, "rows", rows.length, rows.map((row) => ({
        type: getF(row, "OrderType"),
        nbr: getF(row, "OrderNbr"),
        status: getF(row, "Status"),
        date: String(getF(row, "Date") || "").slice(0, 10),
    })));
    if (!rows.length && r.json?.exceptionMessage) console.log(String(r.json.exceptionMessage).slice(0, 200));
}

await sample("so-completed", "Status eq 'Completed' and OrderType eq 'SO'");
await sample("so-2026", "OrderType eq 'SO' and Date ge datetimeoffset'2026-01-01T00:00:00Z' and Date le datetimeoffset'2026-12-31T23:59:59Z'");
const started = Date.now();
const headers = await get(`${API}/SalesOrder?$top=100&$select=OrderType,OrderNbr,Status,Date,OrderTotal,CustomerID,Branch&$filter=${encodeURIComponent("Status eq 'Completed' and OrderType eq 'SO' and Date ge datetimeoffset'2026-11-01T00:00:00+08:00' and Date le datetimeoffset'2026-11-30T23:59:59+08:00'")}`);
const headerRows = rowsOf(headers.json);
console.log("header-only ms", Date.now() - started, "status", headers.status, "rows", headerRows.length);
if (headers.json?.exceptionMessage) console.log(String(headers.json.exceptionMessage).slice(0, 200));
if (!headerRows.length) console.log(headers.text);
const prefixes = {};
for (const row of headerRows) {
    const nbr = String(getF(row, "OrderNbr") || "");
    const prefix = nbr.replace(/[0-9].*$/, "") || "(numeric)";
    prefixes[prefix] = (prefixes[prefix] || 0) + 1;
}
console.log("prefixes", prefixes);
if (headerRows[0]) console.log("branch field", getF(headerRows[0], "Branch"), "keys", Object.keys(headerRows[0]).join(","));

const selected = await get(`${API}/SalesOrder?$top=1&$expand=Details&$select=OrderType,OrderNbr,Status,Date,OrderTotal,Details/Branch,Details/WarehouseID,Details/Amount,Details/OrderQty&$filter=${encodeURIComponent("Status eq 'Completed' and OrderType eq 'SO' and Date ge datetimeoffset'2026-01-01T00:00:00+08:00' and Date le datetimeoffset'2026-01-31T23:59:59+08:00'")}`);
const picked = rowsOf(selected.json)[0];
console.log("select expand", selected.status, picked ? "yes" : "no", picked ? Object.keys(picked).filter((k) => !["id","rowNumber","note","custom"].includes(k)).join(",") : selected.text);

const detail = await get(`${API}/SalesOrder?$top=1&$expand=Details&$filter=${encodeURIComponent("OrderType eq 'SO' and Status eq 'Completed'")}`);
const row = rowsOf(detail.json)[0];
console.log("detail", detail.status, row ? String(getF(row, "Date") || "").slice(0, 10) : "none");
if (row) {
    let details = row.Details || [];
    if (details && !Array.isArray(details) && details.value) details = details.value;
    const line = details[0] || {};
    console.log("line keys", Object.keys(line).filter((k) => !["id", "rowNumber", "note", "custom"].includes(k)).join(","));
    console.log("warehouse", getF(line, "WarehouseID"), "branch", getF(line, "BranchID") || getF(line, "Branch"), "amount", getF(line, "Amount") || getF(line, "ExtendedPrice"), "qty", getF(line, "OrderQty"), "lines", details.length);
}

await fetch(`${base}/entity/auth/logout`, { method: "POST", headers: { Cookie: cookie } }).catch(() => {});
