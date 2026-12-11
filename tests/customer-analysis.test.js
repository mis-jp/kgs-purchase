import test from "node:test";
import assert from "node:assert/strict";
import { buildCustomerMonitoring } from "../lib/customer-monitoring.js";
import { buildBookBrief, buildCustomerAnalysis, buildCustomerProfile, buildPeopleReport, customerIsQuiet } from "../lib/customer-analysis.js";

test("analysis separates repeat clients, concentration, and months", () => {
    const report = buildCustomerMonitoring([
        { orderType: "SO", orderNbr: "A1", customerId: "BIG", date: "2026-03-01", orderTotal: 800, allocations: [{ branchId: "BCD", amount: 800, qty: 1 }] },
        { orderType: "SO", orderNbr: "A2", customerId: "BIG", date: "2026-04-01", orderTotal: 200, allocations: [{ branchId: "BCD", amount: 200, qty: 1 }] },
        { orderType: "SO", orderNbr: "B1", customerId: "ONCE", date: "2026-01-15", orderTotal: 100, allocations: [{ branchId: "BOH", amount: 100, qty: 1 }] },
    ], { BIG: { customerName: "Big Co" } }, "2026-11-27", { year: 2026 });
    const analysis = buildCustomerAnalysis(report, { metrics: { sold: 2, unsold: 8, machines: 10 }, families: [], customers: [{ customerId: "BIG" }] });
    assert.equal(analysis.repeatCustomers, 1);
    assert.equal(analysis.oneTimeCustomers, 1);
    assert.equal(analysis.topCustomers[0].customerId, "BIG");
    assert.ok(analysis.topShare > 0.9);
    assert.equal(analysis.bestMonth.month, "2026-03");
    assert.equal(analysis.suppliesOnly, 1);
});

test("largest customers leave out our own branches and companies", () => {
    const analysis = buildCustomerAnalysis({
        customers: [
            { customerId: "MAIN00008", customerName: "Kelin Graphics System Corp (MNL)", orders: 9, orderTotal: 9000 },
            { customerId: "SHOP", customerName: "Luis Herrera", orders: 2, orderTotal: 500 },
        ],
        metrics: { orderTotal: 9500, orders: 11, customers: 2, quietCustomers: 0 },
        months: [],
        branches: [],
    }, { metrics: {}, families: [], customers: [] });
    assert.equal(analysis.houseCustomers, 1);
    assert.equal(analysis.topCustomers.length, 1);
    assert.equal(analysis.topCustomers[0].customerId, "SHOP");
    assert.equal(analysis.topCustomers[0].customerName, "Luis Herrera");
    assert.ok(analysis.topShare > 0.99);
});

test("a customer profile reads rank, pace, follow-up, branches, and the supply gap", () => {
    const profile = buildCustomerProfile({
        year: 2026,
        customer: {
            customerId: "C1",
            customerName: "Luis Herrera",
            orders: 4,
            orderTotal: 1000,
            firstOrderDate: "2026-01-15",
            lastOrderDate: "2026-09-15",
            daysSinceLastOrder: 73,
            quiet: true,
            largestOrder: 700,
            branches: ["BCD"],
        },
        record: { customerStatus: "Active", customerClass: "LOCAL", email: "luis@shop.test", phone: "" },
        months: [
            { month: "2026-01", orders: 1, orderTotal: 700 },
            { month: "2026-03", orders: 1, orderTotal: 100 },
            { month: "2026-06", orders: 1, orderTotal: 100 },
            { month: "2026-09", orders: 1, orderTotal: 100 },
        ],
        branches: [{ branchId: "BCD", orders: 4, orderTotal: 1000 }],
        lines: [{ inventoryId: "M1", description: "DTF printer", amount: 800, isMachine: true }],
        lineMonths: ["2026-09"],
        book: { customers: 10, orderTotal: 5000, averageOrder: 200, rank: 2 },
        gap: {
            machines: [{ name: "DTF printer" }],
            missing: [{ id: "dtf-ink", label: "DTF ink", kind: "ink" }],
        },
    });
    const text = profile.paragraphs.join(" ");
    assert.match(text, /number 2 of 10/);
    assert.match(text, /20% of customer sales/);
    assert.match(text, /above the ₱200 average/);
    assert.match(text, /past the 45-day follow-up line/);
    assert.match(text, /75% lower/);
    assert.match(text, /at least 15% below/);
    assert.match(text, /spending is slowing/);
    assert.match(text, /one order carries the account/);
    assert.match(text, /All ₱1,000 is on selling branch BCD/);
    assert.match(text, /Email luis@shop\.test\. No phone is saved/);
    assert.match(text, /Item lines are saved for Sep 2026 only, so the product notes are that month/);
    assert.match(text, /DTF printer/);
    assert.match(text, /DTF ink/);
    assert.equal(profile.facts.find((fact) => fact.label === "Pace").value, "Slowing · Jun–Sep ₱200 vs Jan–Mar ₱800 · 75% lower");
    assert.equal(profile.months.length, 12);
});

test("a customer with no saved item lines does not invent a machine gap", () => {
    const profile = buildCustomerProfile({
        year: 2026,
        customer: {
            customerId: "C2",
            customerName: "Ana Cruz",
            orders: 1,
            orderTotal: 50,
            firstOrderDate: "2026-11-01",
            lastOrderDate: "2026-11-01",
            daysSinceLastOrder: 10,
            quiet: false,
        },
        record: { customerStatus: "Active", customerClass: "LOCAL", email: "", phone: "" },
        months: [{ month: "2026-11", orders: 1, orderTotal: 50 }],
        branches: [],
        lines: [],
        lineMonths: [],
        book: { customers: 4, orderTotal: 200, averageOrder: 50, rank: 1 },
        gap: null,
    });
    const text = profile.paragraphs.join(" ");
    assert.match(text, /the largest customer/);
    assert.match(text, /single completed order/);
    assert.match(text, /inside the 45-day follow-up window/);
    assert.match(text, /Item lines are not saved/);
    assert.match(text, /cannot say which machines, ink, or parts/);
    assert.doesNotMatch(text, /would normally pull|Machines on those lines/);
    assert.equal(profile.facts.find((fact) => fact.label === "Email").value, "None saved");
    assert.equal(profile.facts.find((fact) => fact.label === "Phone").value, "None saved");
});

test("a book brief separates customer sales, our companies, pace, and quiet accounts", () => {
    const brief = buildBookBrief({
        customers: [
            { customerId: "BIG", customerName: "Luis Herrera", orders: 3, orderTotal: 900, quiet: true, daysSinceLastOrder: 60 },
            { customerId: "SMALL", customerName: "Ana Cruz", orders: 1, orderTotal: 100, quiet: false, daysSinceLastOrder: 10 },
        ],
        houseAccounts: [
            { customerId: "MAIN00008", customerName: "Kelin Graphics System Corp (MNL)", orders: 2, orderTotal: 500 },
        ],
        months: [
            { month: "2026-01", orders: 1, orderTotal: 100 },
            { month: "2026-02", orders: 1, orderTotal: 200 },
            { month: "2026-03", orders: 2, orderTotal: 700 },
            { month: "2026-04", orders: 1, orderTotal: 500 },
        ],
        branches: [
            { branchId: "BCD", orders: 4, customers: 2, orderTotal: 1000 },
            { branchId: "MNL", orders: 2, customers: 1, orderTotal: 500 },
        ],
    }, { metrics: { machines: 10, sold: 4, unsold: 6, customers: 1 } });
    const text = brief.paragraphs.join(" ");
    assert.match(text, /2 customers/);
    assert.match(text, /₱1,000/);
    assert.match(text, /our own companies/);
    assert.match(text, /₱1,000\.00 \+ ₱500\.00 = ₱1,500\.00/);
    assert.match(text, /Selling branches add to ₱1,500\.00, the same completed sales/);
    assert.match(text, /300% higher/);
    assert.match(text, /at least 15% above/);
    assert.match(text, /this selection is rising/);
    assert.match(text, /Luis Herrera/);
    assert.match(text, /BCD is the leading selling branch/);
    assert.match(text, /4 of 10 machines sold/);
    assert.equal(brief.quietLeaders[0].customerId, "BIG");
    assert.equal(brief.quietLeaders.length, 1);
    assert.equal(brief.facts.find((fact) => fact.label === "Our companies").value, "₱500.00 · Kelin Graphics System Corp (MNL)");
    assert.equal(brief.facts.find((fact) => fact.label === "Adds up").value, "₱1,000.00 + ₱500.00 = ₱1,500.00");
    assert.equal(brief.facts.find((fact) => fact.label === "Selling branches").value, "₱1,500.00 · same completed sales · BCD, MNL");
    assert.equal(brief.companies[0].customerName, "Kelin Graphics System Corp (MNL)");
    assert.equal(brief.facts.find((fact) => fact.label === "Pace").value, "Rising · Mar–Apr ₱1,200 vs Jan–Feb ₱300 · 300% higher");
    assert.equal(brief.branches[0].branchId, "BCD");
    assert.match(brief.paragraphs.join(" "), /ordered more than once before they stopped/);
    assert.equal(brief.facts.find((fact) => fact.label === "Stopped returning").value, "1 · ₱900");
    assert.equal(brief.topCustomers[0].customerId, "BIG");
    assert.equal(brief.repeatQuiet, 1);
    assert.equal(brief.oneTimeCustomers, 1);
    assert.equal(brief.outsideSales, 1000);
    assert.equal(brief.repeatSales, 900);
    assert.equal(brief.oneTimeSales, 100);
    assert.equal(brief.paceChart.pace, "rising");
    assert.equal(brief.paceChart.early, 300);
    assert.equal(brief.paceChart.late, 1200);
    assert.equal(brief.paceChart.earlyLabel, "Jan–Feb");
    assert.equal(brief.paceChart.lateLabel, "Mar–Apr");
});

test("a book brief names months that are not saved", () => {
    const brief = buildBookBrief({
        year: 2026,
        asOf: "2026-03-31",
        coverage: [{ month: "2026-01" }, { month: "2026-03" }],
        customers: [],
        houseAccounts: [],
        months: [],
        branches: [],
    });
    assert.deepEqual(brief.missingMonths, ["Feb 2026"]);
    assert.equal(brief.facts.find((fact) => fact.label === "Months saved").value, "2 of 3");
    assert.match(brief.paragraphs.join(" "), /Feb 2026/);
});

test("a month filter does not warn about months left out of the selection", () => {
    const brief = buildBookBrief({
        year: 2026,
        asOf: "2026-03-31",
        coverage: [{ month: "2026-01" }, { month: "2026-03" }],
        monthKeys: ["01", "03"],
        customers: [],
        houseAccounts: [],
        months: [],
        branches: [],
    });
    assert.deepEqual(brief.missingMonths, []);
    assert.match(brief.paragraphs.join(" "), /selected month/);
});

test("follow-up days change who counts as quiet", () => {
    const row = { daysSinceLastOrder: 60, quiet: true };
    assert.equal(customerIsQuiet(row, 45), true);
    assert.equal(customerIsQuiet(row, 90), false);
    const brief = buildBookBrief({
        quietDays: 90,
        customers: [
            { customerId: "BIG", customerName: "Luis Herrera", orders: 3, orderTotal: 900, quiet: true, daysSinceLastOrder: 60 },
        ],
        houseAccounts: [],
        months: [],
        branches: [],
    });
    assert.equal(brief.quietCustomers, 0);
    assert.equal(brief.repeatQuiet, 0);
    assert.match(brief.paragraphs.join(" "), /last 90 days/);
    assert.equal(brief.quietDays, 90);
});

test("analysis uses customer sales and the selected follow-up line", () => {
    const analysis = buildCustomerAnalysis({
        customers: [
            { customerId: "BIG", customerName: "Luis Herrera", orders: 2, orderTotal: 800, daysSinceLastOrder: 60 },
            { customerId: "MAIN", customerName: "Kelin Graphics System Corp (MNL)", orders: 4, orderTotal: 4000, daysSinceLastOrder: 10 },
        ],
        metrics: { orderTotal: 4800, orders: 6, customers: 2, quietCustomers: 1 },
        months: [],
        branches: [],
    }, { metrics: {}, families: [], customers: [] }, { quietDays: 90 });
    assert.equal(analysis.averageOrder, 400);
    assert.equal(analysis.repeatShare, 1);
    assert.equal(analysis.quietCustomers, 0);
    assert.equal(analysis.quietDays, 90);
    assert.equal(analysis.houseCustomers, 1);
    assert.equal(analysis.paceChart, null);
});

test("analysis pace follows calendar order, not the order months were stored", () => {
    const analysis = buildCustomerAnalysis({
        customers: [],
        months: [
            { month: "2026-03", orders: 1, orderTotal: 700 },
            { month: "2026-01", orders: 1, orderTotal: 100 },
            { month: "2026-02", orders: 1, orderTotal: 200 },
            { month: "2026-04", orders: 1, orderTotal: 500 },
        ],
        branches: [],
    }, null);
    assert.equal(analysis.paceChart.pace, "rising");
    assert.equal(analysis.paceChart.early, 300);
    assert.equal(analysis.paceChart.late, 1200);
});

test("a book brief names a selling-branch gap instead of hiding it", () => {
    const brief = buildBookBrief({
        customers: [
            { customerId: "BIG", customerName: "Luis Herrera", orders: 1, orderTotal: 1000 },
        ],
        houseAccounts: [],
        months: [],
        branches: [{ branchId: "BCD", orders: 1, customers: 1, orderTotal: 800 }],
    });
    assert.equal(brief.facts.find((fact) => fact.label === "Selling branches").value, "₱800.00 · ₱200.00 short · BCD");
    assert.match(brief.paragraphs.join(" "), /₱200\.00 short of completed sales/);
});

test("people ranks salesperson and created by, and keeps their clients apart", () => {
    const report = buildPeopleReport({
        salespeople: [
            { name: "Ana Cruz", salesperson: "Ana Cruz", orders: 3, customers: 2, orderTotal: 800 },
            { name: "Ben Santos", salesperson: "Ben Santos", orders: 1, customers: 1, orderTotal: 200 },
        ],
        creators: [
            { name: "Ana Cruz", salesperson: "Ana Cruz", orders: 2, customers: 2, orderTotal: 500 },
        ],
        salespersonClients: [
            {
                name: "Ana Cruz",
                clients: [
                    { customerId: "BIG", customerName: "Luis Herrera", orders: 2, orderTotal: 700, ownCompany: false },
                    { customerId: "MAIN", customerName: "Kelin Graphics System Corp (MNL)", orders: 1, orderTotal: 100, ownCompany: true },
                ],
            },
        ],
        creatorClients: [
            {
                name: "Ana Cruz",
                clients: [
                    { customerId: "BIG", customerName: "Luis Herrera", orders: 2, orderTotal: 500, ownCompany: false },
                ],
            },
        ],
        coverage: {
            salespersonNamed: 1000,
            salespersonBlank: 500,
            createdByNamed: 500,
            createdByBlank: 1000,
            orderTotal: 1500,
        },
    });
    assert.equal(report.available, true);
    assert.equal(report.salespeople[0].name, "Ana Cruz");
    assert.equal(report.salespeople[0].rank, 1);
    assert.equal(report.salespeople[0].clients[0].customerId, "BIG");
    assert.equal(report.salespeople[0].companySales, 100);
    assert.equal(report.salespeople[0].customerSales, 700);
    assert.equal(report.compared[0].name, "Ana Cruz");
    assert.equal(report.compared[0].difference, 300);
    assert.equal(report.facts.find((fact) => fact.label === "Salesperson adds up").value, "₱1,000.00 + ₱500.00 = ₱1,500.00");
    assert.equal(report.facts.find((fact) => fact.label === "Created by adds up").value, "₱500.00 + ₱1,000.00 = ₱1,500.00");
    assert.deepEqual(report.splits, [
        { label: "Salesperson", named: 1000, blank: 500 },
        { label: "Created by", named: 500, blank: 1000 },
    ]);
    const text = report.paragraphs.join(" ");
    assert.match(text, /counts those invoices twice/);
    assert.match(text, /Ana Cruz/);
    assert.match(text, /more as salesperson/);
});

test("a sales-order year has no salesperson or created-by column", () => {
    const report = buildPeopleReport({ coverage: null });
    assert.equal(report.available, false);
    assert.match(report.paragraphs.join(" "), /sales orders/);
    assert.equal(report.salespeople.length, 0);
});
