import test from "node:test";
import assert from "node:assert/strict";
import { buildMachineCoverage, isCatalogMachine } from "../lib/machines.js";

test("machine catalog keeps equipment and drops pads, tools, and heaters", () => {
    assert.equal(isCatalogMachine({ itemClass: "UVPRINTER", name: "HandTop Hybrid HT1600" }), true);
    assert.equal(isCatalogMachine({ itemClass: "ECOEPSON", name: "Smart DTF Powder Shaker C650" }), true);
    assert.equal(isCatalogMachine({ itemClass: "HEAT PRESS", name: "Silica Gel Pad" }), false);
    assert.equal(isCatalogMachine({ itemClass: "FLATBED CU", name: "PTK Tool Suit" }), false);
    assert.equal(isCatalogMachine({ itemClass: "FLATBED CU", name: "IECHO BK-1311 Flatbed Cutter" }), true);
    assert.equal(isCatalogMachine({ itemClass: "SOLVENTPR", name: "Infrared fan Heater" }), false);
    assert.equal(isCatalogMachine({ itemClass: "CONSUMABLE", name: "Ink" }), false);
});

test("a customer sees machines bought and every catalog machine not bought", () => {
    const catalog = [
        { inventoryId: "UV1", name: "UV One", itemClass: "UVPRINTER" },
        { inventoryId: "LS1", name: "Laser One", itemClass: "LASERMACH" },
        { inventoryId: "PAD", name: "Silica Gel Pad", itemClass: "HEAT PRESS" },
    ];
    const report = buildMachineCoverage(catalog, [
        { inventoryId: "UV1", customerId: "ACME", qty: 1, amount: 800, date: "2026-02-01", branchId: "BCD", orderNbr: "1" },
        { inventoryId: "UV1", customerId: "ACME", qty: 1, amount: 200, date: "2026-03-01", branchId: "BOH", orderNbr: "2" },
    ], { branchIds: ["BCD"] });

    assert.equal(report.metrics.machines, 2);
    assert.equal(report.customers.length, 1);
    assert.equal(report.customers[0].boughtCount, 1);
    assert.equal(report.customers[0].bought[0].amount, 800);
    assert.equal(report.customers[0].missingCount, 1);
    assert.equal(report.customers[0].missing[0].inventoryId, "LS1");
    assert.equal(report.unsold[0].inventoryId, "LS1");
    const extra = buildMachineCoverage(catalog, [
        { inventoryId: "NEW1", description: "New Printer", customerId: "ACME", qty: 1, amount: 10, date: "2026-01-02", branchId: "BCD" },
    ]);
    assert.equal(extra.unlisted.length, 1);
    assert.equal(extra.customers[0].bought[0].inventoryId, "NEW1");
});

test("branch companies are not listed as machine clients", () => {
    const catalog = [
        { inventoryId: "UV1", name: "UV One", itemClass: "UVPRINTER" },
    ];
    const report = buildMachineCoverage(catalog, [
        { inventoryId: "UV1", customerId: "MAIN00008", customerName: "Kelin Graphics System Corp (MNL)", qty: 1, amount: 800, date: "2026-02-01", branchId: "MNL" },
        { inventoryId: "UV1", customerId: "ACME", customerName: "Luis Herrera", qty: 1, amount: 100, date: "2026-03-01", branchId: "MNL" },
    ]);
    assert.equal(report.metrics.sold, 1);
    assert.equal(report.customers.length, 1);
    assert.equal(report.customers[0].customerId, "ACME");
    assert.equal(report.machines[0].customers, 1);
});
