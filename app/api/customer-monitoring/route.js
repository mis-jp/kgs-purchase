import { NextResponse } from "next/server";
import { MySqlService } from "@/services/mysql";
import { QUIET_AFTER_DAYS, buildCustomerMonitoring, comparisonYears, customerMonitoringYears, isOwnBranchCustomer, monthsWithCoverage, orderTypeKind, packCustomer, packHouse, parseAgainstYears, shapeDiscount, shapePeople, shapePeopleClients, shapePeopleCoverage, shapeSalespeople, splitDocuments, yearEndDate } from "@/lib/customer-monitoring";
import { getRequestBranchAccess, hasNoBranchAccess, normalizeBranchId } from "@/lib/branch-access";
import { WEB_SUBMODULES, parseBranchIds, parseMonthFilter } from "@/lib/mobile-monitoring";
import { rememberCustomerMonitoringYear } from "@/lib/customer-monitoring-cache";

export const dynamic = "force-dynamic";

const NO_STORE = { headers: { "Cache-Control": "no-store" } };
const VIEWS = new Set(["board", "orders", "customer", "full", "compare", "people", "search"]);

function restrictOrders(orders, access) {
    if (access?.allBranches) return orders;
    const allowed = new Set((access?.branchIds || []).map(normalizeBranchId));
    return (orders || []).map((order) => {
        const branchId = String(order.branchId || "").trim().toUpperCase();
        if (!allowed.has(normalizeBranchId(branchId))) return null;
        return order;
    }).filter(Boolean);
}

function parseMonths(value, year) {
    const text = String(value || "").trim();
    if (!text) return [];
    const keys = [];
    for (const part of text.split(",")) {
        const month = parseMonthFilter(part.trim(), year);
        if (month == null) return null;
        if (month) keys.push(month);
    }
    return [...new Set(keys)];
}

function decorateCustomers(rows, asOf) {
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
            customerStatus: row.customerStatus || "",
            branches: String(row.branches || "").split(",").map((id) => id.trim().toUpperCase()).filter(Boolean),
            lastOrderDate: /^\d{4}-\d{2}-\d{2}$/.test(last) ? last : "",
            firstOrderDate: String(row.firstOrderDate || "").slice(0, 10),
            daysSinceLastOrder: days,
            orders: Number(row.orders) || 0,
            orderTotal: Number(row.orderTotal) || 0,
            orderedQty: Number(row.orderedQty) || 0,
            orderTypes: String(row.orderTypes || "").split(",").map((item) => orderTypeKind(item)).filter(Boolean),
            salespeople: String(row.salespeople || "").trim(),
            createdBy: String(row.createdBy || "").trim(),
            quiet: days != null && days >= QUIET_AFTER_DAYS,
        };
    });
}

function decorateBranches(rows) {
    return (rows || []).map((row) => ({
        branchId: String(row.branchId || "UNASSIGNED").trim().toUpperCase() || "UNASSIGNED",
        branchName: String(row.branchName || "").trim(),
        orders: Number(row.orders) || 0,
        customers: Number(row.customers) || 0,
        orderTotal: Number(row.orderTotal) || 0,
        orderedQty: Number(row.orderedQty) || 0,
    })).sort((a, b) => b.orderTotal - a.orderTotal || a.branchId.localeCompare(b.branchId));
}

function parseItemClasses(value) {
    return [...new Set(String(value || "").split(",").map((item) => item.trim()).filter(Boolean))];
}

function parseOrderTypes(value) {
    return [...new Set(String(value || "").split(",").map((item) => orderTypeKind(item)).filter(Boolean))];
}

function fillMonths(year, rows, coverage) {
    return monthsWithCoverage(year, rows, coverage);
}

function shapeCompare(year, rollup, itemClasses = []) {
    const months = fillMonths(year, rollup?.months, rollup?.coverage);
    return {
        year,
        orders: months.reduce((sum, row) => sum + row.orders, 0),
        orderTotal: months.reduce((sum, row) => sum + row.orderTotal, 0),
        months,
        branches: decorateBranches(rollup?.branches),
        classesApplied: itemClasses.length === 0 || rollup?.source === "CM",
    };
}

function metricsFrom(customers) {
    return {
        orders: customers.reduce((sum, row) => sum + row.orders, 0),
        customers: customers.filter((row) => row.customerId && row.customerId !== "—").length,
        orderTotal: customers.reduce((sum, row) => sum + row.orderTotal, 0),
        orderedQty: customers.reduce((sum, row) => sum + row.orderedQty, 0),
        quietCustomers: customers.filter((row) => row.quiet).length,
    };
}

async function prepareYear(year, access, now) {
    const key = `${year}:${access?.allBranches ? "*" : (access?.branchIds || []).map(normalizeBranchId).sort().join(",")}`;
    return rememberCustomerMonitoringYear(key, async () => {
        const saved = await MySqlService.getCustomerMonitoringYear(year, { lines: false });
        const orders = restrictOrders(saved.orders, access).map((order) => ({
            orderType: order.orderType,
            orderNbr: order.orderNbr,
            status: order.status,
            customerId: order.customerId,
            date: order.date,
            orderTotal: Number(order.orderTotal) || 0,
            orderedQty: Number(order.orderedQty) || 0,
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
                customerClass: row.customerClass || "",
                email: row.email || "",
                phone: row.phone || "",
            };
        }
        const coverage = (saved.months || []).map((row) => ({
            month: `${year}-${String(row.month).padStart(2, "0")}`,
            complete: true,
            orders: Number(row.orders) || 0,
            syncedAt: row.syncedAt,
        }));
        const syncedAt = coverage.reduce((latest, row) => (row.syncedAt > latest ? row.syncedAt : latest), "");
        const asOf = yearEndDate(year, now);
        const report = buildCustomerMonitoring(orders, names, asOf, { year });
        return {
            names,
            coverage,
            syncedAt,
            window: { year, endDate: asOf, recordSource: "SO", source: "sales-order" },
            customers: report.customers,
            metrics: report.metrics,
            months: report.months,
            branches: report.branches,
            orders: report.orders,
        };
    });
}

function scopedReport(prepared, year, branch, monthKeys) {
    if (!branch.length && !monthKeys.length) return prepared;
    const picked = new Set(monthKeys);
    const source = monthKeys.length
        ? prepared.orders.filter((order) => picked.has(String(order.date).slice(0, 7)))
        : prepared.orders;
    return buildCustomerMonitoring(source, prepared.names, prepared.window.endDate, { year, branchIds: branch });
}

export async function GET(request) {
    try {
        const now = new Date();
        const { searchParams } = new URL(request.url);
        const year = Number(searchParams.get("year") || now.getFullYear());
        if (!customerMonitoringYears(now).includes(year)) {
            return NextResponse.json({ message: "Choose a year from the list." }, { status: 400, ...NO_STORE });
        }
        const view = String(searchParams.get("view") || "board").trim().toLowerCase();
        if (!VIEWS.has(view)) {
            return NextResponse.json({ message: "Choose a customer monitoring view." }, { status: 400, ...NO_STORE });
        }
        const monthKeys = parseMonths(searchParams.get("months") || searchParams.get("month"), year);
        if (monthKeys == null) {
            return NextResponse.json({ message: "Choose a month from 1 to 12." }, { status: 400, ...NO_STORE });
        }
        const branch = parseBranchIds(searchParams.get("branch"));
        const itemClasses = parseItemClasses(searchParams.get("itemClass"));
        const orderTypes = parseOrderTypes(searchParams.get("orderType"));
        const q = String(searchParams.get("q") || "").trim().toLowerCase();
        const filters = { year, branch, months: monthKeys, itemClass: itemClasses, orderType: orderTypes, q, view };

        const access = await getRequestBranchAccess(request, { failClosed: true });
        if (hasNoBranchAccess(access)) {
            return NextResponse.json({
                view,
                orders: [],
                customers: [],
                names: {},
                coverage: [],
                branches: [],
                months: [],
                metrics: { orders: 0, customers: 0, orderTotal: 0, orderedQty: 0, quietCustomers: 0 },
                filters,
                submodules: WEB_SUBMODULES,
                restricted: true,
                message: "This account has no branch access. Ask an admin to assign branches.",
                window: { year, endDate: yearEndDate(year, now), recordSource: "CM", source: "customer-product-report" },
            }, NO_STORE);
        }

        const allowedBranchIds = access?.allBranches ? null : (access?.branchIds || []);
        const asOf = yearEndDate(year, now);
        const recordSource = (await MySqlService.customerProductYearReady(year)) ? "CM" : "SO";
        const window = { year, endDate: asOf, recordSource, source: recordSource === "SO" ? "sales-order" : "customer-product-report" };

        if (view === "full") {
            const prepared = await prepareYear(year, access, now);
            const report = scopedReport(prepared, year, branch, monthKeys);
            return NextResponse.json({
                orders: report.orders,
                names: prepared.names,
                coverage: prepared.coverage,
                syncedAt: prepared.syncedAt,
                filters,
                submodules: WEB_SUBMODULES,
                window: prepared.window,
            }, NO_STORE);
        }

        if (view === "customer") {
            const id = String(searchParams.get("id") || "").trim();
            if (!id) return NextResponse.json({ message: "Customer id is required." }, { status: 400, ...NO_STORE });
            const detail = await MySqlService.getCustomerMonitoringCustomerDetail({
                year, customerId: id, branchIds: branch, months: monthKeys, allowedBranchIds, itemClasses, orderTypes,
            });
            if (!detail) {
                return NextResponse.json({ message: "Customer was not found in this saved year." }, { status: 404, ...NO_STORE });
            }
            const [customer] = decorateCustomers([detail.summary], asOf);
            if (isOwnBranchCustomer({
                customerId: customer.customerId,
                customerName: customer.customerName || detail.record?.customerName || "",
            })) {
                return NextResponse.json({ message: "This account is one of our companies, not a customer." }, { status: 404, ...NO_STORE });
            }
            const months = (detail.months || []).map((row) => ({
                month: String(row.month || ""),
                orders: Number(row.orders) || 0,
                orderTotal: Number(row.orderTotal) || 0,
                orderedQty: Number(row.orderedQty) || 0,
                largestOrder: Number(row.largestOrder) || 0,
            }));
            return NextResponse.json({
                view,
                customer: {
                    ...customer,
                    largestOrder: months.reduce((highest, row) => Math.max(highest, row.largestOrder), 0),
                },
                record: detail.record,
                months,
                branches: (detail.branches || []).map((row) => ({
                    branchId: String(row.branchId || "UNASSIGNED").trim().toUpperCase() || "UNASSIGNED",
                    branchName: String(row.branchName || "").trim(),
                    orders: Number(row.orders) || 0,
                    orderTotal: Number(row.orderTotal) || 0,
                })),
                lines: (detail.lines || []).map((row) => ({
                    inventoryId: String(row.inventoryId || "").trim(),
                    itemClass: String(row.itemClass || "").trim(),
                    description: String(row.description || "").trim(),
                    isMachine: Number(row.isMachine) === 1,
                    qty: Number(row.qty) || 0,
                    amount: Number(row.amount) || 0,
                    lastDate: String(row.lastDate || "").slice(0, 10),
                    salesperson: String(row.salesperson || "").trim(),
                    createdBy: String(row.createdBy || "").trim(),
                })),
                lineMonths: detail.lineMonths || [],
                recordSource: detail.source === "SO" ? "SO" : "CM",
                orders: detail.orders.map((order) => ({
                    orderType: order.orderType,
                    orderNbr: order.orderNbr,
                    date: order.date,
                    status: order.status || "",
                    customerId: order.customerId,
                    customerName: customer.customerName,
                    branchIds: [order.branchId],
                    qty: Number(order.qty) || 0,
                    amount: Number(order.amount) || 0,
                    salesperson: String(order.salesperson || "").trim(),
                    createdBy: String(order.createdBy || "").trim(),
                })),
                orderCount: detail.orderCount,
                window,
            }, NO_STORE);
        }

        if (view === "orders") {
            const page = await MySqlService.getCustomerMonitoringOrderPage({
                year,
                branchIds: branch,
                months: monthKeys,
                allowedBranchIds,
                itemClasses,
                orderTypes,
                q,
                page: searchParams.get("page"),
                pageSize: searchParams.get("pageSize"),
            });
            return NextResponse.json({
                view,
                orders: page.rows.map((order) => ({
                    orderType: order.orderType,
                    orderNbr: order.orderNbr,
                    date: order.date,
                    status: order.status || "",
                    customerId: order.customerId,
                    customerName: isOwnBranchCustomer(order) ? "" : (order.customerName || ""),
                    branchIds: [order.branchId],
                    qty: Number(order.qty) || 0,
                    amount: Number(order.amount) || 0,
                    salesperson: String(order.salesperson || "").trim(),
                    createdBy: String(order.createdBy || "").trim(),
                })),
                page: page.page,
                pageSize: page.pageSize,
                totalCount: page.total,
                window,
                filters,
            }, NO_STORE);
        }

        const accessKey = access?.allBranches ? "*" : (access?.branchIds || []).map(normalizeBranchId).sort().join(",");
        if (view === "people") {
            const clients = await MySqlService.getCustomerMonitoringPeopleClients({
                year,
                branchIds: branch,
                months: monthKeys,
                allowedBranchIds,
                itemClasses,
                orderTypes,
            });
            return NextResponse.json({
                view: "people",
                salespersonClients: shapePeopleClients(clients.salespersonClients),
                creatorClients: shapePeopleClients(clients.creatorClients),
            }, NO_STORE);
        }
        if (view === "search") {
            const hits = await MySqlService.searchCustomerProductCustomers({
                q: searchParams.get("q") || "",
                allowedBranchIds,
            });
            return NextResponse.json({
                view: "search",
                customers: hits.map((row) => ({
                    ...row,
                    ownCompany: isOwnBranchCustomer({ customerId: row.customerId, customerName: row.customerName }),
                })),
            }, NO_STORE);
        }
        if (view === "compare") {
            const otherYears = comparisonYears(year, now);
            const priorYears = parseAgainstYears(searchParams.get("against"), otherYears, year);
            if (!priorYears.length) {
                return NextResponse.json({ compare: null, compares: [], comparisonYears: otherYears }, NO_STORE);
            }
            const compares = (await Promise.all(priorYears.map(async (priorYear) => {
                try {
                    const rollup = await rememberCustomerMonitoringYear(
                        `${priorYear}:picture:${accessKey}:${branch.join(",")}:${monthKeys.join(",")}:${itemClasses.join("|")}:${orderTypes.join("|")}`,
                        () => MySqlService.getCustomerMonitoringMonthRollup({
                            year: priorYear,
                            branchIds: branch,
                            months: monthKeys,
                            allowedBranchIds,
                            itemClasses,
                            orderTypes,
                        })
                    );
                    return shapeCompare(priorYear, rollup, itemClasses);
                } catch (err) {
                    console.warn("[Customer Monitoring] prior year", priorYear, err.message);
                    return null;
                }
            }))).filter(Boolean);
            return NextResponse.json({
                compare: compares[0] || null,
                compares,
                comparisonYears: otherYears,
            }, NO_STORE);
        }

        const board = await rememberCustomerMonitoringYear(
            `${year}:board:buyers:${accessKey}:${branch.join(",")}:${monthKeys.join(",")}:${itemClasses.join("|")}:${orderTypes.join("|")}`,
            () => MySqlService.getCustomerMonitoringBoard({ year, branchIds: branch, months: monthKeys, allowedBranchIds, itemClasses, orderTypes, includeClients: false })
        );
        const decorated = decorateCustomers(board.customers, asOf);
        const customers = decorated.filter((row) => !isOwnBranchCustomer(row));
        const sales = metricsFrom(decorated);
        const buyers = metricsFrom(customers);
        const documents = splitDocuments(board.documents || []);
        const coverage = (board.coverage || []).map((row) => ({
            month: `${year}-${String(row.month).padStart(2, "0")}`,
            complete: true,
            orders: Number(row.orders) || 0,
            syncedAt: row.syncedAt,
        }));
        const syncedAt = coverage.reduce((latest, row) => (row.syncedAt > latest ? row.syncedAt : latest), "");
        return NextResponse.json({
            view: "board",
            customersPacked: 1,
            customers: customers.map(packCustomer),
            houseAccounts: decorated
                .filter((row) => isOwnBranchCustomer(row))
                .map(packHouse),
            metrics: {
                orders: sales.orders,
                orderTotal: sales.orderTotal,
                orderedQty: sales.orderedQty,
                customers: buyers.customers,
                quietCustomers: buyers.quietCustomers,
                ...documents,
            },
            salespeople: shapeSalespeople(board.salespeople),
            creators: shapePeople(board.creators, "createdBy"),
            salespersonClients: board.salespersonClients?.length ? shapePeopleClients(board.salespersonClients) : [],
            creatorClients: board.creatorClients?.length ? shapePeopleClients(board.creatorClients) : [],
            peopleCoverage: shapePeopleCoverage(board.peopleCoverage),
            discount: shapeDiscount(board.discount),
            compare: null,
            branches: decorateBranches(board.branches),
            branchTotals: decorateBranches(board.branchTotals),
            months: fillMonths(year, board.months, board.coverage),
            yearMonths: fillMonths(year, board.yearMonths, board.coverage),
            itemClasses: (board.itemClasses || []).map((row) => ({
                itemClass: String(row.itemClass || "").trim(),
                lines: Number(row.lines) || 0,
                orderTotal: Number(row.orderTotal) || 0,
            })).filter((row) => row.itemClass),
            orderTypes: (board.orderTypes || []).map((row) => ({
                orderType: orderTypeKind(row.orderType),
                orders: Number(row.orders) || 0,
                orderTotal: Number(row.orderTotal) || 0,
            })).filter((row) => row.orderType),
            recordSource: board.source === "SO" ? "SO" : "CM",
            coverage,
            syncedAt,
            filters,
            submodules: WEB_SUBMODULES,
            window,
        }, NO_STORE);
    } catch (err) {
        console.error("[Customer Monitoring API]", err);
        return NextResponse.json({ message: err.message || "Could not load the Customer Product Report." }, { status: 502, ...NO_STORE });
    }
}
