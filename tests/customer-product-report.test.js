import test from "node:test";
import assert from "node:assert/strict";
import { orderTypeKind, orderTypeLabel } from "../lib/customer-monitoring.js";
import {
    acumaticaReportDate,
    branchIdFromInvoice,
    classifyProductLine,
    customerKey,
    excelSerialToIso,
    lineFromRowXml,
    linesFromProductXml,
    parseReportDate,
    reportDateSlices,
    productMonthFingerprint,
    productReportRequestBody,
} from "../lib/customer-product-report.js";

test("excel serial dates stay on the calendar day from the report", () => {
    assert.equal(excelSerialToIso(44927), "2023-01-01");
    assert.equal(excelSerialToIso(46364), "2026-12-08");
    assert.equal(parseReportDate("12/8/2026"), "2026-12-08");
    assert.equal(acumaticaReportDate("2026-12-08"), "12/8/2026 12:00:00 AM");
});

test("invoice prefix is the branch code and the customer name is the key", () => {
    assert.equal(branchIdFromInvoice("TAC2611729", "Tacloban"), "TAC");
    assert.equal(branchIdFromInvoice("2611729", "Tacloban"), "TACLOBAN");
    assert.equal(customerKey("  Know   Well "), "Know Well");
});

test("a product report row keeps price, discount, class, and branch", () => {
    const xml = `<row r="2"><c r="a2" t="inlineStr"><is><t>Tacloban</t></is></c><c r="b2" t="n"><v>46364</v></c><c r="c2" t="inlineStr"><is><t>TAC2611729</t></is></c><c r="d2" t="inlineStr"><is><t>SO</t></is></c><c r="e2" t="inlineStr"><is><t>Know Well</t></is></c><c r="f2" t="inlineStr"><is><t>M21 Yellow (i3200)</t></is></c><c r="g2" t="n"><v>1000</v></c><c r="h2" t="n"><v>1</v></c><c r="i2" t="n"><v>0</v></c><c r="j2" t="inlineStr"><is><t>Eco-Solvent</t></is></c><c r="k2" t="n"><v>1000</v></c><c r="l2" t="inlineStr"><is><t>Jastine Cabanza</t></is></c><c r="m2" t="inlineStr"><is><t>Jastine Cabanza</t></is></c></row>`;
    const line = lineFromRowXml(xml);
    assert.equal(line.branchId, "TAC");
    assert.equal(line.branchName, "Tacloban");
    assert.equal(line.date, "2026-12-08");
    assert.equal(line.invoiceRef, "TAC2611729");
    assert.equal(line.orderType, "SO");
    assert.equal(orderTypeKind("Credit Memo"), "CM");
    assert.equal(orderTypeKind("CM"), "CM");
    assert.equal(orderTypeKind(""), "");
    assert.equal(orderTypeLabel("SO"), "SO · Sales order");
    assert.equal(orderTypeLabel("CM"), "CM · Credit memo");
    assert.equal(line.customerKey, "Know Well");
    assert.equal(line.product, "M21 Yellow (i3200)");
    assert.equal(line.unitPrice, 1000);
    assert.equal(line.itemClass, "Eco-Solvent");
    assert.equal(line.lineTotal, 1000);
    assert.equal(classifyProductLine(line.itemClass, line.product).itemClass, "ECOSOLVENT");
    assert.equal(classifyProductLine("UV Printer", "HandTop").isMachine, true);
    assert.equal(linesFromProductXml(`<sheetData><row r="1"><c r="a1" t="inlineStr"><is><t>Branch Name</t></is></c></row>${xml}</sheetData>`).length, 1);
});

test("the sync request asks the customer product report for one date range", () => {
    const body = productReportRequestBody({ startDate: "2026-12-01", endDate: "2026-12-31" });
    assert.match(body, /^requestData=/);
    const data = JSON.parse(decodeURIComponent(body.slice("requestData=".length)));
    assert.equal(data.data.design_id, "b668792c-3804-494e-8b7a-967895760f89");
    assert.equal(data.data.parameters.find((row) => row.name === "StartDate").value, "12/1/2026 12:00:00 AM");
    assert.equal(data.data.parameters.find((row) => row.name === "Warehouse").value, null);
    assert.equal(productMonthFingerprint([{ lineTotal: 10 }, { lineTotal: 2.5 }]), "2:12.50");
});

test("a month export is split into weeks", () => {
    assert.deepEqual(reportDateSlices("2026-12-01", "2026-12-31"), [
        ["2026-12-01", "2026-12-07"],
        ["2026-12-08", "2026-12-14"],
        ["2026-12-15", "2026-12-21"],
        ["2026-12-22", "2026-12-28"],
        ["2026-12-29", "2026-12-31"],
    ]);
});
