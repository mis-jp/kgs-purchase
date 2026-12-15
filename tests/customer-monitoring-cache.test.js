import test from "node:test";
import assert from "node:assert/strict";
import {
    customerMonitoringCacheHash,
    customerMonitoringCacheParts,
    singleFlight,
} from "../lib/customer-monitoring-cache.js";

test("cache identity ignores filter order and keeps all-branch access distinct", () => {
    const left = customerMonitoringCacheParts({
        branchIds: ["cebu", "MAIN"],
        months: ["2023-03", "01"],
        itemClasses: ["ink", "INK"],
        orderTypes: ["so", "CM"],
    });
    const right = customerMonitoringCacheParts({
        branchIds: ["MAIN", "CEBU"],
        months: ["01", "03"],
        itemClasses: ["INK"],
        orderTypes: ["CM", "SO"],
    });
    assert.deepEqual(left, right);
    assert.equal(
        customerMonitoringCacheHash("board", 2023, left),
        customerMonitoringCacheHash("board", 2023, right)
    );
    const open = customerMonitoringCacheParts({ allowedBranchIds: null });
    const locked = customerMonitoringCacheParts({ allowedBranchIds: [] });
    assert.notEqual(
        customerMonitoringCacheHash("board", 2023, open),
        customerMonitoringCacheHash("board", 2023, locked)
    );
});

test("one board compute is shared by overlapping requests", async () => {
    let runs = 0;
    const loader = () => new Promise((resolve) => {
        runs += 1;
        setTimeout(() => resolve({ customers: runs }), 20);
    });
    const [first, second] = await Promise.all([
        singleFlight("2023:board", loader),
        singleFlight("2023:board", loader),
    ]);
    assert.equal(runs, 1);
    assert.deepEqual(first, { customers: 1 });
    assert.deepEqual(second, { customers: 1 });
    const third = await singleFlight("2023:board", loader);
    assert.equal(runs, 2);
    assert.deepEqual(third, { customers: 2 });
});
