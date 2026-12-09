import test from "node:test";
import assert from "node:assert/strict";
import { isFullPoLineSnapshot, mapAcumaticaPoDetailLines } from "../lib/po-detail-sync.js";

function line(lineNbr, inventoryId, extra = {}) {
    return {
        LineNbr: { value: lineNbr },
        InventoryID: { value: inventoryId },
        OrderQty: { value: 10 },
        UOM: { value: "SHEET" },
        WarehouseID: { value: "LAUNION" },
        BranchID: { value: "LAUNION" },
        LineDescription: { value: inventoryId },
        Cancelled: { value: false },
        Completed: { value: false },
        ...extra,
    };
}

test("PO snapshot keeps Acumatica line numbers and drops cancelled lines", () => {
    const snap = mapAcumaticaPoDetailLines({
        Details: [
            line(1, "110101001001000"),
            line(4, "130401101150127", { Cancelled: { value: true }, OrderQty: { value: 99 } }),
            line(95, "138101008023030", { OrderQty: { value: 10 } }),
            line(96, "138101008011030"),
            line(97, "138101008021030", { OrderQty: { value: 7 } }),
        ],
    }, "LAUP260059");

    assert.equal(isFullPoLineSnapshot(snap), true);
    assert.deepEqual(snap.lines.map((l) => l.line_nbr), [1, 95, 96, 97]);
    assert.deepEqual(snap.lines.map((l) => l.inventory_id), [
        "110101001001000",
        "138101008023030",
        "138101008011030",
        "138101008021030",
    ]);
    assert.equal(snap.lines.at(-1).qty, 7);
    assert.equal(snap.lines[0].warehouse_id, "LAUNION");
    assert.equal(snap.lines.every((l) => l.order_nbr === "LAUP260059"), true);
});

test("a payload with no line numbers is not allowed to replace the saved PO", () => {
    const snap = mapAcumaticaPoDetailLines({
        Details: [{ InventoryID: { value: "138101008023030" }, OrderQty: { value: 10 } }],
    }, "TACP260001");
    assert.equal(snap.lines.length, 0);
    assert.equal(snap.unnumbered, 1);
    assert.equal(isFullPoLineSnapshot(snap), false);
});

test("missing Details is not an empty PO", () => {
    const snap = mapAcumaticaPoDetailLines({ OrderNbr: { value: "LAUP260059" } }, "LAUP260059");
    assert.equal(snap.detailsFetched, false);
    assert.equal(isFullPoLineSnapshot(snap), false);
});
