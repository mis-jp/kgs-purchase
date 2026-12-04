import test from "node:test";
import assert from "node:assert/strict";
import { buildMobileNotifications, filterCustomers, filterMachines, filterOrders, pageSlice, parseMonthFilter, MOBILE_SUBMODULES } from "../lib/mobile-monitoring.js";

test("mobile notifications cover an unsaved year and quiet clients", () => {
    const empty = buildMobileNotifications({
        year: 2026,
        now: new Date("2026-11-27T00:00:00Z"),
    });
    assert.equal(empty[0].type, "sync");
    assert.match(empty[0].title, /not saved/);

    const notes = buildMobileNotifications({
        year: 2026,
        syncedAt: "2026-11-27T02:00:00",
        coverage: [{ month: "2026-11" }],
        report: {
            quietCustomers: [
                { customerId: "A", customerName: "Alpha", lastOrderDate: "2026-01-01", daysSinceLastOrder: 300 },
            ],
        },
        unsoldMachines: 4,
        machineCount: 10,
        now: new Date("2026-11-27T00:00:00Z"),
    });
    assert.equal(notes.some((row) => row.type === "sync" && row.count > 0), true);
    assert.equal(notes.some((row) => row.type === "quiet_customer" && row.customerId === "A"), true);
    assert.equal(notes.some((row) => row.type === "machines" && row.count === 4), true);
});

test("filters keep month, quiet clients, and machine views", () => {
    assert.equal(parseMonthFilter("3", 2026), "2026-03");
    assert.equal(parseMonthFilter("2026-11", 2026), "2026-11");
    assert.equal(parseMonthFilter("13", 2026), null);
    assert.equal(parseMonthFilter("", 2026), "");

    const customers = filterCustomers({
        all: [{ customerId: "A", customerName: "Alpha" }, { customerId: "B", customerName: "Beta" }],
        quiet: [{ customerId: "B", customerName: "Beta" }],
    }, { quiet: true, q: "be" });
    assert.deepEqual(customers.map((row) => row.customerId), ["B"]);

    const orders = filterOrders([
        { orderNbr: "BCD1", customerId: "A" },
        { orderNbr: "BOH2", customerId: "B" },
    ], { quiet: true, quietIds: ["B"], q: "" }, {});
    assert.deepEqual(orders.map((row) => row.orderNbr), ["BOH2"]);

    const machines = filterMachines({
        filters: { mode: "unsold", family: "Printer", q: "" },
        machines: {
            machines: [],
            unsold: [
                { inventoryId: "P1", name: "One", family: "Printer", customers: 0, qty: 0, amount: 0, orders: 0, lastDate: "" },
                { inventoryId: "H1", name: "Heat", family: "Heat press", customers: 0, qty: 0, amount: 0, orders: 0, lastDate: "" },
            ],
        },
    });
    assert.deepEqual(machines.map((row) => row.inventoryId), ["P1"]);
    assert.equal(MOBILE_SUBMODULES.some((row) => row.id === "analysis"), true);
    assert.equal(MOBILE_SUBMODULES.some((row) => row.id === "machines"), true);
    assert.equal(MOBILE_SUBMODULES.some((row) => row.id === "ai" && row.status === "waiting"), true);
});

test("mobile pages stay inside the list", () => {
    const page = pageSlice([1, 2, 3, 4, 5], 2, 2);
    assert.deepEqual(page.rows, [3, 4]);
    assert.equal(page.hasMore, true);
    assert.equal(page.totalCount, 5);
});
