import test from "node:test";
import assert from "node:assert/strict";
import { buildSupplyGap, machineKind, summarizeSupplies } from "../lib/supply-gap.js";
import { isOwnBranchCustomer } from "../lib/customer-monitoring.js";

test("house accounts are the branch companies, not a walk-up buyer", () => {
    assert.equal(isOwnBranchCustomer({ customerName: "Kelin Graphics System Corp (MNL)" }), true);
    assert.equal(isOwnBranchCustomer({ customerName: "Maximma Graphics System Corp. (DVO)" }), true);
    assert.equal(isOwnBranchCustomer({ customerName: "Maxmma Graphics System Corp. (DVO)" }), true);
    assert.equal(isOwnBranchCustomer({ customerName: "APOLLOMAX GRAPHICS DISTRIBUTION CORP. (ILO)" }), true);
    assert.equal(isOwnBranchCustomer({ customerName: "Main" }), true);
    assert.equal(isOwnBranchCustomer({ customerName: "Luis Herrera" }), false);
    assert.equal(isOwnBranchCustomer({ customerName: "Kelin Printing Services" }), false);
});

test("a DTF owner who bought film still shows the ink and the print heads they skipped", () => {
    assert.equal(machineKind({ name: "Smart DTF RJ24-2002-i3200 6ft.", family: "Printer" }), "dtf");
    assert.equal(machineKind({ name: "Smart SJ21i 2002S-i3200 6ft.", family: "Printer" }), "printer");
    const coverage = {
        machines: [
            { inventoryId: "DTF1", name: "Smart DTF RJ24", family: "Printer", qty: 1, amount: 1000 },
            { inventoryId: "LS1", name: "Laser One", family: "Laser", qty: 0, amount: 0 },
        ],
        customers: [{
            customerId: "ACME",
            bought: [{ inventoryId: "DTF1", name: "Smart DTF RJ24", family: "Printer", qty: 1, amount: 1000, lastDate: "2026-03-01" }],
        }],
    };
    const gap = buildSupplyGap({
        customers: [{ customerId: "ACME", customerName: "Acme Print", orders: 2, lastOrderDate: "2026-11-02" }],
        coverage,
        purchases: [
            { customerId: "ACME", inventoryId: "FILM", name: "DTF Film", itemClass: "DTFCONSU", qty: 2, amount: 80, lastDate: "2026-04-01" },
            { customerId: "OTHER", inventoryId: "INK1", name: "DTF Ink Cyan", itemClass: "DTFINK", qty: 4, amount: 200, lastDate: "2026-05-01" },
            { customerId: "OTHER", inventoryId: "HEAD", name: "i3200 Print Head", itemClass: "PRINTHEAD", qty: 1, amount: 500, lastDate: "2026-05-02" },
        ],
    });
    const client = gap.clients[0];
    assert.equal(client.customerName, "Acme Print");
    assert.equal(client.supplies.length, 1);
    assert.deepEqual(client.missing.map((group) => group.id), ["dtf-ink", "print-parts"]);
    assert.equal(client.missing[0].items[0].name, "DTF Ink Cyan");
    assert.equal(client.missingFamilies.some((group) => group.family === "Laser"), true);
    assert.equal(gap.machines[0].inventoryId, "DTF1");
    assert.deepEqual(gap.machines[0].owners[0].missing.map((group) => group.id), ["dtf-ink", "print-parts"]);
});

test("parts and consumables are totaled apart from the machines", () => {
    const summary = summarizeSupplies({
        coverage: {
            customers: [{
                customerId: "ACME",
                bought: [{ inventoryId: "DTF1", name: "Smart DTF RJ24", family: "Printer" }],
            }],
        },
        purchases: [
            { customerId: "ACME", inventoryId: "FILM", itemClass: "DTFCONSU", qty: 2, amount: 80 },
            { customerId: "OTHER", inventoryId: "INK1", itemClass: "DTFINK", qty: 4, amount: 200 },
            { customerId: "OTHER", inventoryId: "HEAD", itemClass: "PRINTHEAD", qty: 1, amount: 500 },
        ],
    });
    assert.equal(summary.media.amount, 80);
    assert.equal(summary.ink.amount, 200);
    assert.equal(summary.parts.amount, 500);
    assert.equal(summary.consumables.amount, 280);
    assert.equal(summary.ink.missing, 1);
    assert.equal(summary.parts.missing, 1);
    assert.equal(summary.media.missing, 0);
    assert.equal(summary.consumables.missing, 1);
    assert.equal(summary.leading.label, "Print heads and nozzles");
    assert.equal(summary.leading.kind, "parts");
    assert.equal(summary.missingAny, 1);
});
