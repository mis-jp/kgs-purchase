import { NextResponse } from "next/server";
import { MySqlService } from "@/services/mysql";
import { QUIET_AFTER_DAYS, comparisonYears, customerMonitoringYears, isOwnBranchCustomer, monthsWithCoverage, orderTypeKind, parseAgainstYears, shapeDiscount, shapePeople, shapePeopleClients, shapePeopleCoverage, shapeSalespeople, splitDocuments, yearEndDate, buildCustomerMonitoring } from "@/lib/customer-monitoring";
import { buildMachineCoverage } from "@/lib/machines";
import { getRequestBranchAccess, hasNoBranchAccess, normalizeBranchId } from "@/lib/branch-access";
import { publicFilters, readMonitoringFilters } from "@/lib/mobile-monitoring";

export function withMobile(res) {
    res.headers.set("Access-Control-Allow-Origin", "*");
    res.headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.headers.set("Cache-Control", "no-store");
    return res;
}

export function mobileOk(data, status = 200) {
    return withMobile(NextResponse.json({ success: true, data }, { status }));
}

export function mobileFail(status, message) {
    return withMobile(NextResponse.json({ success: false, message }, { status }));
}

export function mobileOptions() {
    return withMobile(new NextResponse(null, { status: 204 }));
}

function restrictOrders(orders, access) {
    if (access?.allBranches) return orders;
    const allowed = new Set((access?.branchIds || []).map(normalizeBranchId));
    return (orders || []).filter((order) => allowed.has(normalizeBranchId(order.branchId)));
}

function productCustomers(rows, asOf, quietDays = QUIET_AFTER_DAYS) {
    const asOfMs = Date.parse(`${String(asOf).slice(0, 10)}T00:00:00Z`);
    return (rows || []).map((row) => {
        const last = String(row.lastOrderDate || "").slice(0, 10);
        const lastMs = /^\d{4}-\d{2}-\d{2}$/.test(last) ? Date.parse(`${last}T00:00:00Z`) : NaN;
        const days = Number.isFinite(lastMs) && Number.isFinite(asOfMs)
            ? Math.max(0, Math.floor((asOfMs - lastMs) / 86400000))
            : null;
        return {
            customerId: row.customerId || "—",
            customerName: row.customerName || "",
            branches: String(row.branches || "").split(",").map((id) => id.trim().toUpperCase()).filter(Boolean),
            lastOrderDate: /^\d{4}-\d{2}-\d{2}$/.test(last) ? last : "",
            firstOrderDate: String(row.firstOrderDate || "").slice(0, 10),
            daysSinceLastOrder: days,
            orders: Number(row.orders) || 0,
            orderTotal: Number(row.orderTotal) || 0,
            orderedQty: Number(row.orderedQty) || 0,
            orderTypes: String(row.orderTypes || "").split(",").map((item) => item.trim().toUpperCase()).filter(Boolean),
            quiet: days != null && days >= quietDays,
        };
    });
}

async function loadProductReportYear({ year, now, searchParams, filters, access }) {
    const itemClasses = filters.itemClass || [];
    const orderTypes = filters.orderType || [];
    const allowedBranchIds = access?.allBranches ? null : (access?.branchIds || []);
    const board = await MySqlService.getCustomerMonitoringBoard({
        year,
        branchIds: filters.branch,
        months: filters.month ? [filters.month] : [],
        allowedBranchIds,
        itemClasses,
        orderTypes,
    });
    const asOf = yearEndDate(year, now);
    const quietDays = filters.quietDays || QUIET_AFTER_DAYS;
    const decorated = productCustomers(board.customers, asOf, quietDays);
    const buyers = decorated.filter((row) => !isOwnBranchCustomer(row));
    const names = {};
    for (const row of decorated) {
        names[row.customerId] = { customerId: row.customerId, customerName: row.customerName, customerStatus: "" };
    }
    const sum = (rows, field) => rows.reduce((total, row) => total + (Number(row[field]) || 0), 0);
    const months = monthsWithCoverage(year, board.months, board.coverage);
    const branches = (board.branches || []).map((row) => ({
        branchId: String(row.branchId || "UNASSIGNED").trim().toUpperCase() || "UNASSIGNED",
        branchName: row.branchName || "",
        orders: Number(row.orders) || 0,
        customers: Number(row.customers) || 0,
        orderTotal: Number(row.orderTotal) || 0,
        orderedQty: Number(row.orderedQty) || 0,
    }));
    const machineLines = (await MySqlService.getCustomerMonitoringMachineLines(year))
        .filter((line) => {
            if (filters.month && String(line.date).slice(0, 7) !== filters.month) return false;
            const branchId = String(line.branchId || "").trim().toUpperCase();
            if (filters.branch.length && !filters.branch.includes(branchId)) return false;
            if (itemClasses.length && !itemClasses.some((item) => item.toLowerCase() === String(line.reportClass || line.itemClass || "").toLowerCase())) return false;
            if (orderTypes.length && !orderTypes.includes(orderTypeKind(line.orderType))) return false;
            return true;
        })
        .map((line) => ({
            orderNbr: line.orderNbr,
            customerId: line.customerId,
            customerName: line.customerName || "",
            date: line.date,
            branchId: line.branchId,
            inventoryId: line.inventoryId,
            description: line.description || "",
            qty: Number(line.qty) || 0,
            amount: Number(line.amount) || 0,
            unlisted: Number(line.unlisted) === 1,
            salesperson: String(line.salesperson || "").trim(),
            createdBy: String(line.createdBy || "").trim(),
        }));
    let catalog = [];
    try {
        catalog = await MySqlService.getMachineCatalog();
    } catch (err) {
        console.warn("[Mobile monitoring] machine catalog", err.message);
    }
    const machines = buildMachineCoverage(catalog, machineLines, { branchIds: filters.branch });
    const coverage = (board.coverage || []).map((row) => ({
        month: `${year}-${String(row.month).padStart(2, "0")}`,
        orders: Number(row.orders) || 0,
        syncedAt: row.syncedAt,
    }));
    const syncedAt = coverage.reduce((latest, row) => (row.syncedAt > latest ? row.syncedAt : latest), "");
    return {
        year,
        searchParams,
        restricted: false,
        productReport: true,
        recordSource: "CM",
        syncedAt,
        coverage,
        names,
        filters: publicFilters(filters),
        modeInvalid: filters.modeInvalid,
        options: {
            years: customerMonitoringYears(now),
            comparisonYears: comparisonYears(year, now),
            branches,
            months,
            families: machines.families,
            itemClasses: (board.itemClasses || []).map((row) => ({
                itemClass: String(row.itemClass || "").trim(),
                lines: Number(row.lines) || 0,
                orderTotal: Number(row.orderTotal) || 0,
            })).filter((row) => row.itemClass),
            orderTypes: (board.orderTypes || []).map((row) => ({
                orderType: String(row.orderType || "").trim().toUpperCase(),
                orders: Number(row.orders) || 0,
                orderTotal: Number(row.orderTotal) || 0,
            })).filter((row) => row.orderType),
        },
        report: {
            metrics: {
                orders: sum(decorated, "orders"),
                customers: buyers.length,
                orderTotal: sum(decorated, "orderTotal"),
                orderedQty: sum(decorated, "orderedQty"),
                quietCustomers: buyers.filter((row) => row.quiet).length,
                quietDays,
                ...splitDocuments(board.documents || []),
            },
            customers: buyers,
            quietCustomers: buyers.filter((row) => row.quiet),
            branches,
            months,
            orders: [],
        },
        machines,
        salespeople: shapeSalespeople(board.salespeople),
        creators: shapePeople(board.creators, "createdBy"),
        salespersonClients: shapePeopleClients(board.salespersonClients),
        creatorClients: shapePeopleClients(board.creatorClients),
        peopleCoverage: shapePeopleCoverage(board.peopleCoverage),
        discount: shapeDiscount(board.discount),
        documents: splitDocuments(board.documents || []),
        ...await loadCompare(year, filters, access, now, searchParams.get("against")),
    };
}

async function loadCompare(year, filters, access, now, against) {
    const otherYears = comparisonYears(year, now);
    const priorYears = parseAgainstYears(against, otherYears, year);
    if (!priorYears.length) return { compare: null, compares: [] };
    const compares = (await Promise.all(priorYears.map(async (priorYear) => {
        try {
            const prior = await MySqlService.getCustomerMonitoringMonthRollup({
                year: priorYear,
                branchIds: filters.branch,
                months: filters.month ? [filters.month] : [],
                allowedBranchIds: access?.allBranches ? null : (access?.branchIds || []),
                itemClasses: filters.itemClass || [],
                orderTypes: filters.orderType || [],
            });
            const months = monthsWithCoverage(priorYear, prior.months, prior.coverage);
            return {
                year: priorYear,
                orders: months.reduce((sum, row) => sum + row.orders, 0),
                orderTotal: months.reduce((sum, row) => sum + row.orderTotal, 0),
                months,
                branches: (prior.branches || []).map((row) => ({
                    branchId: String(row.branchId || "UNASSIGNED").trim().toUpperCase() || "UNASSIGNED",
                    branchName: String(row.branchName || "").trim(),
                    orders: Number(row.orders) || 0,
                    customers: Number(row.customers) || 0,
                    orderTotal: Number(row.orderTotal) || 0,
                })).sort((a, b) => b.orderTotal - a.orderTotal || a.branchId.localeCompare(b.branchId)),
                classesApplied: !(filters.itemClass || []).length || prior.source === "CM",
            };
        } catch (err) {
            console.warn("[Mobile monitoring] prior year", priorYear, err.message);
            return null;
        }
    }))).filter(Boolean);
    return { compare: compares[0] || null, compares };
}

export async function loadMobileYear(request) {
    const now = new Date();
    const { searchParams } = new URL(request.url);
    const year = Number(searchParams.get("year") || now.getFullYear());
    if (!customerMonitoringYears(now).includes(year)) {
        const err = new Error("Choose a year from the list.");
        err.status = 400;
        throw err;
    }
    const filters = readMonitoringFilters(searchParams, year);
    if (filters.month == null) {
        const err = new Error("Choose a month from 1 to 12.");
        err.status = 400;
        throw err;
    }
    const access = await getRequestBranchAccess(request, { failClosed: true });
    if (hasNoBranchAccess(access)) {
        return {
            year,
            searchParams,
            restricted: true,
            syncedAt: "",
            coverage: [],
            names: {},
            filters: publicFilters(filters),
            modeInvalid: filters.modeInvalid,
            options: { years: customerMonitoringYears(now), comparisonYears: comparisonYears(year, now), branches: [], months: [], families: [], itemClasses: [], orderTypes: [] },
            recordSource: "",
            report: buildCustomerMonitoring([], {}, yearEndDate(year, now), { year, branchIds: filters.branch }),
            machines: buildMachineCoverage([], [], { branchIds: filters.branch }),
        };
    }
    if (await MySqlService.customerProductYearReady(year)) {
        return loadProductReportYear({ request, year, now, searchParams, filters, access });
    }
    const saved = await MySqlService.getCustomerMonitoringYear(year);
    const orders = restrictOrders(saved.orders, access).map((order) => ({
        orderType: order.orderType,
        orderNbr: order.orderNbr,
        status: order.status,
        customerId: order.customerId,
        date: order.date,
        orderTotal: Number(order.orderTotal) || 0,
        orderedQty: Number(order.orderedQty) || 0,
        description: order.description || "",
        customerOrder: order.customerOrder || "",
        allocations: [{
            branchId: order.branchId || "UNASSIGNED",
            amount: Number(order.orderTotal) || 0,
            qty: Number(order.orderedQty) || 0,
        }],
    }));
    const names = {};
    for (const row of saved.customers || []) {
        if (!row.customerId) continue;
        names[row.customerId] = {
            customerId: row.customerId,
            customerName: row.customerName || "",
            customerStatus: row.customerStatus || "",
        };
    }
    const visible = new Set(orders.map((order) => order.orderNbr));
    const machineLines = (saved.lines || []).filter((line) => visible.has(line.orderNbr)).map((line) => ({
        orderNbr: line.orderNbr,
        orderType: line.orderType || "",
        customerId: line.customerId,
        customerName: names[line.customerId]?.customerName || line.customerName || "",
        date: line.date,
        branchId: line.branchId,
        inventoryId: line.inventoryId,
        description: line.description || "",
        qty: Number(line.qty) || 0,
        amount: Number(line.amount) || 0,
        unlisted: Number(line.unlisted) === 1,
        salesperson: String(line.salesperson || "").trim(),
        createdBy: String(line.createdBy || "").trim(),
    }));
    const asOf = yearEndDate(year, now);
    const monthOrders = filters.month ? orders.filter((order) => String(order.date).slice(0, 7) === filters.month) : orders;
    const selectedTypes = new Set(filters.orderType || []);
    const datedOrders = selectedTypes.size
        ? monthOrders.filter((order) => selectedTypes.has(orderTypeKind(order.orderType)))
        : monthOrders;
    const datedLines = machineLines.filter((line) => {
        if (filters.month && String(line.date).slice(0, 7) !== filters.month) return false;
        if (selectedTypes.size && !selectedTypes.has(orderTypeKind(line.orderType))) return false;
        return true;
    });
    const optionsReport = buildCustomerMonitoring(orders, names, asOf, { year });
    const report = buildCustomerMonitoring(datedOrders, names, asOf, { year, branchIds: filters.branch, quietDays: filters.quietDays });
    let catalog = [];
    try {
        catalog = await MySqlService.getMachineCatalog();
    } catch (err) {
        console.warn("[Mobile monitoring] machine catalog", err.message);
    }
    const machines = buildMachineCoverage(catalog, datedLines, { branchIds: filters.branch });
    const coverage = (saved.months || []).map((row) => ({
        month: `${year}-${String(row.month).padStart(2, "0")}`,
        orders: Number(row.orders) || 0,
        syncedAt: row.syncedAt,
    }));
    const syncedAt = coverage.reduce((latest, row) => (row.syncedAt > latest ? row.syncedAt : latest), "");
    return {
        year,
        searchParams,
        restricted: false,
        syncedAt,
        coverage,
        names,
        filters: publicFilters(filters),
        modeInvalid: filters.modeInvalid,
        options: {
            years: customerMonitoringYears(now),
            comparisonYears: comparisonYears(year, now),
            branches: optionsReport.branches,
            months: optionsReport.months,
            families: machines.families,
            itemClasses: [],
            orderTypes: [...new Set(monthOrders.map((order) => String(order.orderType || "").toUpperCase()).filter(Boolean))]
                .map((orderType) => ({
                    orderType,
                    orders: monthOrders.filter((order) => String(order.orderType).toUpperCase() === orderType).length,
                })),
        },
        report: {
            ...report,
            months: monthsWithCoverage(year, report.months, coverage),
            metrics: {
                ...report.metrics,
                quietDays: filters.quietDays || QUIET_AFTER_DAYS,
                ...splitDocuments(report.orderTypes || []),
            },
        },
        machines,
        salespeople: [],
        creators: [],
        salespersonClients: [],
        creatorClients: [],
        peopleCoverage: null,
        discount: shapeDiscount(null),
        documents: splitDocuments(report.orderTypes || []),
        ...await loadCompare(year, filters, access, now, searchParams.get("against")),
        recordSource: "SO",
    };
}
