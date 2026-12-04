/**
 * One-off probe: confirm SalesOrder "Completed" access. Prints field names and counts only.
 */
import fs from "fs";
import path from "path";

process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

function loadEnv(file) {
    const text = fs.readFileSync(file, "utf8");
    const env = {};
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

const env = loadEnv(path.join(process.cwd(), ".env"));
const base = String(env.ACUMATICA_BASE_URL || "").replace(/\/$/, "");
const API = `${base}/entity/Default/20.200.001`;
const company = env.ACUMATICA_COMPANY || "KGSC";

async function login(name, password) {
    const res = await fetch(`${base}/entity/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ name, password, company }),
    });
    const text = await res.text();
    if (!res.ok) return { ok: false, status: res.status, message: text.slice(0, 180).replace(/password/gi, "password") };
    const cookies = (res.headers.getSetCookie?.() || []).map((c) => c.split(";")[0]).join("; ");
    return { ok: true, status: res.status, cookie: cookies || res.headers.get("set-cookie") || "" };
}

const attempts = [
    ["primary", env.ACUMATICA_USERNAME, env.ACUMATICA_PASSWORD],
    ["secondary", env.ACU_USERNAME, env.ACU_PASSWORD],
];

let cookie = "";
let used = "";
for (const [label, name, password] of attempts) {
    if (!name || !password) {
        console.log(`login ${label}: missing`);
        continue;
    }
    const result = await login(name, password);
    console.log(`login ${label}: ${result.ok ? "ok" : "fail"} status=${result.status}${result.ok ? "" : " " + result.message}`);
    if (result.ok && result.cookie) {
        cookie = result.cookie;
        used = label;
        break;
    }
}
if (!cookie) {
    console.log("no session");
    process.exit(1);
}
console.log("using", used);

async function get(url) {
    const res = await fetch(url, { headers: { Cookie: cookie, Accept: "application/json" } });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* */ }
    return { status: res.status, json, text: text.slice(0, 300) };
}

const headerSelect = "OrderType,OrderNbr,Status,CustomerID,Date,RequestedOn,OrderTotal,OrderedQty,Description,CustomerOrder,CurrencyID,Hold,LocationID,Branch";
const recent = "Date ge datetimeoffset'2026-08-01T00:00:00Z'";

const probes = [
    ["so-completed-recent", `${API}/SalesOrder?$top=5&$select=${headerSelect}&$filter=${encodeURIComponent(`Status eq 'Completed' and OrderType eq 'SO' and ${recent}`)}`],
    ["any-type-completed-recent", `${API}/SalesOrder?$top=8&$select=${headerSelect}&$filter=${encodeURIComponent(`Status eq 'Completed' and ${recent}`)}`],
    ["recent-any-status", `${API}/SalesOrder?$top=8&$select=${headerSelect}&$filter=${encodeURIComponent(recent)}`],
];

for (const [name, url] of probes) {
    const r = await get(url);
    const rows = r.json?.value || (Array.isArray(r.json) ? r.json : []);
    console.log(`\n${name} status=${r.status} rows=${rows.length}`);
    if (!r.json) console.log(" body", r.text);
    if (r.json && !rows.length && r.json.message) console.log(" message", String(r.json.message).slice(0, 200));
    if (r.json?.exceptionMessage) console.log(" exception", String(r.json.exceptionMessage).slice(0, 240));
    if (rows[0]) console.log(" keys", Object.keys(rows[0]).filter((k) => k !== "id" && k !== "rowNumber" && k !== "note" && k !== "custom").join(","));
    for (const row of rows.slice(0, 3)) {
        console.log(" sample", {
            type: getF(row, "OrderType") || getF(row, "CustomerID"),
            nbr: getF(row, "OrderNbr") || getF(row, "CustomerName"),
            status: getF(row, "Status"),
            date: String(getF(row, "Date") || "").slice(0, 10),
            total: getF(row, "OrderTotal"),
            qty: getF(row, "OrderedQty"),
        });
    }
}

const detail = await get(`${API}/SalesOrder?$top=1&$expand=Details&$filter=${encodeURIComponent("Status eq 'Completed' and OrderType eq 'SO' and Date ge datetimeoffset'2026-01-01T00:00:00Z'")}`);
const drows = detail.json?.value || [];
console.log(`\ndetail status=${detail.status} rows=${drows.length}`);
if (detail.json?.exceptionMessage) console.log(" exception", String(detail.json.exceptionMessage).slice(0, 240));
if (!drows.length && !detail.json) console.log(" body", detail.text);
const line = drows[0]?.Details?.[0] || drows[0]?.Details?.value?.[0];
if (line) {
    console.log(" line keys", Object.keys(line).filter((k) => !["id", "rowNumber", "note", "custom"].includes(k)).join(","));
    console.log(" line sample", {
        sku: getF(line, "InventoryID"),
        qty: getF(line, "OrderQty"),
        wh: getF(line, "WarehouseID"),
        amount: getF(line, "Amount") || getF(line, "ExtendedPrice"),
        completed: getF(line, "Completed"),
    });
}
if (drows[0]) {
    console.log(" header extra", {
        type: getF(drows[0], "OrderType"),
        status: getF(drows[0], "Status"),
        branch: getF(drows[0], "Branch"),
        date: String(getF(drows[0], "Date") || "").slice(0, 10),
        lines: (drows[0].Details || []).length,
    });
}

await fetch(`${base}/entity/auth/logout`, { method: "POST", headers: { Cookie: cookie } }).catch(() => {});
console.log("\nlogout sent");
