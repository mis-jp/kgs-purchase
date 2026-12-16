/** Saved month totals so a Customer Monitoring year does not scan every invoice line. */

export const ROLLUP_CREATE = [
    `CREATE TABLE IF NOT EXISTS cm_customer_month (
        sync_year SMALLINT NOT NULL,
        sync_month TINYINT NOT NULL,
        branch_id VARCHAR(20) NOT NULL,
        order_type VARCHAR(8) NOT NULL,
        customer_key VARCHAR(191) NOT NULL,
        customer_name VARCHAR(255) NOT NULL,
        branch_name VARCHAR(80) NOT NULL,
        invoices INT NOT NULL,
        line_total DECIMAL(18,4) NOT NULL,
        qty DECIMAL(18,4) NOT NULL,
        discount_amount DECIMAL(18,4) NOT NULL,
        discounted_lines INT NOT NULL,
        first_date DATE NOT NULL,
        last_date DATE NOT NULL,
        PRIMARY KEY (sync_year, sync_month, branch_id, order_type, customer_key),
        KEY idx_cm_customer_month_year (sync_year, customer_key)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS cm_person_month (
        sync_year SMALLINT NOT NULL,
        sync_month TINYINT NOT NULL,
        branch_id VARCHAR(20) NOT NULL,
        order_type VARCHAR(8) NOT NULL,
        kind CHAR(1) NOT NULL,
        person_key VARCHAR(120) NOT NULL,
        person_name VARCHAR(120) NOT NULL,
        customer_key VARCHAR(191) NOT NULL,
        customer_name VARCHAR(255) NOT NULL,
        invoices INT NOT NULL,
        line_total DECIMAL(18,4) NOT NULL,
        discount_amount DECIMAL(18,4) NOT NULL,
        PRIMARY KEY (sync_year, sync_month, branch_id, order_type, kind, person_key, customer_key),
        KEY idx_cm_person_month_year (sync_year, kind, person_key)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS cm_class_month (
        sync_year SMALLINT NOT NULL,
        sync_month TINYINT NOT NULL,
        branch_id VARCHAR(20) NOT NULL,
        item_key VARCHAR(80) NOT NULL,
        item_class VARCHAR(80) NOT NULL,
        line_count INT NOT NULL,
        line_total DECIMAL(18,4) NOT NULL,
        PRIMARY KEY (sync_year, sync_month, branch_id, item_key)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS cm_roll_years (
        sync_year SMALLINT NOT NULL,
        fingerprint CHAR(40) NOT NULL,
        built_at DATETIME NOT NULL,
        PRIMARY KEY (sync_year)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
];

export const CUSTOMER_ROLLUP_INSERT = `INSERT INTO cm_customer_month
    (sync_year, sync_month, branch_id, order_type, customer_key, customer_name, branch_name,
     invoices, line_total, qty, discount_amount, discounted_lines, first_date, last_date)
    SELECT YEAR(p.txn_date), MONTH(p.txn_date), p.branch_id, p.order_type,
           UPPER(TRIM(p.customer_key)), MAX(p.customer_name), MAX(p.branch_name),
           COUNT(DISTINCT p.invoice_ref), SUM(p.line_total), SUM(p.qty),
           SUM(p.qty * p.unit_price * p.discount_percent / 100),
           SUM(CASE WHEN p.discount_percent > 0 THEN 1 ELSE 0 END),
           MIN(p.txn_date), MAX(p.txn_date)
    FROM cm_product_lines p
    WHERE p.txn_date BETWEEN ? AND ?
    GROUP BY YEAR(p.txn_date), MONTH(p.txn_date), p.branch_id, p.order_type, UPPER(TRIM(p.customer_key))`;

export function personRollupInsert(column) {
    if (column !== "salesperson" && column !== "created_by") throw new Error("Unknown person column");
    return `INSERT INTO cm_person_month
        (sync_year, sync_month, branch_id, order_type, kind, person_key, person_name, customer_key, customer_name,
         invoices, line_total, discount_amount)
        SELECT YEAR(p.txn_date), MONTH(p.txn_date), p.branch_id, p.order_type, ?,
               UPPER(TRIM(p.${column})), MAX(TRIM(p.${column})), UPPER(TRIM(p.customer_key)), MAX(p.customer_name),
               COUNT(DISTINCT p.invoice_ref), SUM(p.line_total),
               SUM(p.qty * p.unit_price * p.discount_percent / 100)
        FROM cm_product_lines p
        WHERE p.txn_date BETWEEN ? AND ?
          AND TRIM(COALESCE(p.${column}, '')) <> ''
        GROUP BY YEAR(p.txn_date), MONTH(p.txn_date), p.branch_id, p.order_type,
                 UPPER(TRIM(p.${column})), UPPER(TRIM(p.customer_key))`;
}

export const CLASS_ROLLUP_INSERT = `INSERT INTO cm_class_month
    (sync_year, sync_month, branch_id, item_key, item_class, line_count, line_total)
    SELECT YEAR(p.txn_date), MONTH(p.txn_date), p.branch_id,
           UPPER(TRIM(p.item_class)), MAX(p.item_class), COUNT(*), SUM(p.line_total)
    FROM cm_product_lines p
    WHERE p.txn_date BETWEEN ? AND ?
      AND TRIM(p.item_class) <> ''
    GROUP BY YEAR(p.txn_date), MONTH(p.txn_date), p.branch_id, UPPER(TRIM(p.item_class))`;
