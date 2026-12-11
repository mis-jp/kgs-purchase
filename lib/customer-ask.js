import { customerIsQuiet } from "./customer-analysis.js";
import { isOwnBranchCustomer } from "./customer-monitoring.js";

function money(n) {
    const value = Number(n) || 0;
    return `₱${value.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function qty(n) {
    return (Number(n) || 0).toLocaleString("en-PH", { maximumFractionDigits: 0 });
}

function pct(n) {
    return `${Math.round((Number(n) || 0) * 100)}%`;
}

function customerLabel(row) {
    return row?.customerName || row?.customerId || "Customer";
}

/**
 * Answer a question from the sales already loaded for this selection.
 * Returns rows and an optional page action. It does not invent figures.
 */
export function answerCustomerQuestion(question, context = {}) {
    const text = String(question || "").trim();
    const q = text.toLowerCase();
    const customers = Array.isArray(context.customers) ? context.customers : [];
    const metrics = context.metrics || {};
    const branches = Array.isArray(context.branches) ? context.branches : [];
    const months = (Array.isArray(context.months) ? context.months : []).filter((row) => row.orders > 0);
    const analysis = context.analysis || null;
    const machines = context.machines || null;
    const year = context.year || "";
    const quietDays = Number(context.quietDays) > 0 ? Number(context.quietDays) : 45;

    if (!text) {
        return {
            title: "Ask about this selection",
            summary: `Use the ${year || "saved"} sales on this page. Ask who needs follow-up, who the largest customers are, how branches compare, which month was strongest, or which machines have not sold.`,
            rows: [],
        };
    }

    if (!customers.length && !metrics.orders) {
        return {
            title: "No saved sales in this selection",
            summary: year
                ? `Nothing is saved for ${year} with these filters. Sync the year, or clear the branch and month.`
                : "Sync a year to load completed sales orders.",
            rows: [],
        };
    }

    if (/follow|quiet|no recent|45 day|have not ordered|haven't ordered|inactive/.test(q)) {
        const quiet = customers
            .filter((row) => customerIsQuiet(row, quietDays))
            .sort((a, b) => (b.daysSinceLastOrder || 0) - (a.daysSinceLastOrder || 0));
        return {
            title: "Follow-up",
            summary: `${qty(quiet.length)} of ${qty(metrics.customers || customers.length)} customers have no completed order in the last ${quietDays} days of this view.`,
            rows: quiet.slice(0, 6).map((row) => ({
                id: row.customerId,
                label: customerLabel(row),
                detail: `${row.customerId} · ${row.daysSinceLastOrder ?? "—"} days · last ${row.lastOrderDate || "unknown"}`,
            })),
            action: { tab: "customers", segment: "followup", label: "Show the follow-up list" },
        };
    }

    if (/repeat|came back|more than once/.test(q)) {
        const repeat = customers.filter((row) => row.orders >= 2);
        const share = analysis ? pct(analysis.repeatShare) : "";
        return {
            title: "Repeat customers",
            summary: share
                ? `${qty(repeat.length)} customers ordered more than once. They account for ${share} of sales.`
                : `${qty(repeat.length)} customers ordered more than once.`,
            rows: repeat.slice(0, 6).map((row) => ({
                id: row.customerId,
                label: customerLabel(row),
                detail: `${qty(row.orders)} orders · ${money(row.orderTotal)}`,
            })),
            action: { tab: "customers", segment: "repeat", label: "Show repeat customers" },
        };
    }

    if (/largest|top customer|biggest|who bought the most|concentration/.test(q)) {
        const outside = customers.filter((row) => row.customerId && !isOwnBranchCustomer(row));
        const top = outside.slice(0, 5);
        const outsideTotal = outside.reduce((sum, row) => sum + (Number(row.orderTotal) || 0), 0);
        const share = outsideTotal
            ? top.reduce((sum, row) => sum + (Number(row.orderTotal) || 0), 0) / outsideTotal
            : 0;
        return {
            title: "Largest customers",
            summary: top.length
                ? `These are the largest customers after our own companies are left out. They hold ${pct(share)} of customer sales.`
                : "No customers in this selection. The largest names on file are our own companies.",
            rows: top.map((row) => ({
                id: row.customerId,
                label: customerLabel(row),
                detail: `${money(row.orderTotal)} · ${qty(row.orders)} orders`,
            })),
            action: { tab: "analysis", analysisPage: "rankings", label: "Open customers and selling branches" },
        };
    }

    if (/branch/.test(q)) {
        const ranked = [...branches].sort((a, b) => (b.orderTotal || 0) - (a.orderTotal || 0));
        return {
            title: "Branches",
            summary: "A selling branch is the branch on the invoice. These amounts split completed sales by who sold them. They already include customer sales and our companies, so they are not added on top of either figure.",
            rows: ranked.slice(0, 8).map((row) => ({
                label: row.branchId,
                detail: `${money(row.orderTotal)} · ${qty(row.customers)} customers · ${qty(row.orders)} orders`,
            })),
        };
    }

    if (/month|strongest|slowest|quietest month|best month/.test(q)) {
        const ranked = [...months].sort((a, b) => (b.orderTotal || 0) - (a.orderTotal || 0));
        const best = ranked[0];
        const slow = ranked.length > 1 ? ranked[ranked.length - 1] : null;
        return {
            title: "Months",
            summary: best
                ? `${best.month} is the strongest${slow ? `, and ${slow.month} is the quietest month that still has sales` : ""}.`
                : "No month in this selection has a completed order.",
            rows: ranked.slice(0, 6).map((row) => ({
                label: row.month,
                detail: `${money(row.orderTotal)} · ${qty(row.orders)} orders`,
            })),
            action: { tab: "analysis", analysisPage: "months", label: "Open months" },
        };
    }

    if (/not sold|nobody bought|unsold|not purchased|haven't bought|have not bought/.test(q)) {
        const unsold = machines?.metrics?.unsold ?? machines?.unsold?.length;
        const total = machines?.metrics?.machines;
        return {
            title: "Machines not sold",
            summary: total != null
                ? `${qty(unsold || 0)} of ${qty(total)} machines on the equipment list have no completed sale in this selection.`
                : "Open Machines to compare the equipment list with completed sales.",
            rows: (machines?.unsold || []).slice(0, 6).map((row) => ({
                label: row.name || row.inventoryId,
                detail: row.family || "Machine",
            })),
            action: { tab: "machines", machineMode: "unsold", label: "Show machines not sold" },
        };
    }

    if (/supplies only|only bought supplies|no machine/.test(q)) {
        const count = analysis?.suppliesOnly;
        return {
            title: "Supplies only",
            summary: count != null
                ? `${qty(count)} customers ordered in this selection and did not buy a machine.`
                : "Open Machines, then Supplies only, once machine sales have loaded.",
            rows: [],
            action: { tab: "machines", machineMode: "supplies", label: "Show supplies-only customers" },
        };
    }

    if (/total|how many|summary|overview|sales amount/.test(q)) {
        return {
            title: `${year || "This selection"}`,
            summary: `${qty(metrics.orders)} completed orders · ${qty(metrics.customers)} customers · ${money(metrics.orderTotal)} · ${qty(metrics.quietCustomers)} need follow-up.`,
            rows: [],
            action: { tab: "summary", label: "Open the summary" },
        };
    }

    const matches = customers.filter((row) => `${row.customerId} ${row.customerName || ""}`.toLowerCase().includes(q));
    if (matches.length) {
        return {
            title: matches.length === 1 ? customerLabel(matches[0]) : `${qty(matches.length)} customers`,
            summary: matches.length === 1
                ? `${matches[0].customerId} · ${qty(matches[0].orders)} orders · ${money(matches[0].orderTotal)} · last ${matches[0].lastOrderDate || "unknown"}.`
                : `Names and customer ids containing “${text}”.`,
            rows: matches.slice(0, 6).map((row) => ({
                id: row.customerId,
                label: customerLabel(row),
                detail: `${row.customerId} · ${money(row.orderTotal)} · ${qty(row.orders)} orders`,
            })),
            action: { tab: "customers", query: text, segment: "all", label: "Show these customers" },
        };
    }

    return {
        title: "No match in this selection",
        summary: "Ask about follow-up, largest customers, branches, months, repeat buyers, or machines. Or type a customer name.",
        rows: [],
    };
}
