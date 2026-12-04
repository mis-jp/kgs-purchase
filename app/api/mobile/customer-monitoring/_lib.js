import { NextResponse } from "next/server";
import { MySqlService } from "@/services/mysql";
import { customerMonitoringYears, yearEndDate, buildCustomerMonitoring } from "@/lib/customer-monitoring";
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
    const access = await getRequestBranchAccess(request);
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
            options: { years: customerMonitoringYears(now), branches: [], months: [], families: [] },
            report: buildCustomerMonitoring([], {}, yearEndDate(year, now), { year, branchIds: filters.branch }),
            machines: buildMachineCoverage([], [], { branchIds: filters.branch }),
        };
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
        customerId: line.customerId,
        customerName: names[line.customerId]?.customerName || line.customerName || "",
        date: line.date,
        branchId: line.branchId,
        inventoryId: line.inventoryId,
        description: line.description || "",
        qty: Number(line.qty) || 0,
        amount: Number(line.amount) || 0,
        unlisted: Number(line.unlisted) === 1,
    }));
    const asOf = yearEndDate(year, now);
    const datedOrders = filters.month ? orders.filter((order) => String(order.date).slice(0, 7) === filters.month) : orders;
    const datedLines = filters.month ? machineLines.filter((line) => String(line.date).slice(0, 7) === filters.month) : machineLines;
    const optionsReport = buildCustomerMonitoring(orders, names, asOf, { year });
    const report = buildCustomerMonitoring(datedOrders, names, asOf, { year, branchIds: filters.branch });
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
            branches: optionsReport.branches,
            months: optionsReport.months,
            families: machines.families,
        },
        report,
        machines,
    };
}
