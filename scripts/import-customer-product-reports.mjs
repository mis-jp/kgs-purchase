/**
 * Load Customer Product Report workbooks into cm_product_lines.
 * The page reads MySQL after this, so the workbooks are not opened on each visit.
 *
 *   node scripts/import-customer-product-reports.mjs
 */
import { execFile } from "child_process";
import fs from "fs";
import path from "path";
import mysql from "mysql2/promise";
import { PRODUCT_LINE_COLUMNS, streamProductSheet } from "../lib/customer-product-report.js";

function loadEnv(file) {
    const env = {};
    const text = fs.readFileSync(file, "utf8");
    for (const line of text.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const index = trimmed.indexOf("=");
        if (index < 0) continue;
        let value = trimmed.slice(index + 1).trim();
        if ((value.startsWith("'") && value.endsWith("'")) || (value.startsWith('"') && value.endsWith('"'))) {
            value = value.slice(1, -1);
        }
        env[trimmed.slice(0, index).trim()] = value;
    }
    return env;
}

function extractSheet(xlsxPath, xmlPath) {
    const script = `
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::OpenRead($env:CPR_XLSX)
try {
  $entry = $zip.GetEntry('xl/worksheets/sheet1.xml')
  if (-not $entry) { throw 'Workbook has no sheet1.xml' }
  $output = [System.IO.File]::Create($env:CPR_XML)
  try {
    $input = $entry.Open()
    $input.CopyTo($output)
    $input.Close()
  } finally {
    $output.Close()
  }
} finally {
  $zip.Dispose()
}
`;
    return new Promise((resolve, reject) => {
        execFile("powershell", ["-NoProfile", "-Command", script], {
            env: { ...process.env, CPR_XLSX: xlsxPath, CPR_XML: xmlPath },
            maxBuffer: 1024 * 1024,
        }, (err, _stdout, stderr) => {
            if (err) reject(new Error(stderr || err.message));
            else resolve();
        });
    });
}

const env = loadEnv(path.join(process.cwd(), ".env"));
const years = [2021, 2022, 2023, 2024, 2025, 2026];
const requested = process.argv.slice(2);
const storeDir = path.join(process.cwd(), "data", "customer-product-reports");
const sources = (requested.length
    ? requested
    : years.map((year) => {
        const name = `Customer Product Report-${year}-ALLBRANCH.xlsx`;
        const stored = path.join(storeDir, name);
        return fs.existsSync(stored) ? stored : path.join("C:\\Users\\PC\\Downloads", name);
    })).filter((source) => {
        if (fs.existsSync(source)) return true;
        if (requested.length) return true;
        console.log(`No workbook at ${source}`);
        return false;
    });
if (!sources.length) {
    console.log("No Customer Product Report workbooks found. Saved tables were left as they are.");
    process.exit(0);
}
const xmlPath = path.join(process.cwd(), ".data", "cpr-sheet.xml");
fs.mkdirSync(storeDir, { recursive: true });
fs.mkdirSync(path.dirname(xmlPath), { recursive: true });

const pool = mysql.createPool({
    host: env.MYSQL_HOST,
    port: parseInt(env.MYSQL_PORT || "3306", 10),
    user: env.MYSQL_USER,
    password: env.MYSQL_PASSWORD,
    database: env.MYSQL_PURCHASE_DATABASE || "db_purchase",
    timezone: "+08:00",
    connectTimeout: 30000,
    connectionLimit: 2,
    multipleStatements: false,
});

async function ensureTables() {
    await pool.query(`
        CREATE TABLE IF NOT EXISTS cm_product_lines (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            branch_name VARCHAR(80) NOT NULL,
            branch_id VARCHAR(20) NOT NULL,
            txn_date DATE NOT NULL,
            invoice_ref VARCHAR(40) NOT NULL,
            order_type VARCHAR(8) NOT NULL,
            customer_name VARCHAR(255) NOT NULL,
            customer_key VARCHAR(191) NOT NULL,
            product VARCHAR(255) NOT NULL,
            unit_price DECIMAL(18,4) NOT NULL DEFAULT 0,
            qty DECIMAL(18,4) NOT NULL DEFAULT 0,
            discount_percent DECIMAL(9,4) NOT NULL DEFAULT 0,
            item_class VARCHAR(80) NOT NULL DEFAULT '',
            line_total DECIMAL(18,4) NOT NULL DEFAULT 0,
            salesperson VARCHAR(120) NULL,
            created_by VARCHAR(120) NULL,
            source VARCHAR(12) NOT NULL DEFAULT 'excel',
            imported_at DATETIME NOT NULL,
            PRIMARY KEY (id),
            KEY idx_cm_product_date (txn_date),
            KEY idx_cm_product_branch (branch_id, txn_date),
            KEY idx_cm_product_customer (customer_key, txn_date),
            KEY idx_cm_product_invoice (invoice_ref),
            KEY idx_cm_product_class (item_class, txn_date)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    await pool.query(`
        CREATE TABLE IF NOT EXISTS cm_product_months (
            sync_year SMALLINT NOT NULL,
            sync_month TINYINT NOT NULL,
            line_count INT NOT NULL DEFAULT 0,
            invoice_count INT NOT NULL DEFAULT 0,
            line_total DECIMAL(18,2) NOT NULL DEFAULT 0,
            fingerprint VARCHAR(80) NOT NULL DEFAULT '',
            source VARCHAR(12) NOT NULL DEFAULT 'excel',
            checked_at DATETIME NOT NULL,
            PRIMARY KEY (sync_year, sync_month)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    await pool.query(`
        CREATE TABLE IF NOT EXISTS cm_read_cache (
            cache_hash CHAR(40) NOT NULL,
            sync_year SMALLINT NOT NULL,
            fingerprint CHAR(40) NOT NULL,
            payload MEDIUMTEXT NOT NULL,
            saved_at DATETIME NOT NULL,
            PRIMARY KEY (cache_hash),
            KEY idx_cm_read_cache_year (sync_year)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
}

function valuesFor(line, importedAt) {
    return [
        line.branchName,
        line.branchId,
        line.date,
        line.invoiceRef,
        line.orderType,
        line.customerName,
        line.customerKey,
        line.product,
        line.unitPrice,
        line.qty,
        line.discountPercent,
        line.itemClass,
        line.lineTotal,
        line.salesperson,
        line.createdBy,
        "excel",
        importedAt,
    ];
}

async function importFile(source) {
    const yearMatch = path.basename(source).match(/(20\d{2})/);
    const year = Number(yearMatch?.[1]);
    if (!year) throw new Error(`Could not read a year from ${source}`);
    if (!fs.existsSync(source)) throw new Error(`Missing ${source}`);
    const stored = path.join(storeDir, path.basename(source));
    if (path.resolve(source) !== path.resolve(stored)) fs.copyFileSync(source, stored);
    console.log(`\n${year}: extracting ${path.basename(stored)}`);
    await extractSheet(stored, xmlPath);
    const start = `${year}-01-01`;
    const end = `${year}-12-31`;
    await pool.query(`DELETE FROM cm_product_lines WHERE txn_date BETWEEN ? AND ?`, [start, end]);
    await pool.query(`DELETE FROM cm_product_months WHERE sync_year = ?`, [year]);
    const importedAt = new Date();
    let written = 0;
    const total = await streamProductSheet(xmlPath, async (batch, seen) => {
        const rows = batch.map((line) => valuesFor(line, importedAt));
        await pool.query(`INSERT INTO cm_product_lines ${PRODUCT_LINE_COLUMNS} VALUES ?`, [rows]);
        written += rows.length;
        if (written % 20000 < rows.length) console.log(`  ${year}: ${written.toLocaleString("en-US")} rows saved (${seen.toLocaleString("en-US")} read)`);
    });
    const [marks] = await pool.query(
        `SELECT DATE_FORMAT(txn_date, '%Y-%m') AS monthKey,
                COUNT(*) AS lineCount,
                COUNT(DISTINCT CONCAT(order_type, '|', invoice_ref)) AS invoiceCount,
                SUM(line_total) AS lineTotal
         FROM cm_product_lines
         WHERE txn_date BETWEEN ? AND ?
         GROUP BY monthKey`,
        [start, end]
    );
    if (marks.length) {
        await pool.query(
            `INSERT INTO cm_product_months
             (sync_year, sync_month, line_count, invoice_count, line_total, fingerprint, source, checked_at)
             VALUES ?`,
            [marks.map((row) => {
                const totalAmount = Number(row.lineTotal) || 0;
                return [
                    year,
                    Number(String(row.monthKey).slice(5, 7)),
                    Number(row.lineCount) || 0,
                    Number(row.invoiceCount) || 0,
                    Math.round(totalAmount * 100) / 100,
                    `${Number(row.lineCount) || 0}:${totalAmount.toFixed(2)}`,
                    "excel",
                    importedAt,
                ];
            })]
        );
    }
    await pool.query(`DELETE FROM cm_read_cache WHERE sync_year = ?`, [year]);
    console.log(`  ${year}: done, ${total.toLocaleString("en-US")} product rows`);
    return { year, file: path.basename(stored), rows: total };
}

await ensureTables();
const manifest = [];
for (const source of sources) {
    manifest.push(await importFile(source));
}
fs.writeFileSync(path.join(storeDir, "manifest.json"), JSON.stringify({
    importedAt: new Date().toISOString(),
    files: manifest,
}, null, 2));
const [summary] = await pool.query(
    `SELECT YEAR(txn_date) AS year, branch_id AS branchId, MAX(branch_name) AS branchName, COUNT(*) AS rows
     FROM cm_product_lines
     GROUP BY YEAR(txn_date), branch_id
     ORDER BY year, rows DESC`
);
console.log("\nSaved rows by year and branch:");
for (const row of summary) console.log(`  ${row.year}  ${row.branchId}  ${row.branchName}  ${Number(row.rows).toLocaleString("en-US")}`);
if (fs.existsSync(xmlPath)) fs.unlinkSync(xmlPath);
await pool.end();
