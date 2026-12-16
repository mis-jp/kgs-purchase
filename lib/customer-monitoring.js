/** Quiet customers have no completed order in this many days before the window end. */
export const QUIET_AFTER_DAYS = 45;
export const QUIET_DAY_CHOICES = [30, 45, 60, 90];

/** A follow-up line the page and the phone both accept. Anything else stays on 45. */
export function parseQuietDays(value) {
    const days = Number(value);
    return QUIET_DAY_CHOICES.includes(days) ? days : QUIET_AFTER_DAYS;
}

/**
 * Sales orders and credit memos from a document-type rollup.
 * A credit memo stays in `orderTotal` as stored. These two pairs show it on its own.
 */
export function splitDocuments(rows) {
    const split = { salesOrders: 0, salesTotal: 0, creditOrders: 0, creditTotal: 0 };
    for (const row of rows || []) {
        const orders = Number(row.orders) || 0;
        const total = Number(row.orderTotal) || 0;
        if (orderTypeKind(row.orderType) === "CM") {
            split.creditOrders += orders;
            split.creditTotal += total;
        } else {
            split.salesOrders += orders;
            split.salesTotal += total;
        }
    }
    return split;
}

/** Twelve month slots. `saved` is false when that month has no coverage row. */
export function monthsWithCoverage(year, rows, coverageRows) {
    const saved = new Set((coverageRows || []).map((row) => {
        const raw = String(row.month ?? "");
        if (/^\d{4}-\d{2}$/.test(raw)) return raw;
        return `${year}-${String(raw).padStart(2, "0")}`;
    }));
    const byKey = new Map((rows || []).map((row) => [String(row.month), row]));
    const filled = [];
    for (let month = 1; month <= 12; month += 1) {
        const key = `${year}-${String(month).padStart(2, "0")}`;
        const row = byKey.get(key);
        filled.push({
            month: key,
            orders: Number(row?.orders) || 0,
            orderTotal: Number(row?.orderTotal) || 0,
            orderedQty: Number(row?.orderedQty) || 0,
            saved: saved.has(key),
        });
    }
    return filled;
}

export function shapePeople(rows, nameKey = "salesperson") {
    return (rows || []).map((row) => {
        const name = String(row[nameKey] || row.salesperson || row.createdBy || row.person || row.name || "").trim();
        return {
            name,
            salesperson: name,
            orders: Number(row.orders) || 0,
            customers: Number(row.customers) || 0,
            orderTotal: Number(row.orderTotal) || 0,
            discountAmount: Number(row.discountAmount) || 0,
        };
    }).filter((row) => row.name)
        .sort((a, b) => b.orderTotal - a.orderTotal || a.name.localeCompare(b.name));
}

export function shapeSalespeople(rows) {
    return shapePeople(rows, "salesperson");
}

export function shapePeopleCoverage(row) {
    if (!row) return null;
    return {
        salespersonNamed: Number(row.salespersonNamed) || 0,
        salespersonBlank: Number(row.salespersonBlank) || 0,
        createdByNamed: Number(row.createdByNamed) || 0,
        createdByBlank: Number(row.createdByBlank) || 0,
        orderTotal: Number(row.orderTotal) || 0,
    };
}

/** Clients under one salesperson or one created-by name. Amounts are that person's lines only. */
export function shapePeopleClients(rows) {
    const groups = new Map();
    for (const row of rows || []) {
        const name = String(row.person || row.salesperson || row.createdBy || "").trim();
        const customerId = String(row.customerId || "").trim();
        if (!name || !customerId || customerId === "—") continue;
        const key = name.toUpperCase();
        if (!groups.has(key)) groups.set(key, { name, clients: [] });
        const group = groups.get(key);
        const customerName = String(row.customerName || "").trim();
        group.clients.push({
            customerId,
            customerName,
            orders: Number(row.orders) || 0,
            orderTotal: Number(row.orderTotal) || 0,
            ownCompany: isOwnBranchCustomer({ customerId, customerName }),
        });
    }
    return [...groups.values()].map((group) => ({
        name: group.name,
        clients: group.clients.sort((a, b) => b.orderTotal - a.orderTotal || a.customerName.localeCompare(b.customerName)),
    })).sort((a, b) => a.name.localeCompare(b.name));
}

export function shapeDiscount(row) {
    return {
        discountAmount: Number(row?.discountAmount) || 0,
        discountedLines: Number(row?.discountedLines) || 0,
        orderTotal: Number(row?.orderTotal) || 0,
    };
}

const DAY_MS = 24 * 60 * 60 * 1000;
export const FIRST_SALES_ORDER_YEAR = 2021;

/** SO is a sales order. CM is a credit memo. Other report codes, such as ND, stay as printed. */
export function orderTypeKind(value) {
    const text = String(value || "").trim().toUpperCase().replace(/\s+/g, " ");
    if (!text) return "";
    if (text === "CM" || text === "CRM" || text === "CREDIT MEMO" || text === "CREDITMEMO") return "CM";
    if (text === "SO" || text === "SALES ORDER" || text === "SALESORDER") return "SO";
    return text.slice(0, 8);
}

export function orderTypeLabel(value) {
    const kind = orderTypeKind(value);
    if (kind === "SO") return "SO · Sales order";
    if (kind === "CM") return "CM · Credit memo";
    return kind;
}

/**
 * Our own branch and sister-company accounts are stored in Acumatica as customers.
 * Their names are branch labels, not buyer names, so they stay out of the customer list.
 * A marketplace store such as Shopee_Kelin is a buyer account and stays in the list.
 */
const OWN_COMPANY_NAME = [
    /^kelin graphics system\b/i,
    /^kelin cebu distribution\b/i,
    /^kelin e[\s-]*commerce$/i,
    /^kelin marilao\b/i,
    /^kelin marketing\b/i,
    /\bkelin manila\b/i,
    /^kelin naga\b/i,
    /^kelin zamboanga\b/i,
    /^kelin cebu$/i,
    /^kelin cdo\b/i,
    /kelin davao/i,
    /kelin odeon/i,
    /kelin r&d/i,
    /kelin sample/i,
    /^kelin service\b/i,
    /kelin[- ]?walk/i,
    /kelin wlalk/i,
    /^maximma graphics\b/i,
    /^maxmma graphics\b/i,
    /^apollomax graphics\b/i,
    /^taryo distribution\b/i,
    /^taryo media\b/i,
    /^lightstar sign\b/i,
    /^waraynon tactical\b/i,
    /^sky technical service\b/i,
    /^under warranty\b/i,
    /^research and development\b/i,
];

const BRANCH_LABELS = new Set([
    "MAIN", "MNL", "MANILA", "CEB", "CEBU", "DVO", "DAVAO", "ILO", "ILOILO",
    "CDO", "TAC", "TACLOBAN", "GEN", "GENSAN", "BCD", "BACOLOD", "NAGA",
    "ZAMBOANGA", "LAUNION", "LA UNION", "PAG", "PAGADIAN", "ISABELA", "TARLAC",
    "BOHOL", "ECM", "ECOM", "ECOMMERCE", "E-COMMERCE", "SKY",
]);

export function isOwnBranchCustomer(row) {
    const name = String(row?.customerName || "").trim().replace(/\s+/g, " ");
    if (!name) return false;
    if (BRANCH_LABELS.has(name.toUpperCase())) return true;
    if (OWN_COMPANY_NAME.some((pattern) => pattern.test(name))) return true;
    const branch = name.match(/\(([A-Za-z][A-Za-z .'-]{1,16})\)\s*$/);
    if (!branch) return false;
    const label = branch[1].replace(/[^A-Za-z]/g, "").toUpperCase();
    if (!BRANCH_LABELS.has(label) && !BRANCH_LABELS.has(branch[1].trim().toUpperCase())) return false;
    return /kelin|maximma|maxmma|apollomax|taryo|lightstar|waraynon|graphics system|distribution corp/i.test(name);
}

/** Letters at the start of the SO number are the branch series (BCD2600001 → BCD). */
export function branchFromSalesOrderNumber(orderNbr) {
    const prefix = String(orderNbr || "").trim().toUpperCase().match(/^[A-Z]+/)?.[0] || "";
    return prefix || "UNASSIGNED";
}

export function customerMonitoringYears(now = new Date()) {
    const end = now.getFullYear();
    const years = [];
    for (let year = end; year >= FIRST_SALES_ORDER_YEAR; year -= 1) years.push(year);
    return years;
}

/** Every other saved year, newest first. 2021 can be compared with 2022 and later. */
export function comparisonYears(year, now = new Date()) {
    const selected = Number(year);
    return customerMonitoringYears(now).filter((item) => item !== selected);
}

/**
 * Years named in `against`, newest first.
 * Several years are separated by commas. A year equal to the page year is left out.
 * A blank value uses the previous year when that year is allowed, and otherwise none.
 */
export function parseAgainstYears(against, otherYears = [], pageYear) {
    const allowed = new Set(otherYears);
    const requested = [];
    for (const part of String(against || "").split(",")) {
        const year = Number(String(part).trim());
        if (!allowed.has(year) || requested.includes(year)) continue;
        requested.push(year);
    }
    if (requested.length) return requested.sort((a, b) => b - a);
    const anchor = Number(pageYear);
    if (Number.isFinite(anchor)) {
        const previous = otherYears.filter((item) => item < anchor).sort((a, b) => b - a)[0];
        return previous ? [previous] : [];
    }
    return otherYears[0] ? [otherYears[0]] : [];
}

export function yearEndDate(year, now = new Date()) {
    const current = now.getFullYear();
    if (Number(year) >= current) return now.toISOString().slice(0, 10);
    return `${year}-12-31`;
}

function dayStamp(value) {
    const text = String(value || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
    const ms = Date.parse(`${text}T00:00:00Z`);
    return Number.isFinite(ms) ? ms : null;
}

function allocationsOf(order) {
    if (Array.isArray(order.allocations) && order.allocations.length) {
        return order.allocations
            .map((row) => ({
                branchId: String(row.branchId || "UNASSIGNED").trim().toUpperCase() || "UNASSIGNED",
                amount: Number(row.amount) || 0,
                qty: Number(row.qty) || 0,
            }))
            .filter((row) => row.branchId);
    }
    return [{
        branchId: String(order.branchId || "UNASSIGNED").trim().toUpperCase() || "UNASSIGNED",
        amount: Number(order.orderTotal) || 0,
        qty: Number(order.orderedQty) || 0,
    }];
}

/**
 * Roll completed sales orders into branch, customer, and month views.
 * Branch totals use line allocations. Selecting branches keeps only those
 * portions, so an order sold by two branches is not counted twice.
 */
export function buildCustomerMonitoring(orders, nameById = {}, asOf = new Date(), options = {}) {
    const quietDays = parseQuietDays(options.quietDays);
    const list = Array.isArray(orders) ? orders : [];
    const asOfMs = dayStamp(asOf) ?? Date.parse(new Date(asOf).toISOString().slice(0, 10) + "T00:00:00Z");
    const selected = new Set(
        (options.branchIds || []).map((id) => String(id || "").trim().toUpperCase()).filter(Boolean)
    );
    const filtering = selected.size > 0;
    const year = Number(options.year) || null;

    const byCustomer = new Map();
    const byType = new Map();
    const byBranch = new Map();
    const byMonth = new Map();
    let orderTotal = 0;
    let orderedQty = 0;
    let orderCount = 0;
    const visibleOrders = [];

    for (const order of list) {
        const allAllocations = allocationsOf(order);
        for (const part of allAllocations) {
            const branch = byBranch.get(part.branchId) || {
                branchId: part.branchId,
                orders: 0,
                customers: new Set(),
                orderTotal: 0,
                orderedQty: 0,
            };
            branch.orders += 1;
            const branchBuyerName = order.customerName || nameById[order.customerId]?.customerName || "";
            if (order.customerId && !isOwnBranchCustomer({ customerId: order.customerId, customerName: branchBuyerName })) {
                branch.customers.add(order.customerId);
            }
            branch.orderTotal += part.amount;
            branch.orderedQty += part.qty;
            byBranch.set(part.branchId, branch);
        }

        const scoped = filtering
            ? allAllocations.filter((part) => selected.has(part.branchId))
            : allAllocations;
        if (!scoped.length) continue;

        const amount = scoped.reduce((sum, part) => sum + part.amount, 0);
        const qty = scoped.reduce((sum, part) => sum + part.qty, 0);
        const branchIds = [...new Set(scoped.map((part) => part.branchId))];
        orderCount += 1;
        orderTotal += amount;
        orderedQty += qty;

        const type = order.orderType || "—";
        const typeRow = byType.get(type) || { orderType: type, orders: 0, orderTotal: 0, orderedQty: 0 };
        typeRow.orders += 1;
        typeRow.orderTotal += amount;
        typeRow.orderedQty += qty;
        byType.set(type, typeRow);

        const month = String(order.date || "").slice(0, 7);
        if (/^\d{4}-\d{2}$/.test(month) && (!year || month.startsWith(`${year}-`))) {
            const monthRow = byMonth.get(month) || { month, orders: 0, orderTotal: 0, orderedQty: 0 };
            monthRow.orders += 1;
            monthRow.orderTotal += amount;
            monthRow.orderedQty += qty;
            byMonth.set(month, monthRow);
        }

        const id = order.customerId || "—";
        const known = nameById[id] || {};
        const named = {
            customerId: id,
            customerName: order.customerName || known.customerName || "",
        };
        if (!isOwnBranchCustomer(named)) {
            const row = byCustomer.get(id) || {
                customerId: id,
                customerName: named.customerName,
                customerStatus: order.customerStatus || known.customerStatus || "",
                orders: 0,
                orderTotal: 0,
                orderedQty: 0,
                lastOrderDate: "",
                firstOrderDate: "",
                branches: new Set(),
                orderTypes: new Set(),
            };
            if (!row.customerName && named.customerName) row.customerName = named.customerName;
            if (!row.customerStatus && (order.customerStatus || known.customerStatus)) {
                row.customerStatus = order.customerStatus || known.customerStatus;
            }
            row.orders += 1;
            row.orderTotal += amount;
            row.orderedQty += qty;
            for (const branchId of branchIds) row.branches.add(branchId);
            if (order.orderType) row.orderTypes.add(String(order.orderType).toUpperCase());
            if (order.date && (!row.lastOrderDate || order.date > row.lastOrderDate)) row.lastOrderDate = order.date;
            if (order.date && (!row.firstOrderDate || order.date < row.firstOrderDate)) row.firstOrderDate = order.date;
            byCustomer.set(id, row);
        }

        visibleOrders.push({
            ...order,
            amount,
            qty,
            branchIds,
        });
    }

    const customers = [...byCustomer.values()].map((row) => {
        const last = dayStamp(row.lastOrderDate);
        const daysSinceLastOrder = last == null || !Number.isFinite(asOfMs)
            ? null
            : Math.max(0, Math.floor((asOfMs - last) / DAY_MS));
        return {
            ...row,
            branches: [...row.branches],
            orderTypes: [...row.orderTypes],
            averageOrder: row.orders ? row.orderTotal / row.orders : 0,
            daysSinceLastOrder,
            quiet: daysSinceLastOrder != null && daysSinceLastOrder >= quietDays,
        };
    }).sort((a, b) => b.orderTotal - a.orderTotal || b.orders - a.orders);

    const monthRows = [];
    if (year) {
        for (let month = 1; month <= 12; month += 1) {
            const key = `${year}-${String(month).padStart(2, "0")}`;
            monthRows.push(byMonth.get(key) || { month: key, orders: 0, orderTotal: 0, orderedQty: 0 });
        }
    } else {
        monthRows.push(...[...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month)));
    }

    return {
        metrics: {
            orders: orderCount,
            customers: customers.filter((row) => row.customerId !== "—").length,
            orderTotal,
            orderedQty,
            quietCustomers: customers.filter((row) => row.quiet).length,
        },
        customers,
        quietCustomers: customers
            .filter((row) => row.quiet)
            .sort((a, b) => (b.daysSinceLastOrder || 0) - (a.daysSinceLastOrder || 0)),
        orderTypes: [...byType.values()].sort((a, b) => b.orderTotal - a.orderTotal),
        branches: [...byBranch.values()]
            .map((row) => ({
                branchId: row.branchId,
                orders: row.orders,
                customers: row.customers.size,
                orderTotal: row.orderTotal,
                orderedQty: row.orderedQty,
            }))
            .sort((a, b) => b.orderTotal - a.orderTotal || a.branchId.localeCompare(b.branchId)),
        months: monthRows,
        orders: visibleOrders.sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(a.orderNbr).localeCompare(String(b.orderNbr))),
    };
}

/** One array per customer so a slow connection is not repeating every field name. */
export function packCustomer(row) {
    return [
        row.customerId,
        row.customerName || "",
        row.orders || 0,
        row.orderTotal || 0,
        row.orderedQty || 0,
        row.lastOrderDate || "",
        row.daysSinceLastOrder == null ? null : row.daysSinceLastOrder,
        (row.branches || []).join(","),
        (row.orderTypes || []).join(","),
        row.salespeople || "",
        row.createdBy || "",
        row.customerStatus || "",
        row.firstOrderDate || "",
    ];
}

export function packHouse(row) {
    return [
        row.customerId,
        row.customerName || "",
        row.orders || 0,
        row.orderTotal || 0,
        row.lastOrderDate || "",
        row.salespeople || "",
        row.createdBy || "",
    ];
}

export function unpackCustomer(row) {
    if (!Array.isArray(row)) return row;
    const [
        customerId, customerName, orders, orderTotal, orderedQty, lastOrderDate,
        daysSinceLastOrder, branches, orderTypes, salespeople, createdBy, customerStatus, firstOrderDate,
    ] = row;
    return {
        customerId,
        customerName: customerName || "",
        customerStatus: customerStatus || "",
        branches: branches ? String(branches).split(",").filter(Boolean) : [],
        lastOrderDate: lastOrderDate || "",
        firstOrderDate: firstOrderDate || "",
        daysSinceLastOrder: daysSinceLastOrder == null || daysSinceLastOrder === "" ? null : Number(daysSinceLastOrder),
        orders: Number(orders) || 0,
        orderTotal: Number(orderTotal) || 0,
        orderedQty: Number(orderedQty) || 0,
        orderTypes: orderTypes ? String(orderTypes).split(",").filter(Boolean) : [],
        salespeople: salespeople || "",
        createdBy: createdBy || "",
    };
}

export function unpackHouse(row) {
    if (!Array.isArray(row)) return row;
    const [customerId, customerName, orders, orderTotal, lastOrderDate, salespeople, createdBy] = row;
    return {
        customerId,
        customerName: customerName || "",
        orders: Number(orders) || 0,
        orderTotal: Number(orderTotal) || 0,
        lastOrderDate: lastOrderDate || "",
        salespeople: salespeople || "",
        createdBy: createdBy || "",
    };
}

export function unpackBoard(data) {
    if (!data || data.customersPacked !== 1) return data;
    return {
        ...data,
        customers: (data.customers || []).map(unpackCustomer),
        houseAccounts: (data.houseAccounts || []).map(unpackHouse),
    };
}
