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

function listNames(rows, nameOf, limit = 3) {
    const names = (rows || []).map(nameOf).filter(Boolean).slice(0, limit);
    if (names.length <= 1) return names[0] || "";
    return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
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
    const activeMonths = (report?.months || []).filter((row) => row.orders > 0);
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
        ? "the largest outside customer in this selection"
        : rank > 0 && bookCustomers
            ? `number ${qty(rank)} of ${qty(bookCustomers)} outside customers in this selection`
            : "an outside customer in this selection";
    const when = first && last && first !== last
        ? `from ${proseDate(first)} to ${proseDate(last)}`
        : proseDate(last || first)
            ? `on ${proseDate(last || first)}`
            : "in this selection";
    const shareText = bookTotal > 0 && total > 0 ? ` That is ${pct(share)} of sales to outside customers.` : "";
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
        const change = pace.pace === "rising"
            ? "so spending picked up"
            : pace.pace === "slowing"
                ? "so spending eased off"
                : "so the pace held";
        rhythm += ` ${pace.lateLabel} came to ${peso(pace.late)}, against ${peso(pace.early)} in ${pace.earlyLabel}, ${change}.`;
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
            ? `All ${peso(branchRows[0].orderTotal)} is on the ${branchRows[0].branchId} order series.`
            : `The ${orders === 1 ? "order is" : "orders are"} on the ${branchRows[0].branchId} series.`;
    } else if (branchRows.length > 1 && total > 0) {
        const lead = branchRows[0];
        const leadShare = total > 0 ? lead.orderTotal / total : 0;
        const rest = branchRows.slice(1, 4).map((row) => `${row.branchId} ${peso(row.orderTotal)}`).join(", ");
        where = `${lead.branchId} holds ${pct(leadShare)} of their sales (${peso(lead.orderTotal)}). The rest is ${rest}.`;
    } else if (branchIds.length === 1) {
        where = `The orders are on the ${branchIds[0]} series.`;
    } else if (branchIds.length > 1) {
        where = `The orders are on ${listNames(branchIds, (id) => id, 4)}.`;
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
        ["Pace", pace ? pace.pace[0].toUpperCase() + pace.pace.slice(1) : monthsLoaded ? "One month" : "—"],
        ["Follow-up", quiet ? `${qty(customer.daysSinceLastOrder)} days` : customer.daysSinceLastOrder != null ? `Inside ${followDays} days` : "—"],
        ["Best month", best ? `${shortMonth(best.month)} ${peso(best.orderTotal)}` : "—"],
        ["Branches", branchRows.length ? branchRows.slice(0, 4).map((row) => row.branchName || row.branchId).join(", ") : branchIds.slice(0, 4).join(", ") || "—"],
        ["Documents", Array.isArray(customer.orderTypes) && customer.orderTypes.length ? customer.orderTypes.map(orderTypeLabel).join(", ") : "—"],
        ["Record", customer.recordSource === "SO" ? "SO · Sales orders" : customer.recordSource === "CM" ? "CM · Customer Product Report" : "—"],
        ["Salesperson", customer.salespeople || (record ? "None on the report" : "—")],
        ["Account", [status, customerClass].filter(Boolean).join(" · ") || "—"],
        ["Email", email || (record ? "None saved" : "—")],
        ["Phone", phone || (record ? "None saved" : "—")],
    ].map(([label, value]) => ({ label, value }));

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
    };
}

/**
 * The selection a head or an admin reads before opening one customer:
 * outside sales versus our own branches, concentration, pace, and the
 * quiet accounts that already spent the most.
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
    const sales = outsideSales + houseSales;
    const outsideOrders = outside.reduce((sum, row) => sum + (Number(row.orders) || 0), 0);
    const houseOrders = house.reduce((sum, row) => sum + (Number(row.orders) || 0), 0);
    const orders = outsideOrders + houseOrders;
    const repeat = outside.filter((row) => (Number(row.orders) || 0) >= 2);
    const once = outside.filter((row) => (Number(row.orders) || 0) === 1);
    const repeatSales = sumAmount(repeat);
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
        }));

    const book = outside.length
        ? `${qty(outside.length)} outside ${outside.length === 1 ? "customer" : "customers"} placed ${qty(outsideOrders)} completed ${outsideOrders === 1 ? "order" : "orders"}, totaling ${peso(outsideSales)}.`
        : "No outside customer has a completed order in this selection.";
    const internal = !house.length
        ? " Our own branches and companies do not appear in this selection."
        : outside.length
            ? ` ${peso(houseSales)} more, across ${qty(houseOrders)} ${houseOrders === 1 ? "order" : "orders"}, is our own branches and companies (${qty(house.length)} ${house.length === 1 ? "account" : "accounts"}). Those stay out of the customer ranking.`
            : ` ${peso(houseSales)}, across ${qty(houseOrders)} ${houseOrders === 1 ? "order" : "orders"}, is our own branches and companies (${qty(house.length)} ${house.length === 1 ? "account" : "accounts"}). Those stay out of the customer ranking.`;
    const standing = `${book}${internal}`;

    let mix = "";
    if (outside.length) {
        const average = outsideOrders ? outsideSales / outsideOrders : 0;
        mix = `The average outside order is ${peso(average)}. ${qty(repeat.length)} ${repeat.length === 1 ? "customer ordered" : "customers ordered"} more than once and hold ${pct(outsideSales ? repeatSales / outsideSales : 0)} of outside sales. ${qty(once.length)} ordered once.`;
        if (top.length && outsideSales > 0) {
            mix += ` The ${qty(top.length)} largest hold ${pct(topSales / outsideSales)} of outside sales.`;
        }
    }

    let rhythm = "";
    if (pace) {
        const change = pace.pace === "rising"
            ? "so this selection picked up"
            : pace.pace === "slowing"
                ? "so this selection eased off"
                : "so the pace held";
        rhythm = `${pace.lateLabel} came to ${peso(pace.late)}, against ${peso(pace.early)} in ${pace.earlyLabel}, ${change}.`;
    } else if (active.length === 1) {
        rhythm = `Completed orders in this selection fall in ${monthName(active[0].month)} only.`;
    }
    if (best) {
        rhythm += `${rhythm ? " " : ""}${monthName(best.month)} is the strongest month, at ${peso(best.orderTotal)}.`;
        if (slow) rhythm += ` ${monthName(slow.month)} is the quietest month that still has sales.`;
    }
    if (branchList.length) {
        const lead = branchList[0];
        rhythm += `${rhythm ? " " : ""}${lead.branchId} carries ${pct(lead.share)} of completed-order sales in this selection (${peso(lead.orderTotal)}).`;
        if (branchList.length > 1) {
            rhythm += ` ${qty(branchList.length)} branch series have sales.`;
        }
    }

    const followLimit = Number(quietDays) > 0 ? Number(quietDays) : 45;
    let follow = "";
    if (outside.length) {
        follow = quiet.length
            ? `${qty(quiet.length)} outside ${quiet.length === 1 ? "customer has" : "customers have"} no completed order in the last ${followLimit} days of this view. They already account for ${peso(quietSales)}, ${pct(outsideSales ? quietSales / outsideSales : 0)} of outside sales.`
            : `Every outside customer in this selection ordered inside the last ${followLimit} days.`;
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
            equipment += ` ${qty(suppliesOnly)} outside ${suppliesOnly === 1 ? "customer has" : "customers have"} no machine on the saved lines.`;
        }
    }

    const paceLabel = pace
        ? pace.pace[0].toUpperCase() + pace.pace.slice(1)
        : active.length === 1
            ? "One month"
            : "—";

    const facts = [
        ["Completed sales", peso(sales)],
        ["Outside sales", peso(outsideSales)],
        ["Our branches", house.length ? peso(houseSales) : "None in view"],
        ["Outside customers", qty(outside.length)],
        ["Average order", outsideOrders ? peso(outsideSales / outsideOrders) : "—"],
        ["One-time", qty(once.length)],
        ["Repeat share", outsideSales ? pct(repeatSales / outsideSales) : "—"],
        ["Largest customers", outsideSales && top.length ? pct(topSales / outsideSales) : "—"],
        ["Follow-up", quiet.length ? `${qty(quiet.length)} · ${peso(quietSales)}` : outside.length ? "None" : "—"],
        ["Stopped returning", repeatQuiet.length ? `${qty(repeatQuiet.length)} · ${peso(repeatQuietSales)}` : outside.length ? "None" : "—"],
        ["Pace", paceLabel],
        ["Strongest month", best ? `${shortMonth(best.month)} ${peso(best.orderTotal)}` : "—"],
        ["Leading branch", branchList[0] ? `${branchList[0].branchId} ${pct(branchList[0].share)}` : "—"],
    ];
    if (units > 0) facts.push(["Units", qty(units)]);
    if (savedMonths.checked) facts.push(["Months saved", `${qty(savedMonths.saved)} of ${qty(savedMonths.expected)}`]);

    return {
        paragraphs: [standing, mix, rhythm.trim(), follow, equipment, savedNote].filter(Boolean),
        facts: facts.map(([label, value]) => ({ label, value })),
        branches: branchList,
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
        leadingBranch: branchList[0]
            ? { branchId: branchList[0].branchId, share: branchList[0].share, orderTotal: branchList[0].orderTotal }
            : null,
        bestMonth: best ? { month: best.month, orderTotal: Number(best.orderTotal) || 0 } : null,
        outsideCustomers: outside.length,
        orders,
        quietDays: followLimit,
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
