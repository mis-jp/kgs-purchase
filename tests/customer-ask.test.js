import test from "node:test";
import assert from "node:assert/strict";
import { answerCustomerQuestion } from "../lib/customer-ask.js";

const customers = [
    { customerId: "BIG", customerName: "Big Co", orders: 4, orderTotal: 800, lastOrderDate: "2026-11-01", daysSinceLastOrder: 10, quiet: false },
    { customerId: "OLD", customerName: "Old Press", orders: 1, orderTotal: 100, lastOrderDate: "2026-01-02", daysSinceLastOrder: 200, quiet: true },
];

test("follow-up answers from quiet customers and opens that list", () => {
    const answer = answerCustomerQuestion("who needs follow-up", {
        year: 2026,
        customers,
        metrics: { orders: 5, customers: 2, orderTotal: 900, quietCustomers: 1 },
    });
    assert.equal(answer.title, "Follow-up");
    assert.match(answer.summary, /1 of 2/);
    assert.equal(answer.rows[0].id, "OLD");
    assert.equal(answer.action.segment, "followup");
    assert.equal(answer.action.tab, "customers");
});

test("a customer name returns that customer's sales", () => {
    const answer = answerCustomerQuestion("big co", { year: 2026, customers, metrics: { orders: 5, customers: 2, orderTotal: 900 } });
    assert.equal(answer.rows[0].id, "BIG");
    assert.match(answer.summary, /BIG/);
});

test("largest customers skip our own branches", () => {
    const answer = answerCustomerQuestion("largest customers", {
        year: 2026,
        customers: [
            { customerId: "MAIN00008", customerName: "Kelin Graphics System Corp (MNL)", orders: 10, orderTotal: 5000 },
            ...customers,
        ],
        metrics: { orders: 15, customers: 3, orderTotal: 5900 },
    });
    assert.equal(answer.rows[0].id, "BIG");
    assert.equal(answer.rows.some((row) => row.id === "MAIN00008"), false);
    assert.match(answer.summary, /our own companies/);
});

test("an empty selection does not invent totals", () => {
    const answer = answerCustomerQuestion("largest customers", { year: 2024, customers: [], metrics: {} });
    assert.match(answer.summary, /Nothing is saved for 2024/);
    assert.equal(answer.rows.length, 0);
});
