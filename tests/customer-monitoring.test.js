import test from "node:test";
import assert from "node:assert/strict";
import { buildCustomerMonitoring, QUIET_AFTER_DAYS, branchFromSalesOrderNumber, comparisonYears, isOwnBranchCustomer, monthsWithCoverage, packCustomer, packHouse, parseAgainstYears, parseQuietDays, shapePeople, shapePeopleClients, shapePeopleCoverage, splitDocuments, unpackBoard, unpackCustomer } from "../lib/customer-monitoring.js";
import { pathAllowedForUser } from "../lib/module-access.js";

test("completed orders roll up by customer, type, and quiet recency", () => {
    const report = buildCustomerMonitoring([
        { orderType: "SO", customerId: "ACME", date: "2026-11-01", orderTotal: 1000, orderedQty: 4 },
        { orderType: "SO", customerId: "ACME", date: "2026-08-01", orderTotal: 500, orderedQty: 2 },
        { orderType: "CM", customerId: "OLD", date: "2026-06-01", orderTotal: 200, orderedQty: 1 },
    ], {
        ACME: { customerName: "Acme Trading", customerStatus: "Active" },
    }, "2026-11-26");

    assert.equal(report.metrics.orders, 3);
    assert.equal(report.metrics.customers, 2);
    assert.equal(report.metrics.orderTotal, 1700);
    assert.equal(report.customers[0].customerId, "ACME");
    assert.equal(report.customers[0].customerName, "Acme Trading");
    assert.equal(report.customers[0].orders, 2);
    assert.equal(report.customers[0].averageOrder, 750);
    assert.equal(report.customers[0].lastOrderDate, "2026-11-01");
    assert.equal(report.customers[0].quiet, false);
    assert.equal(report.quietCustomers.length, 1);
    assert.equal(report.quietCustomers[0].customerId, "OLD");
    assert.ok(report.quietCustomers[0].daysSinceLastOrder >= QUIET_AFTER_DAYS);
    assert.deepEqual(report.orderTypes.map((row) => row.orderType), ["SO", "CM"]);
});

test("branch portions add back to the order and a selection does not double count", () => {
    const orders = [{
        orderType: "SO",
        orderNbr: "1",
        customerId: "ACME",
        date: "2026-03-02",
        orderTotal: 1000,
        allocations: [
            { branchId: "MANILA", amount: 600, qty: 2 },
            { branchId: "CDO", amount: 400, qty: 1 },
        ],
    }, {
        orderType: "SO",
        orderNbr: "2",
        customerId: "ACME",
        date: "2026-01-15",
        orderTotal: 250,
        allocations: [{ branchId: "MANILA", amount: 250, qty: 1 }],
    }];
    const all = buildCustomerMonitoring(orders, {}, "2026-11-26", { year: 2026 });
    assert.equal(all.metrics.orderTotal, 1250);
    assert.equal(all.metrics.orders, 2);
    assert.equal(all.branches.find((row) => row.branchId === "MANILA").orderTotal, 850);
    assert.equal(all.branches.find((row) => row.branchId === "CDO").orderTotal, 400);
    assert.equal(all.months[0].orderTotal, 250);
    assert.equal(all.months[2].orderTotal, 1000);
    assert.equal(all.months.length, 12);

    const manila = buildCustomerMonitoring(orders, {}, "2026-11-26", { year: 2026, branchIds: ["manila"] });
    assert.equal(manila.metrics.orderTotal, 850);
    assert.equal(manila.metrics.orders, 2);
    assert.equal(manila.orders[0].amount + manila.orders[1].amount, 850);

    const both = buildCustomerMonitoring(orders, {}, "2026-11-26", { year: 2026, branchIds: ["MANILA", "CDO"] });
    assert.equal(both.metrics.orderTotal, 1250);
});

test("branch accounts are not listed as customers", () => {
    assert.equal(isOwnBranchCustomer({ customerName: "WARAYNON TACTICAL SUPPLY" }), true);
    assert.equal(isOwnBranchCustomer({ customerName: "Main" }), true);
    assert.equal(isOwnBranchCustomer({ customerName: "Kelin Graphics System Corp (MNL)" }), true);
    assert.equal(isOwnBranchCustomer({ customerName: "Kelin ECommerce" }), true);
    assert.equal(isOwnBranchCustomer({ customerName: "Acme Trading" }), false);
    assert.equal(isOwnBranchCustomer({ customerName: "Shopee_Kelin" }), false);
    assert.equal(isOwnBranchCustomer({ customerName: "Lazada_Kelin" }), false);
    assert.equal(isOwnBranchCustomer({ customerName: "Tiktok Kelin" }), false);
    assert.equal(isOwnBranchCustomer({ customerName: "Shopee_Digital Printing" }), false);

    const report = buildCustomerMonitoring([
        { orderType: "SO", customerId: "TAC00617", customerName: "WARAYNON TACTICAL SUPPLY", date: "2026-10-23", orderTotal: 400, orderedQty: 1, branchId: "TAC" },
        { orderType: "SO", customerId: "ACME", customerName: "Acme Trading", date: "2026-10-01", orderTotal: 100, orderedQty: 1, branchId: "TAC" },
    ], {}, "2026-11-26");

    assert.equal(report.metrics.orders, 2);
    assert.equal(report.metrics.orderTotal, 500);
    assert.equal(report.metrics.customers, 1);
    assert.deepEqual(report.customers.map((row) => row.customerId), ["ACME"]);
    assert.equal(report.branches.find((row) => row.branchId === "TAC").customers, 1);
});

test("sales order number series is the branch", () => {
    assert.equal(branchFromSalesOrderNumber("BCD2600001"), "BCD");
    assert.equal(branchFromSalesOrderNumber("000001"), "UNASSIGNED");
});

test("document split, follow-up days, and unsaved months stay explicit", () => {
    assert.equal(parseQuietDays("60"), 60);
    assert.equal(parseQuietDays("15"), 45);
    assert.deepEqual(splitDocuments([
        { orderType: "SO", orders: 4, orderTotal: 1000 },
        { orderType: "CM", orders: 1, orderTotal: 80 },
    ]), { salesOrders: 4, salesTotal: 1000, creditOrders: 1, creditTotal: 80 });
    const months = monthsWithCoverage(2026, [{ month: "2026-01", orders: 2, orderTotal: 50, orderedQty: 1 }], [{ month: 1 }]);
    assert.equal(months[0].saved, true);
    assert.equal(months[1].saved, false);
    assert.equal(months[1].orders, 0);
});

test("salesperson and created-by rows keep every name and flag our companies", () => {
    const people = shapePeople([
        { person: "Ben Santos", orders: 1, customers: 1, orderTotal: 50 },
        { salesperson: "Ana Cruz", orders: 2, customers: 1, orderTotal: 80 },
        { salesperson: "  ", orders: 1, customers: 1, orderTotal: 10 },
    ]);
    assert.deepEqual(people.map((row) => row.name), ["Ana Cruz", "Ben Santos"]);
    const clients = shapePeopleClients([
        { person: "Ana Cruz", customerId: "MAIN", customerName: "Kelin Graphics System Corp (MNL)", orders: 1, orderTotal: 40 },
        { person: "Ana Cruz", customerId: "SHOP", customerName: "Luis Herrera", orders: 1, orderTotal: 90 },
    ]);
    assert.equal(clients[0].clients[0].customerId, "SHOP");
    assert.equal(clients[0].clients[1].ownCompany, true);
    assert.equal(shapePeopleCoverage(null), null);
    assert.equal(shapePeopleCoverage({ salespersonNamed: 10, salespersonBlank: 2, createdByNamed: 8, createdByBlank: 4, orderTotal: 12 }).orderTotal, 12);
});

test("against accepts every other year the reader selects", () => {
    const around2026 = comparisonYears(2026, new Date("2026-06-01T00:00:00Z"));
    assert.deepEqual(around2026, [2025, 2024, 2023, 2022, 2021]);
    assert.deepEqual(parseAgainstYears("", around2026, 2026), [2025]);
    assert.deepEqual(parseAgainstYears("2021,2024,2024,2026", around2026, 2026), [2024, 2021]);
    assert.deepEqual(parseAgainstYears("2019", around2026, 2026), [2025]);
    const around2021 = comparisonYears(2021, new Date("2026-06-01T00:00:00Z"));
    assert.deepEqual(around2021, [2026, 2025, 2024, 2023, 2022]);
    assert.deepEqual(parseAgainstYears("", around2021, 2021), []);
    assert.deepEqual(parseAgainstYears("2026,2023,2021", around2021, 2021), [2026, 2023]);
});

test("a packed customer list keeps the fields the page reads", () => {
    const packed = packCustomer({
        customerId: "ACME",
        customerName: "Acme Trading",
        orders: 2,
        orderTotal: 1500,
        orderedQty: 6,
        lastOrderDate: "2023-11-02",
        daysSinceLastOrder: 40,
        branches: ["MNL", "CEB"],
        orderTypes: ["SO"],
        salespeople: "Ana",
        createdBy: "Ben",
        customerStatus: "Active",
        firstOrderDate: "2023-01-15",
    });
    const row = unpackCustomer(packed);
    assert.equal(row.customerId, "ACME");
    assert.deepEqual(row.branches, ["MNL", "CEB"]);
    assert.deepEqual(row.orderTypes, ["SO"]);
    assert.equal(row.daysSinceLastOrder, 40);
    assert.equal(row.salespeople, "Ana");
    const board = unpackBoard({
        customersPacked: 1,
        customers: [packed],
        houseAccounts: [packHouse({ customerId: "KELIN", customerName: "Kelin", orders: 1, orderTotal: 10, lastOrderDate: "2023-02-01", salespeople: "", createdBy: "" })],
    });
    assert.equal(board.customers[0].customerName, "Acme Trading");
    assert.equal(board.houseAccounts[0].customerId, "KELIN");
    assert.equal(JSON.stringify(packed).includes("customerName"), false);
});

test("customer monitoring is its own module", () => {
    const user = { role: "user", allowedModules: ["customer-monitoring"] };
    assert.equal(pathAllowedForUser(user, "/customer-monitoring"), true);
    assert.equal(pathAllowedForUser(user, "/api/customer-monitoring"), true);
    assert.equal(pathAllowedForUser(user, "/api/mobile/customer-monitoring/notifications"), true);
    assert.equal(pathAllowedForUser(user, "/sales"), false);
});
