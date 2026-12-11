import { isOwnBranchCustomer, orderTypeLabel } from "./customer-monitoring.js";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_MS = 24 * 60 * 60 * 1000;

function peso(n) {
    const value = Number(n) || 0;
    return `₱${value.toLocaleString("en-PH", { maximumFractionDigits: 0 })}`;
}

function qty(n) {
    return (Number(n) || 0).toLocaleString("en-PH", { maximumFractionDigits: 0 });
}

function pct(n) {
    const value = (Number(n) || 0) * 100;
    if (value > 0 && value < 1) return "under 1%";
    return `${Math.round(value)}%`;
}

function proseDate(value) {
    const text = String(value || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return "";
    const [year, month, day] = text.split("-");
    return `${Number(day)} ${MONTHS[Number(month) - 1]} ${year}`;
}

function monthName(key) {
    const month = Number(String(key || "").slice(5, 7));
    const year = String(key || "").slice(0, 4);
    const name = MONTHS[month - 1];
    return name && year ? `${name} ${year}` : (key || "");
}

function shortMonth(key) {
    const month = Number(String(key || "").slice(5, 7));
    return MONTHS[month - 1] || key || "";
}

function daysBetween(start, end) {
    const a = Date.parse(`${String(start || "").slice(0, 10)}T00:00:00Z`);
    const b = Date.parse(`${String(end || "").slice(0, 10)}T00:00:00Z`);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    return Math.max(0, Math.round((b - a) / DAY_MS));
}

function sumAmount(rows) {
    return (rows || []).reduce((sum, row) => sum + (Number(row.orderTotal) || 0), 0);
}

/** Quiet when the last order is at least `quietDays` before the end of the view. */
export function customerIsQuiet(row, quietDays = 45) {
    const limit = Number(quietDays) > 0 ? Number(quietDays) : 45;
    const raw = row?.daysSinceLastOrder;
    if (raw == null || raw === "") return limit === 45 && Boolean(row?.quiet);
    const days = Number(raw);
    if (!Number.isFinite(days)) return limit === 45 && Boolean(row?.quiet);
    return days >= limit;
}

function spanLabel(rows) {
    if (!rows?.length) return "";
    const first = shortMonth(rows[0].month);
    const last = shortMonth(rows[rows.length - 1].month);
    return first === last ? first : `${first}–${last}`;
}

function whole(n) {
    return Math.round(Number(n) || 0);
}

function pesoFromWhole(n) {
    return `₱${Number(n).toLocaleString("en-PH", { maximumFractionDigits: 0 })}`;
}

function pesoExact(n) {
    const value = Number(n) || 0;
    return `₱${value.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function paceOf(active) {
    if (!active || active.length < 2) return null;
    const earlyRows = active.length >= 6 ? active.slice(-6, -3) : active.slice(0, Math.floor(active.length / 2));
    const lateRows = active.length >= 6 ? active.slice(-3) : active.slice(Math.floor(active.length / 2));
    const early = sumAmount(earlyRows);
    const late = sumAmount(lateRows);
    let pace = "steady";
    if (early <= 0 && late > 0) pace = "rising";
    else if (late >= early * 1.15) pace = "rising";
    else if (late <= early * 0.85) pace = "slowing";
    return { pace, early, late, earlyLabel: spanLabel(earlyRows), lateLabel: spanLabel(lateRows) };
}

function paceWord(pace) {
    if (!pace?.pace) return "";
    return pace.pace[0].toUpperCase() + pace.pace.slice(1);
}

function paceChange(pace) {
    if (!pace || pace.early <= 0) return "";
    const delta = (pace.late - pace.early) / pace.early;
    if (Math.abs(delta) < 0.005) return "";
    return `${pct(Math.abs(delta))} ${delta < 0 ? "lower" : "higher"}`;
}

/** The two windows, the pesos, the percent, and the 15% rule that produced the word. */
function paceFact(pace) {
    if (!pace) return "";
    const change = pace.early <= 0
        ? `${pace.earlyLabel} has no sales`
        : (paceChange(pace) || "within 15%");
    return `${paceWord(pace)} · ${pace.lateLabel} ${peso(pace.late)} vs ${pace.earlyLabel} ${peso(pace.early)} · ${change}`;
}

function paceRule(pace) {
    if (!pace) return "";
    if (pace.pace === "rising" && pace.early <= 0) return "Rising means the later window has sales and the earlier window has none.";
    if (pace.pace === "slowing") return "Slowing means the later window is at least 15% below the earlier one.";
    if (pace.pace === "rising") return "Rising means the later window is at least 15% above the earlier one.";
    return "Steady means the later window stays within 15% of the earlier one.";
}

function paceWindows(active) {
    if (!active || active.length < 2) return "";
    if (active.length >= 6) return "The later window is the last three months with sales. The earlier window is the three months with sales before those.";
    return "The later window is the second half of the months with sales. The earlier window is the first half.";
}

function paceSentence(pace, active, subject) {
    if (!pace) return "";
    let compared;
    if (pace.early <= 0 && pace.late > 0) {
        compared = `${pace.lateLabel} is ${peso(pace.late)}. ${pace.earlyLabel} has no sales.`;
    } else if (!paceChange(pace)) {
        compared = `${pace.lateLabel} is ${peso(pace.late)}. ${pace.earlyLabel} is ${peso(pace.early)}. The two windows stay within 15% of each other.`;
    } else {
        compared = `${pace.lateLabel} is ${peso(pace.late)}. ${pace.earlyLabel} is ${peso(pace.early)}. ${pace.lateLabel} is ${paceChange(pace)} than ${pace.earlyLabel}.`;
    }
    return `${paceWindows(active)} ${compared} ${paceRule(pace)} That is why ${subject} is ${pace.pace}.`;
}

function listNames(rows, nameOf, limit = 3) {
    const names = (rows || []).map(nameOf).filter(Boolean).slice(0, limit);
    if (names.length <= 1) return names[0] || "";
    return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function namedList(rows, nameOf, limit = 8) {
    const names = (rows || []).map(nameOf).filter(Boolean);
    if (!names.length) return "";
    if (names.length <= limit) return listNames(names, (name) => name, names.length);
    return `${names.slice(0, limit).join(", ")}, and ${names.length - limit} more`;
}

/** Monitoring totals turned into a short analysis of the saved year. */
export function buildCustomerAnalysis(report, machines, options = {}) {
    const customers = report?.customers || [];
    const quietDays = Number(options.quietDays) > 0 ? Number(options.quietDays) : 45;
    const outside = customers.filter((row) => row.customerId && row.customerId !== "—" && !isOwnBranchCustomer(row));
    const outsideTotal = outside.reduce((sum, row) => sum + (Number(row.orderTotal) || 0), 0);
    const outsideOrders = outside.reduce((sum, row) => sum + (Number(row.orders) || 0), 0);
    const repeat = outside.filter((row) => row.orders >= 2);
    const once = outside.filter((row) => row.orders === 1);
    const repeatAmount = repeat.reduce((sum, row) => sum + (Number(row.orderTotal) || 0), 0);
    const quietRows = outside.filter((row) => customerIsQuiet(row, quietDays));
    const top = outside.slice(0, 8).map((row) => ({
        customerId: row.customerId,
        customerName: row.customerName || "",
        orders: row.orders,
        orderTotal: row.orderTotal,
        share: outsideTotal ? row.orderTotal / outsideTotal : 0,
    }));
    const activeMonths = (report?.months || [])
        .filter((row) => row.orders > 0)
        .sort((a, b) => String(a.month).localeCompare(String(b.month)));
    const pace = paceOf(activeMonths);
    const byAmount = [...activeMonths].sort((a, b) => b.orderTotal - a.orderTotal);
    const buyerIds = new Set((machines?.customers || []).map((row) => row.customerId));
    const suppliesOnly = outside.filter((row) => row.customerId && !buyerIds.has(row.customerId)).length;
    return {
        averageOrder: outsideOrders ? outsideTotal / outsideOrders : 0,
        repeatCustomers: repeat.length,
        oneTimeCustomers: once.length,
        repeatShare: outsideTotal ? repeatAmount / outsideTotal : 0,
        quietDays,
        topCustomers: top,
        topShare: top.reduce((sum, row) => sum + row.share, 0),
        houseCustomers: customers.filter((row) => isOwnBranchCustomer(row)).length,
        outsideSales: outsideTotal,
        bestMonth: byAmount[0] || null,
        slowMonth: byAmount.length > 1 ? byAmount[byAmount.length - 1] : null,
        quietCustomers: quietRows.length,
        quietShare: outside.length ? quietRows.length / outside.length : 0,
        branches: (report?.branches || []).slice(0, 6),
        families: (machines?.families || []).slice(0, 8),
        machinesSold: machines?.metrics?.sold || 0,
        machinesUnsold: machines?.metrics?.unsold || 0,
        machineCount: machines?.metrics?.machines || 0,
        suppliesOnly,
        paceChart: pace ? {
            pace: pace.pace,
            early: pace.early,
            late: pace.late,
            earlyLabel: pace.earlyLabel,
            lateLabel: pace.lateLabel,
        } : null,
    };
}

function fillMonths(year, rows) {
    const byKey = new Map((rows || []).map((row) => [String(row.month), row]));
    if (!year) {
        return (rows || []).map((row) => ({
            month: String(row.month),
            orders: Number(row.orders) || 0,
            orderTotal: Number(row.orderTotal) || 0,
        }));
    }
    const filled = [];
    for (let month = 1; month <= 12; month += 1) {
        const key = `${year}-${String(month).padStart(2, "0")}`;
        const row = byKey.get(key);
        filled.push({
            month: key,
            orders: Number(row?.orders) || 0,
            orderTotal: Number(row?.orderTotal) || 0,
        });
    }
    return filled;
}

/**
 * One customer's saved orders, account record, and item lines, written as an analysis.
 * Months and lines stay empty until that customer's detail has loaded.
 * A supply gap is included only when the caller has already matched this customer.
 */
export function buildCustomerProfile({
    customer,
    record = null,
    months = null,
    branches = [],
    lines = null,
    lineMonths = null,
    book = {},
    gap = undefined,
    year = null,
    quietDays = 45,
} = {}) {
    if (!customer?.customerId) return null;
    const name = customer.customerName || customer.customerId;
    const orders = Number(customer.orders) || 0;
    const total = Number(customer.orderTotal) || 0;
    const average = orders ? total / orders : 0;
    const bookCustomers = Number(book.customers) || 0;
    const bookTotal = Number(book.orderTotal) || 0;
    const bookAverage = Number(book.averageOrder) || 0;
    const rank = Number(book.rank) || 0;
    const share = bookTotal > 0 ? total / bookTotal : 0;
    const first = String(customer.firstOrderDate || "").slice(0, 10);
    const last = String(customer.lastOrderDate || "").slice(0, 10);
    const span = daysBetween(first, last);
    const cadence = orders > 1 && span != null ? span / (orders - 1) : null;
    const monthsLoaded = Array.isArray(months);
    const active = monthsLoaded
        ? [...months].filter((row) => Number(row.orders) > 0).sort((a, b) => String(a.month).localeCompare(String(b.month)))
        : [];
    const pace = monthsLoaded ? paceOf(active) : null;
    const best = active.length
        ? [...active].sort((a, b) => (Number(b.orderTotal) || 0) - (Number(a.orderTotal) || 0))[0]
        : null;
    const largest = Number(customer.largestOrder) || 0;
    const largestShare = total > 0 && largest > 0 ? largest / total : 0;
    const branchRows = [...(branches || [])]
        .map((row) => ({
            branchId: row.branchId,
            branchName: row.branchName || "",
            orders: Number(row.orders) || 0,
            orderTotal: Number(row.orderTotal) || 0,
        }))
        .filter((row) => row.branchId)
        .sort((a, b) => b.orderTotal - a.orderTotal || a.branchId.localeCompare(b.branchId));
    const branchIds = branchRows.length
        ? branchRows.map((row) => row.branchId)
        : (customer.branches || []).filter(Boolean);
    const linesLoaded = Array.isArray(lines);
    const savedLines = linesLoaded ? lines : [];
    const savedLineMonths = Array.isArray(lineMonths) ? lineMonths.filter(Boolean) : [];
    const status = record?.customerStatus || customer.customerStatus || "";
    const customerClass = record?.customerClass || "";
    const email = String(record?.email || "").trim();
    const phone = String(record?.phone || "").trim();

    const rankText = rank === 1
        ? "the largest customer in this selection"
        : rank > 0 && bookCustomers
            ? `number ${qty(rank)} of ${qty(bookCustomers)} customers in this selection`
            : "a customer in this selection";
    const when = first && last && first !== last
        ? `from ${proseDate(first)} to ${proseDate(last)}`
        : proseDate(last || first)
            ? `on ${proseDate(last || first)}`
            : "in this selection";
    const shareText = bookTotal > 0 && total > 0 ? ` That is ${pct(share)} of customer sales.` : "";
    let ticketText = "";
    if (bookAverage > 0 && average > 0) {
        const ratio = average / bookAverage;
        if (ratio >= 1.1) ticketText = ` That average is above the ${peso(bookAverage)} average order in this selection.`;
        else if (ratio <= 0.9) ticketText = ` That average is below the ${peso(bookAverage)} average order in this selection.`;
        else ticketText = ` That average is close to the ${peso(bookAverage)} average order in this selection.`;
    }
    const standing = `${name} is ${rankText}, with ${qty(orders)} completed ${orders === 1 ? "order" : "orders"} ${when}, totaling ${peso(total)}.${shareText} The average order is ${peso(average)}.${ticketText}`;

    let rhythm = "";
    if (orders <= 1) {
        rhythm = "This is a single completed order.";
    } else if (cadence != null && cadence < 1) {
        const across = active.length ? `, across ${qty(active.length)} months` : "";
        rhythm = `Several orders land on the same days${across}.`;
    } else if (cadence != null) {
        const across = active.length
            ? `, across ${qty(active.length)} months`
            : span != null ? `, across ${qty(span)} days` : "";
        rhythm = `They order about every ${qty(Math.round(cadence))} days${across}.`;
    }
    if (pace) {
        rhythm += ` ${paceSentence(pace, active, "spending")}`;
    } else if (!monthsLoaded && orders > 1) {
        rhythm += " The month-by-month reading is still loading.";
    }
    const followDays = Number(quietDays) > 0 ? Number(quietDays) : 45;
    const quiet = customerIsQuiet(customer, followDays);
    if (customer.daysSinceLastOrder != null && last) {
        const windowText = quiet
            ? `That is past the ${followDays}-day follow-up line.`
            : `That is inside the ${followDays}-day follow-up window.`;
        rhythm += ` The last order is ${proseDate(last)}, ${qty(customer.daysSinceLastOrder)} days before the end of this view. ${windowText}`;
    }
    if (best && active.length > 1) {
        rhythm += ` ${monthName(best.month)} is their strongest month, at ${peso(best.orderTotal)}.`;
    }

    let where = "";
    if (branchRows.length === 1) {
        where = total > 0
            ? `All ${peso(branchRows[0].orderTotal)} is on selling branch ${branchRows[0].branchId}. A selling branch is the branch on the invoice.`
            : `The ${orders === 1 ? "order is" : "orders are"} on selling branch ${branchRows[0].branchId}.`;
    } else if (branchRows.length > 1 && total > 0) {
        const lead = branchRows[0];
        const leadShare = total > 0 ? lead.orderTotal / total : 0;
        const rest = branchRows.slice(1, 4).map((row) => `${row.branchId} ${peso(row.orderTotal)}`).join(", ");
        where = `Selling branch ${lead.branchId} holds ${pct(leadShare)} of their sales (${peso(lead.orderTotal)}). The rest is ${rest}.`;
    } else if (branchIds.length === 1) {
        where = `The orders are on selling branch ${branchIds[0]}.`;
    } else if (branchIds.length > 1) {
        where = `The orders are on selling branches ${listNames(branchIds, (id) => id, 4)}.`;
    }
    if (orders > 1 && largestShare >= 0.5) {
        where += ` The largest order is ${peso(largest)}, ${pct(largestShare)} of their total, so one order carries the account.`;
    } else if (orders > 1 && largest > 0 && largestShare > 0 && largestShare < 0.25) {
        where += ` The largest order is ${peso(largest)}, ${pct(largestShare)} of their total, so the spending is spread across orders.`;
    }

    const contact = email && phone
        ? `Email ${email}. Phone ${phone}.`
        : email
            ? `Email ${email}. No phone is saved.`
            : phone
                ? `Phone ${phone}. No email is saved.`
                : record
                    ? "No email or phone is saved on the customer record."
                    : "The customer record is still loading.";
    const accountBits = [
        status ? `Status ${status}` : "",
        customerClass ? `class ${customerClass}` : "",
    ].filter(Boolean);
    const account = `${accountBits.length ? `${accountBits.join(", ")}. ` : ""}${contact}`;

    let products = "";
    if (!linesLoaded || lineMonths == null) {
        products = "Item lines for this customer are still loading.";
    } else if (!savedLineMonths.length && !savedLines.length) {
        products = "Item lines are not saved for these orders, so this reading cannot say which machines, ink, or parts they bought.";
    } else {
        const covered = savedLineMonths.map(monthName).filter(Boolean);
        const partial = active.length > savedLineMonths.length;
        const coverage = partial
            ? `Item lines are saved for ${listNames(covered, (item) => item, 4)} only, so the product notes are ${covered.length === 1 ? "that month" : "those months"} and not the whole selection.`
            : "Item lines are saved for the months in this selection.";
        const top = [...savedLines]
            .sort((a, b) => (Number(b.amount) || 0) - (Number(a.amount) || 0))
            .slice(0, 3)
            .map((row) => `${row.description || row.inventoryId} (${peso(row.amount)})`);
        const bought = top.length ? ` The largest saved lines are ${listNames(top, (item) => item, 3)}.` : "";
        const machines = gap?.machines || [];
        const missing = gap?.missing || [];
        let equipment = "";
        if (gap === false) {
            equipment = "";
        } else if (gap === undefined) {
            equipment = " The machine and supply check is still loading.";
        } else if (machines.length) {
            const machineNames = listNames(machines, (row) => row.name || row.inventoryId, 3);
            equipment = ` Machines on those lines: ${machineNames}.`;
            if (missing.length) {
                equipment += ` Nothing in the saved lines covers ${listNames(missing, (row) => row.label, 4)}, which ${machines.length === 1 ? "that machine" : "those machines"} would normally pull.`;
            } else {
                equipment += " The supplies that go with those machines also show up in the saved lines.";
            }
        } else {
            equipment = " No machine is on the saved lines, so there is no ink, parts, or media gap to score from equipment.";
        }
        products = `${coverage}${bought}${equipment}`;
    }

    const facts = [
        ["Rank", rank > 0 && bookCustomers ? `${qty(rank)} of ${qty(bookCustomers)}` : "—"],
        ["Sales", peso(total)],
        ["Orders", qty(orders)],
        ["Average order", peso(average)],
        ["Share", bookTotal > 0 ? pct(share) : "—"],
        ["Cadence", cadence == null ? (orders === 1 ? "One order" : "—") : cadence < 1 ? "Same days" : `Every ${qty(Math.round(cadence))} days`],
        ["Pace", pace ? paceFact(pace) : monthsLoaded ? "One month" : "—"],
        ["Follow-up", quiet ? `${qty(customer.daysSinceLastOrder)} days` : customer.daysSinceLastOrder != null ? `Inside ${followDays} days` : "—"],
        ["Best month", best ? `${shortMonth(best.month)} ${peso(best.orderTotal)}` : "—"],
        ["Selling branches", branchRows.length ? branchRows.slice(0, 4).map((row) => row.branchName || row.branchId).join(", ") : branchIds.slice(0, 4).join(", ") || "—"],
        ["Documents", Array.isArray(customer.orderTypes) && customer.orderTypes.length ? customer.orderTypes.map(orderTypeLabel).join(", ") : "—"],
        ["Record", customer.recordSource === "SO" ? "SO · Sales orders" : customer.recordSource === "CM" ? "CM · Customer Product Report" : "—"],
        ["Salesperson", customer.salespeople || (customer.recordSource === "SO" ? "Not on sales orders" : record ? "None on the report" : "—")],
        ["Created by", customer.createdBy || (customer.recordSource === "SO" ? "Not on sales orders" : record ? "None on the report" : "—")],
        ["Account", [status, customerClass].filter(Boolean).join(" · ") || "—"],
        ["Email", email || (record ? "None saved" : "—")],
        ["Phone", phone || (record ? "None saved" : "—")],
    ].map(([label, value]) => ({ label, value }));
    const branchSales = branchRows.reduce((sum, row) => sum + row.orderTotal, 0);

    return {
        customerId: customer.customerId,
        customerName: name,
        paragraphs: [standing, rhythm.trim(), where.trim(), account, products].filter(Boolean),
        facts,
        months: fillMonths(year, active),
        pace: pace?.pace || (monthsLoaded && active.length < 2 ? "single" : ""),
        lines: savedLines.slice(0, 8),
        missing: (gap?.missing || []).map((row) => ({ id: row.id, label: row.label, kind: row.kind })),
        quiet,
        branches: branchRows.map((row) => ({
            ...row,
            share: branchSales ? row.orderTotal / branchSales : 0,
        })),
    };
}

/**
 * The selection a head or an admin reads before opening one customer:
 * customer sales versus our own companies, the selling-branch split of
 * the same invoices, concentration, pace, and the quiet accounts.
 */
export function buildBookBrief({
    customers = [],
    houseAccounts = [],
    months = [],
    branches = [],
    year = null,
    asOf = "",
    coverage = null,
    monthKeys = [],
    quietDays = 45,
} = {}, machines) {
    const outside = (customers || []).filter((row) => row?.customerId && row.customerId !== "—" && !isOwnBranchCustomer(row));
    const house = (houseAccounts || []).filter((row) => row?.customerId);
    const outsideSales = sumAmount(outside);
    const houseSales = sumAmount(house);
    const outsideOrders = outside.reduce((sum, row) => sum + (Number(row.orders) || 0), 0);
    const houseOrders = house.reduce((sum, row) => sum + (Number(row.orders) || 0), 0);
    const orders = outsideOrders + houseOrders;
    const repeat = outside.filter((row) => (Number(row.orders) || 0) >= 2);
    const once = outside.filter((row) => (Number(row.orders) || 0) === 1);
    const repeatSales = sumAmount(repeat);
    const oneTimeSales = sumAmount(once);
    const quiet = outside.filter((row) => customerIsQuiet(row, quietDays));
    const quietSales = sumAmount(quiet);
    const repeatQuiet = quiet.filter((row) => (Number(row.orders) || 0) >= 2);
    const repeatQuietSales = sumAmount(repeatQuiet);
    const units = outside.reduce((sum, row) => sum + (Number(row.orderedQty) || 0), 0);
    const top = [...outside]
        .sort((a, b) => (Number(b.orderTotal) || 0) - (Number(a.orderTotal) || 0))
        .slice(0, 8);
    const topSales = sumAmount(top);
    const active = (months || [])
        .filter((row) => Number(row.orders) > 0)
        .sort((a, b) => String(a.month).localeCompare(String(b.month)));
    const pace = paceOf(active);
    const byAmount = [...active].sort((a, b) => (Number(b.orderTotal) || 0) - (Number(a.orderTotal) || 0));
    const best = byAmount[0] || null;
    const slow = byAmount.length > 1 ? byAmount[byAmount.length - 1] : null;
    const branchRows = (branches || [])
        .map((row) => ({
            branchId: String(row.branchId || "UNASSIGNED").trim().toUpperCase() || "UNASSIGNED",
            orders: Number(row.orders) || 0,
            customers: Number(row.customers) || 0,
            orderTotal: Number(row.orderTotal) || 0,
        }))
        .filter((row) => row.orderTotal > 0 || row.orders > 0)
        .sort((a, b) => b.orderTotal - a.orderTotal || a.branchId.localeCompare(b.branchId));
    const branchSales = sumAmount(branchRows);
    const branchList = branchRows.map((row) => ({
        ...row,
        share: branchSales ? row.orderTotal / branchSales : 0,
    }));
    const quietLeaders = [...quiet]
        .sort((a, b) => {
            const aRepeat = (Number(a.orders) || 0) >= 2 ? 1 : 0;
            const bRepeat = (Number(b.orders) || 0) >= 2 ? 1 : 0;
            return bRepeat - aRepeat
                || (Number(b.orderTotal) || 0) - (Number(a.orderTotal) || 0)
                || (Number(b.daysSinceLastOrder) || 0) - (Number(a.daysSinceLastOrder) || 0);
        })
        .slice(0, 8)
        .map((row) => ({
            customerId: row.customerId,
            customerName: row.customerName || "",
            orders: Number(row.orders) || 0,
            orderTotal: Number(row.orderTotal) || 0,
            daysSinceLastOrder: row.daysSinceLastOrder,
            salespeople: String(row.salespeople || "").trim(),
            createdBy: String(row.createdBy || "").trim(),
        }));
    const companies = [...house]
        .map((row) => ({
            customerId: row.customerId,
            customerName: row.customerName || row.customerId,
            orders: Number(row.orders) || 0,
            orderTotal: Number(row.orderTotal) || 0,
            salespeople: String(row.salespeople || "").trim(),
            createdBy: String(row.createdBy || "").trim(),
        }))
        .sort((a, b) => b.orderTotal - a.orderTotal || a.customerName.localeCompare(b.customerName));
    const companyNames = namedList(companies, (row) => row.customerName || row.customerId, 8);
    const branchIds = branchList.map((row) => row.branchId);
    const branchNames = branchIds.length <= 12
        ? branchIds.join(", ")
        : `${branchIds.slice(0, 12).join(", ")}, and ${branchIds.length - 12} more`;

    const completedRaw = outsideSales + houseSales;
    const branchGap = completedRaw - branchSales;
    const branchesMatch = Math.abs(branchGap) < 0.005;
    const addsUp = `${pesoExact(outsideSales)} + ${pesoExact(houseSales)} = ${pesoExact(completedRaw)}`;
    const branchCheck = !branchList.length
        ? "None in view"
        : branchesMatch
            ? `${pesoExact(branchSales)} · same completed sales`
            : `${pesoExact(branchSales)} · ${pesoExact(Math.abs(branchGap))} ${branchGap > 0 ? "short" : "above"}`;

    const book = outside.length
        ? `${qty(outside.length)} ${outside.length === 1 ? "customer" : "customers"} placed ${qty(outsideOrders)} completed ${outsideOrders === 1 ? "order" : "orders"}, totaling ${peso(outsideSales)}.`
        : "No customer has a completed order in this selection.";
    const internal = !house.length
        ? " Our own companies do not appear in this selection."
        : outside.length
            ? ` ${peso(houseSales)} more, across ${qty(houseOrders)} ${houseOrders === 1 ? "order" : "orders"}, is billed to our own companies: ${companyNames}. Those stay in completed sales and stay out of the customer ranking.`
            : ` ${peso(houseSales)}, across ${qty(houseOrders)} ${houseOrders === 1 ? "order" : "orders"}, is billed to our own companies: ${companyNames}. Those stay in completed sales and stay out of the customer ranking.`;
    const standing = `${book}${internal}`;
    let reconcile = `Completed sales are ${pesoExact(completedRaw)}. Customer sales are ${pesoExact(outsideSales)}. Our companies are ${pesoExact(houseSales)}. ${addsUp}. Customer sales are invoices to customers. Our companies are invoices billed to our own companies. Those two parts are the whole completed sales.`;
    if (!branchList.length) {
        reconcile += " No selling branch is on the invoices in this selection.";
    } else if (branchesMatch) {
        reconcile += ` Selling branches add to ${pesoExact(branchSales)}, the same completed sales. The selling branches are ${branchNames}.`;
    } else {
        reconcile += ` Selling branches add to ${pesoExact(branchSales)}, which is ${pesoExact(Math.abs(branchGap))} ${branchGap > 0 ? "short of" : "above"} completed sales. The selling branches are ${branchNames}.`;
    }
    reconcile += " A selling branch is the branch on the invoice, such as BCD or MNL. It is not one of our companies. Its amount includes customer sales and our companies together, so it is not added to either of those figures.";

    let mix = "";
    if (outside.length) {
        const average = outsideOrders ? outsideSales / outsideOrders : 0;
        const repeatVerb = repeat.length === 1 ? "holds" : "hold";
        mix = `The average customer order is ${peso(average)}. ${qty(repeat.length)} ${repeat.length === 1 ? "customer ordered" : "customers ordered"} more than once and ${repeatVerb} ${pct(outsideSales ? repeatSales / outsideSales : 0)} of customer sales. ${qty(once.length)} ordered once.`;
        if (top.length && outsideSales > 0) {
            mix += ` The ${qty(top.length)} largest hold ${pct(topSales / outsideSales)} of customer sales.`;
        }
    }

    let rhythm = "";
    if (pace) {
        rhythm = paceSentence(pace, active, "this selection");
    } else if (active.length === 1) {
        rhythm = `Completed orders in this selection fall in ${monthName(active[0].month)} only. One month has no earlier window, so pace is not called rising, steady, or slowing.`;
    }
    if (best) {
        rhythm += `${rhythm ? " " : ""}${monthName(best.month)} is the strongest month, at ${peso(best.orderTotal)}.`;
        if (slow) rhythm += ` ${monthName(slow.month)} is the quietest month that still has sales.`;
    }
    if (branchList.length) {
        const lead = branchList[0];
        const shareBase = branchesMatch ? "completed sales" : "selling-branch totals";
        rhythm += `${rhythm ? " " : ""}${lead.branchId} is the leading selling branch, with ${pct(lead.share)} of ${shareBase} (${peso(lead.orderTotal)}). That amount is invoices written by ${lead.branchId}. It counts customer sales and our companies together.`;
        if (branchList.length > 1) {
            rhythm += ` ${qty(branchList.length)} selling branches have sales.`;
        }
    }

    const followLimit = Number(quietDays) > 0 ? Number(quietDays) : 45;
    let follow = "";
    if (outside.length) {
        const quietAmount = `${peso(quietSales)}, ${pct(outsideSales ? quietSales / outsideSales : 0)} of customer sales`;
        follow = !quiet.length
            ? `Every customer in this selection ordered inside the last ${followLimit} days.`
            : quiet.length === 1
                ? `1 customer has no completed order in the last ${followLimit} days of this view. That account already accounts for ${quietAmount}.`
                : `${qty(quiet.length)} customers have no completed order in the last ${followLimit} days of this view. They already account for ${quietAmount}.`;
        if (repeatQuiet.length) {
            follow += ` ${qty(repeatQuiet.length)} of them ordered more than once before they stopped, worth ${peso(repeatQuietSales)}.`;
        }
        if (quietLeaders.length) {
            const names = listNames(quietLeaders, (row) => row.customerName || row.customerId, 3);
            follow += ` The largest of those accounts ${quietLeaders.length === 1 ? "is" : "are"} ${names}.`;
        }
    }

    const savedMonths = savedMonthReport({ year, asOf, coverage, monthKeys });
    const savedNote = savedMonths.missing.length
        ? `${qty(savedMonths.missing.length)} ${savedMonths.missing.length === 1 ? "month is" : "months are"} not saved yet: ${listNames(savedMonths.missing, (name) => name, 6)}. Totals skip those months.`
        : savedMonths.checked
            ? savedMonths.scoped
                ? "Every selected month in this view is saved."
                : "Every month through the end of this view is saved."
            : "";

    let equipment = "";
    const machineCount = Number(machines?.metrics?.machines) || 0;
    if (machines && machineCount) {
        const sold = Number(machines.metrics?.sold) || 0;
        const unsold = Number(machines.metrics?.unsold) || 0;
        const buyers = Number(machines.metrics?.customers) || 0;
        equipment = `${qty(sold)} of ${qty(machineCount)} machines sold in this selection, to ${qty(buyers)} ${buyers === 1 ? "customer" : "customers"}. ${qty(unsold)} have no sale.`;
        if (Array.isArray(machines.customers)) {
            const buyerIds = new Set(machines.customers.map((row) => row.customerId));
            const suppliesOnly = outside.filter((row) => !buyerIds.has(row.customerId)).length;
            equipment += ` ${qty(suppliesOnly)} ${suppliesOnly === 1 ? "customer has" : "customers have"} no machine on the saved lines.`;
        }
    }

    const paceLabel = pace
        ? paceWord(pace)
        : active.length === 1
            ? "One month"
            : "—";
    const paceProof = pace ? paceFact(pace) : "";
    const paceDetail = pace ? `${paceWord(pace)} · ${pace.lateLabel} vs ${pace.earlyLabel}` : paceLabel;

    const facts = [
        ["Completed sales", pesoExact(completedRaw)],
        ["Customer sales", pesoExact(outsideSales)],
        ["Our companies", house.length ? `${pesoExact(houseSales)} · ${companyNames}` : "None in view"],
        ["Adds up", addsUp],
        ["Selling branches", branchList.length ? `${branchCheck} · ${branchNames}` : "None in view"],
        ["Customers", qty(outside.length)],
        ["Average order", outsideOrders ? peso(outsideSales / outsideOrders) : "—"],
        ["One-time", qty(once.length)],
        ["Repeat share", outsideSales ? pct(repeatSales / outsideSales) : "—"],
        ["Largest customers", outsideSales && top.length ? pct(topSales / outsideSales) : "—"],
        ["Follow-up", quiet.length ? `${qty(quiet.length)} · ${peso(quietSales)}` : outside.length ? "None" : "—"],
        ["Stopped returning", repeatQuiet.length ? `${qty(repeatQuiet.length)} · ${peso(repeatQuietSales)}` : outside.length ? "None" : "—"],
        ["Pace", paceProof || paceLabel],
        ["Strongest month", best ? `${shortMonth(best.month)} ${peso(best.orderTotal)}` : "—"],
        ["Leading selling branch", branchList[0] ? `${branchList[0].branchId} ${pct(branchList[0].share)}` : "—"],
    ];
    if (units > 0) facts.push(["Units", qty(units)]);
    if (savedMonths.checked) facts.push(["Months saved", `${qty(savedMonths.saved)} of ${qty(savedMonths.expected)}`]);

    return {
        paragraphs: [standing, reconcile, mix, rhythm.trim(), follow, equipment, savedNote].filter(Boolean),
        facts: facts.map(([label, value]) => ({ label, value })),
        branches: branchList,
        companies,
        topCustomers: top,
        quietLeaders,
        missingMonths: savedMonths.missing,
        quietCustomers: quiet.length,
        quietSales,
        repeatQuiet: repeatQuiet.length,
        repeatQuietSales,
        repeatCustomers: repeat.length,
        oneTimeCustomers: once.length,
        outsideSales,
        houseSales,
        averageOrder: outsideOrders ? outsideSales / outsideOrders : 0,
        pace: paceLabel,
        paceProof,
        paceDetail,
        addsUp,
        branchCheck,
        completedSales: outsideSales + houseSales,
        leadingBranch: branchList[0]
            ? { branchId: branchList[0].branchId, share: branchList[0].share, orderTotal: branchList[0].orderTotal }
            : null,
        bestMonth: best ? { month: best.month, orderTotal: Number(best.orderTotal) || 0 } : null,
        outsideCustomers: outside.length,
        orders,
        quietDays: followLimit,
        repeatSales,
        oneTimeSales,
        paceChart: pace ? {
            pace: pace.pace,
            early: pace.early,
            late: pace.late,
            earlyLabel: pace.earlyLabel,
            lateLabel: pace.lateLabel,
        } : null,
    };
}

function savedMonthReport({ year, asOf, coverage, monthKeys = [] }) {
    if (!year || !Array.isArray(coverage)) return { checked: false, scoped: false, expected: 0, saved: 0, missing: [] };
    const end = Number(String(asOf || "").slice(5, 7));
    const limit = end >= 1 && end <= 12 ? end : 12;
    const picked = new Set(
        (monthKeys || [])
            .map((value) => String(value || "").slice(-2))
            .filter((value) => /^\d{2}$/.test(value))
    );
    const savedKeys = new Set((coverage || []).map((row) => String(row.month || "").slice(0, 7)));
    const missing = [];
    let expected = 0;
    for (let month = 1; month <= limit; month += 1) {
        const id = String(month).padStart(2, "0");
        if (picked.size && !picked.has(id)) continue;
        expected += 1;
        const key = `${year}-${id}`;
        if (!savedKeys.has(key)) missing.push(monthName(key));
    }
    return { checked: true, scoped: picked.size > 0, expected, saved: expected - missing.length, missing };
}

function columnProof(label, named, blank, completed) {
    const namedN = Number(named) || 0;
    const blankN = Number(blank) || 0;
    const sum = namedN + blankN;
    const completedN = Number(completed) || 0;
    const gap = completedN - sum;
    const equation = `${pesoExact(namedN)} + ${pesoExact(blankN)} = ${pesoExact(sum)}`;
    const match = Math.abs(gap) < 0.005
        ? `${equation}, the same as the invoice lines of ${pesoExact(completedN)}.`
        : `${equation}. Invoice lines are ${pesoExact(completedN)}, so this column is ${pesoExact(Math.abs(gap))} ${gap > 0 ? "short" : "above"}.`;
    return {
        equation,
        text: `${label} is filled in on ${pesoExact(namedN)} and blank on ${pesoExact(blankN)}. ${match}`,
    };
}

function rankPeople(rows, groups, completed) {
    const named = (rows || []).reduce((sum, row) => sum + (Number(row.orderTotal) || 0), 0);
    const byName = new Map((groups || []).map((group) => [String(group.name || "").trim().toUpperCase(), group]));
    return (rows || []).map((row, index) => {
        const name = String(row.name || row.salesperson || "").trim();
        const group = byName.get(name.toUpperCase());
        const clients = group?.clients || [];
        const orderTotal = Number(row.orderTotal) || 0;
        const orders = Number(row.orders) || 0;
        const companySales = clients.filter((client) => client.ownCompany).reduce((sum, client) => sum + (Number(client.orderTotal) || 0), 0);
        const customerSales = clients.filter((client) => !client.ownCompany).reduce((sum, client) => sum + (Number(client.orderTotal) || 0), 0);
        return {
            rank: index + 1,
            name,
            orders,
            customers: Number(row.customers) || clients.length,
            orderTotal,
            discountAmount: Number(row.discountAmount) || 0,
            shareOfNamed: named ? orderTotal / named : 0,
            shareOfLines: completed ? orderTotal / completed : 0,
            averageOrder: orders ? orderTotal / orders : 0,
            customerSales,
            companySales,
            clients: clients.map((client) => ({
                customerId: client.customerId,
                customerName: client.customerName || "",
                orders: Number(client.orders) || 0,
                orderTotal: Number(client.orderTotal) || 0,
                ownCompany: Boolean(client.ownCompany),
                share: orderTotal ? (Number(client.orderTotal) || 0) / orderTotal : 0,
            })),
        };
    });
}

/**
 * Salesperson and created by are two columns on the same invoices.
 * Rankings, the blank-name gap, and the clients under each name.
 */
export function buildPeopleReport({
    salespeople = [],
    creators = [],
    salespersonClients = [],
    creatorClients = [],
    coverage = null,
} = {}) {
    if (!coverage) {
        return {
            available: false,
            paragraphs: ["Salesperson and created by are columns on the Customer Product Report. This year is saved from sales orders, so those columns are empty."],
            facts: [],
            salespeople: [],
            creators: [],
            compared: [],
        };
    }
    const completed = Number(coverage.orderTotal) || 0;
    const salesProof = columnProof("Salesperson", coverage.salespersonNamed, coverage.salespersonBlank, completed);
    const createdProof = columnProof("Created by", coverage.createdByNamed, coverage.createdByBlank, completed);
    const rankedSales = rankPeople(salespeople, salespersonClients, completed);
    const rankedCreated = rankPeople(creators, creatorClients, completed);
    const creatorsByName = new Map(rankedCreated.map((row) => [row.name.toUpperCase(), row]));
    const compared = rankedSales
        .filter((row) => creatorsByName.has(row.name.toUpperCase()))
        .map((row) => {
            const other = creatorsByName.get(row.name.toUpperCase());
            return {
                name: row.name,
                salespersonTotal: row.orderTotal,
                createdByTotal: other.orderTotal,
                difference: whole(row.orderTotal) - whole(other.orderTotal),
            };
        });
    const intro = "Salesperson is the salesperson column. Created by is the created-by column. They are two labels on the same invoices. Adding a salesperson total to a created-by total counts those invoices twice. Amounts do not overlap inside one column: each line total sits with the name on that line. Order counts can overlap when one invoice names more than one person.";
    let overlap = "";
    if (compared.length) {
        const sample = compared.slice(0, 3).map((row) => {
            const gap = row.difference;
            const which = gap === 0
                ? "the same amount in both columns"
                : `${pesoFromWhole(Math.abs(gap))} ${gap > 0 ? "more as salesperson" : "more as created by"}`;
            return `${row.name} (${peso(row.salespersonTotal)} salesperson, ${peso(row.createdByTotal)} created by, ${which})`;
        }).join("; ");
        overlap = `${qty(compared.length)} ${compared.length === 1 ? "name is" : "names are"} in both columns. ${sample}. The same name does not mean the amounts should match.`;
    }
    const facts = [
        ["Invoice lines", pesoExact(completed)],
        ["Salesperson named", pesoExact(coverage.salespersonNamed)],
        ["Salesperson blank", pesoExact(coverage.salespersonBlank)],
        ["Salesperson adds up", salesProof.equation],
        ["Created by named", pesoExact(coverage.createdByNamed)],
        ["Created by blank", pesoExact(coverage.createdByBlank)],
        ["Created by adds up", createdProof.equation],
        ["In both columns", compared.length ? qty(compared.length) : "None"],
    ];
    return {
        available: true,
        paragraphs: [intro, salesProof.text, createdProof.text, overlap].filter(Boolean),
        facts: facts.map(([label, value]) => ({ label, value })),
        salespeople: rankedSales,
        creators: rankedCreated,
        compared,
        splits: [
            { label: "Salesperson", named: Number(coverage.salespersonNamed) || 0, blank: Number(coverage.salespersonBlank) || 0 },
            { label: "Created by", named: Number(coverage.createdByNamed) || 0, blank: Number(coverage.createdByBlank) || 0 },
        ],
    };
}
