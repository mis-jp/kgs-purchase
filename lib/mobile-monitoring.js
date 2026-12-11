/** Compact shapes, filters, and notification rows for the customer-monitoring phone API. */

import { isOwnBranchCustomer, orderTypeKind, parseQuietDays } from "./customer-monitoring.js";

function publicCustomerName(customerId, customerName) {
    const name = customerName || "";
    return isOwnBranchCustomer({ customerId, customerName: name }) ? "" : name;
}

export const MACHINE_MODES = ["machines", "unsold", "customers", "supplies"];

export function aiSubmoduleStatus() {
    return {
        id: "ai",
        label: "AI",
        status: "waiting",
        connected: false,
        message: "This submodule is ready and waiting. It is not connected yet.",
        sections: [
            { id: "questions", label: "Questions", message: "Waiting. Ask about customers, branches, or a year once this is connected." },
            { id: "drafts", label: "Drafts", message: "Waiting. Summaries and follow-ups will be written here." },
            { id: "prompts", label: "Saved prompts", message: "Waiting. Prompts you want to reuse will be listed here." },
        ],
    };
}

export const MOBILE_SUBMODULES = [
    { id: "monitoring", label: "Customer monitoring", method: "GET", path: "/api/mobile/customer-monitoring", filters: ["year", "branch", "month", "itemClass", "orderType", "q", "quiet", "quietDays", "page", "pageSize"] },
    { id: "orders", label: "Orders", method: "GET", path: "/api/mobile/customer-monitoring/orders", filters: ["year", "branch", "month", "itemClass", "orderType", "q", "quiet", "quietDays", "page", "pageSize"] },
    { id: "customer", label: "Customer detail", method: "GET", path: "/api/mobile/customer-monitoring/customer", filters: ["id", "year", "branch", "month", "itemClass", "orderType"] },
    { id: "order", label: "Order detail", method: "GET", path: "/api/mobile/customer-monitoring/order", filters: ["nbr"] },
    { id: "machines", label: "Machines", method: "GET", path: "/api/mobile/customer-monitoring/machines", filters: ["year", "branch", "month", "itemClass", "orderType", "family", "mode", "q", "page", "pageSize"], modes: MACHINE_MODES },
    { id: "analysis", label: "Analysis", method: "GET", path: "/api/mobile/customer-monitoring/analysis", filters: ["year", "branch", "month", "itemClass", "orderType", "quietDays"] },
    { id: "ai", label: "AI", method: "GET", path: "/api/mobile/customer-monitoring/ai", filters: [], status: "waiting" },
    { id: "notifications", label: "Notifications", method: "GET", path: "/api/mobile/customer-monitoring/notifications", filters: ["year", "branch", "month", "itemClass", "orderType", "quietDays"] },
    { id: "sync", label: "Sync", method: "POST", path: "/api/mobile/customer-monitoring/sync", filters: ["year", "month"] },
];

export const WEB_SUBMODULES = [
    { id: "monitoring", label: "Customer monitoring", method: "GET", path: "/api/customer-monitoring", filters: ["year", "branch", "month", "itemClass", "orderType", "q", "quiet"] },
    { id: "lines", label: "Machine lines", method: "GET", path: "/api/customer-monitoring/lines", filters: ["year", "month", "months", "branch", "itemClass", "orderType"] },
    { id: "machines", label: "Machine catalog", method: "GET", path: "/api/customer-monitoring/machines", filters: [] },
    { id: "order", label: "Order detail", method: "GET", path: "/api/customer-monitoring/order", filters: ["nbr"] },
    { id: "analysis", label: "Analysis", method: "GET", path: "/api/customer-monitoring/analysis", filters: ["year", "branch", "month", "quietDays"] },
    { id: "ai", label: "AI", method: "GET", path: "/api/customer-monitoring/ai", filters: [], status: "waiting" },
    { id: "sync", label: "Sync", method: "POST", path: "/api/customer-monitoring/sync", filters: ["year", "month"] },
];

export function parseBranchIds(value) {
    return [...new Set(String(value || "").split(",").map((id) => id.trim().toUpperCase()).filter(Boolean))];
}

/** Empty string when omitted, `YYYY-MM` when valid, null when the value cannot be used. */
export function parseMonthFilter(value, year) {
    const text = String(value || "").trim();
    if (!text) return "";
    if (/^\d{4}-\d{2}$/.test(text)) {
        const [y, month] = text.split("-").map(Number);
        if (y !== Number(year) || month < 1 || month > 12) return null;
        return text;
    }
    if (/^\d{1,2}$/.test(text)) {
        const month = Number(text);
        if (!Number.isInteger(month) || month < 1 || month > 12) return null;
        return `${year}-${String(month).padStart(2, "0")}`;
    }
    return null;
}

export function readMonitoringFilters(searchParams, year) {
    const modeRaw = String(searchParams.get("mode") || "").trim().toLowerCase();
    return {
        year: Number(year),
        branch: parseBranchIds(searchParams.get("branch")),
        month: parseMonthFilter(searchParams.get("month"), year),
        quiet: /^(1|true|yes)$/i.test(String(searchParams.get("quiet") || "").trim()),
        quietDays: parseQuietDays(searchParams.get("quietDays")),
        q: String(searchParams.get("q") || "").trim(),
        itemClass: [...new Set(String(searchParams.get("itemClass") || "").split(",").map((item) => item.trim()).filter(Boolean))],
        orderType: [...new Set(String(searchParams.get("orderType") || "").split(",").map((item) => orderTypeKind(item)).filter(Boolean))],
        family: String(searchParams.get("family") || "").trim(),
        mode: modeRaw || "machines",
        modeInvalid: Boolean(modeRaw) && !MACHINE_MODES.includes(modeRaw),
    };
}

export function publicFilters(filters) {
    return {
        year: filters.year,
        branch: filters.branch || [],
        month: filters.month || "",
        itemClass: filters.itemClass || [],
        orderType: filters.orderType || [],
        q: filters.q || "",
        quiet: filters.quiet === true,
        quietDays: filters.quietDays || 45,
        family: filters.family || "",
        mode: filters.mode || "machines",
    };
}

export function pageSlice(list, page, pageSize) {
    const size = Math.min(50, Math.max(1, Number(pageSize) || 20));
    const current = Math.max(1, Number(page) || 1);
    const start = (current - 1) * size;
    const rows = (list || []).slice(start, start + size);
    return {
        page: current,
        pageSize: size,
        totalCount: (list || []).length,
        hasMore: start + rows.length < (list || []).length,
        rows,
    };
}

export function customerCard(row) {
    return {
        customerId: row.customerId,
        customerName: publicCustomerName(row.customerId, row.customerName),
        branches: row.branches || [],
        lastOrderDate: row.lastOrderDate || "",
        daysSinceLastOrder: row.daysSinceLastOrder,
        orders: row.orders,
        orderTotal: row.orderTotal,
        orderTypes: row.orderTypes || [],
        quiet: row.quiet === true,
        salespeople: String(row.salespeople || "").trim(),
        createdBy: String(row.createdBy || "").trim(),
    };
}

export function machineCard(row) {
    return {
        inventoryId: row.inventoryId,
        name: row.name || "",
        family: row.family || "",
        customers: row.customers,
        qty: row.qty,
        amount: row.amount,
        orders: row.orders,
        lastDate: row.lastDate || "",
        unlisted: row.unlisted === true,
    };
}

export function buyerCard(row, names = {}) {
    return {
        customerId: row.customerId,
        customerName: publicCustomerName(row.customerId, names[row.customerId]?.customerName || row.customerName || ""),
        boughtCount: row.boughtCount,
        missingCount: row.missingCount,
        qty: row.qty,
        amount: row.amount,
    };
}

export function filterCustomers(customers, filters) {
    const source = filters?.quiet ? (customers?.quiet || []) : (customers?.all || []);
    const needle = String(filters?.q || "").trim().toLowerCase();
    if (!needle) return source;
    return source.filter((row) => `${row.customerId} ${row.customerName || ""} ${row.salespeople || ""} ${row.createdBy || ""}`.toLowerCase().includes(needle));
}

export function filterOrders(orders, filters, names = {}) {
    const quietIds = filters?.quiet ? new Set(filters.quietIds || []) : null;
    const needle = String(filters?.q || "").trim().toLowerCase();
    return (orders || []).filter((row) => {
        if (quietIds && !quietIds.has(row.customerId)) return false;
        if (!needle) return true;
        const client = names[row.customerId]?.customerName || row.customerName || "";
        return `${row.orderNbr} ${row.customerId} ${client}`.toLowerCase().includes(needle);
    });
}

export function filterMachines(loaded) {
    const filters = loaded.filters || {};
    const needle = String(filters.q || "").trim().toLowerCase();
    const family = filters.family || "";
    if (filters.mode === "customers") {
        return (loaded.machines?.customers || []).filter((row) => {
            const name = loaded.names?.[row.customerId]?.customerName || "";
            if (isOwnBranchCustomer({ customerId: row.customerId, customerName: name })) return false;
            return !needle || `${row.customerId} ${name}`.toLowerCase().includes(needle);
        }).map((row) => buyerCard(row, loaded.names));
    }
    if (filters.mode === "supplies") {
        const buyers = new Set((loaded.machines?.customers || []).map((row) => row.customerId));
        return (loaded.report?.customers || [])
            .filter((row) => row.customerId && row.customerId !== "—" && !buyers.has(row.customerId))
            .filter((row) => !needle || `${row.customerId} ${row.customerName || ""}`.toLowerCase().includes(needle))
            .map((row) => customerCard(row));
    }
    const source = filters.mode === "unsold" ? loaded.machines?.unsold : loaded.machines?.machines;
    return (source || []).filter((row) => {
        if (family && row.family !== family) return false;
        if (!needle) return true;
        return `${row.inventoryId} ${row.name} ${row.family}`.toLowerCase().includes(needle);
    }).map(machineCard);
}

export function orderCard(row) {
    return {
        orderType: row.orderType,
        orderNbr: row.orderNbr,
        date: row.date,
        customerId: row.customerId,
        customerName: publicCustomerName(row.customerId, row.customerName),
        branches: row.branchIds || [],
        qty: row.qty,
        amount: row.amount,
        salesperson: String(row.salesperson || "").trim(),
        createdBy: String(row.createdBy || "").trim(),
    };
}

/**
 * Phone notifications from the saved year.
 * Quiet clients are listed individually, capped, plus one summary each for
 * missing months and machines nobody bought.
 */
export function buildMobileNotifications({
    year,
    syncedAt = "",
    coverage = [],
    report,
    unsoldMachines = 0,
    machineCount = 0,
    quietLimit = 20,
    quietDays = 45,
    now = new Date(),
}) {
    const items = [];
    const saved = new Set((coverage || []).map((row) => row.month));
    const lastMonth = Number(year) < now.getFullYear() ? 12 : now.getMonth() + 1;
    const missing = [];
    for (let month = 1; month <= lastMonth; month += 1) {
        const key = `${year}-${String(month).padStart(2, "0")}`;
        if (!saved.has(key)) missing.push(key);
    }
    if (!syncedAt) {
        items.push({
            id: `sync-${year}`,
            type: "sync",
            severity: "warning",
            title: `${year} is not saved`,
            message: "Sync this year to store the Customer Product Report, client names, and machines.",
            year: Number(year),
        });
    } else if (missing.length) {
        items.push({
            id: `months-${year}`,
            type: "sync",
            severity: "info",
            title: "Some months are not saved",
            message: missing.join(", "),
            year: Number(year),
            count: missing.length,
        });
    }
    const quiet = report?.quietCustomers || [];
    if (quiet.length) {
        items.push({
            id: `quiet-${year}`,
            type: "quiet",
            severity: "warning",
            title: "No recent order",
            message: `${quiet.length} clients have no document in the last ${quietDays} days of this view.`,
            year: Number(year),
            count: quiet.length,
        });
        for (const row of quiet.slice(0, quietLimit)) {
            items.push({
                id: `quiet-${year}-${row.customerId}`,
                type: "quiet_customer",
                severity: "warning",
                title: row.customerName || row.customerId,
                message: `Last order ${row.lastOrderDate || "unknown"}, ${row.daysSinceLastOrder ?? "—"} days ago.`,
                year: Number(year),
                customerId: row.customerId,
                daysSinceLastOrder: row.daysSinceLastOrder,
            });
        }
    }
    if (machineCount > 0) {
        items.push({
            id: `machines-${year}`,
            type: "machines",
            severity: unsoldMachines > 0 ? "info" : "info",
            title: "Machines",
            message: `${unsoldMachines} of ${machineCount} machines have no completed sale in this view.`,
            year: Number(year),
            count: unsoldMachines,
        });
    }
    return items;
}
