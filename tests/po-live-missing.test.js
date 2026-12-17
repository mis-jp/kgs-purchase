import test from "node:test";
import assert from "node:assert/strict";
import { missingPurchaseOrderNbrs } from "../lib/po-live-missing.js";

test("recent purchase orders missing from MySQL are the ones still to copy", () => {
    assert.deepEqual(
        missingPurchaseOrderNbrs(
            ["ODNP260088", "ODNP260089", "ODNP260087", "odnp260088"],
            ["ODNP260087", "TACP260190"]
        ),
        ["ODNP260088", "ODNP260089"]
    );
});
