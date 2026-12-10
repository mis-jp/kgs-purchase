import { createReadStream } from "fs";
import { inflateRawSync } from "zlib";
import { orderTypeKind } from "./customer-monitoring.js";
import { isUnlistedMachineLine, MACHINE_CLASS_FAMILY } from "./machines.js";
import { SUPPLY_ITEM_CLASSES } from "./supply-gap.js";

/** Acumatica generic inquiry exported as "Customer Product Report". */
export const PRODUCT_REPORT_DESIGN_ID = "b668792c-3804-494e-8b7a-967895760f89";
export const PRODUCT_REPORT_COMPANY = "KGSC";
export const PRODUCT_REPORT_FIELDS = [
    "INSite_branchID_description",
    "ARTran_tranDate",
    "ARTran_refNbr",
    "ARTran_sOOrderType",
    "ARTran_customerID_description",
    "ARTran_inventoryID_description",
    "ARTran_Formula6e39ff95461545ddac41293e80b64770",
    "ARTran_Formulaec5776a41658414b9b5d7f57c113d9da",
    "ARTran_discPct",
    "InventoryItem_itemClassID_description",
    "ARTran_Formulab274174031a8486e984997d187fc64d7",
    "ARTran_salesPersonID_description",
    "SOOrder_createdByID_description",
].join(",");

/** Report item-class labels that match the equipment and supply codes already used on this page. */
const CLASS_ALIASES = {
    "DTF INK": "DTFINK",
    "DTF FILM": "DTFCONSU",
    "DTF FILM AND POWDER": "DTFCONSU",
    "DTF POWDER": "DTFCONSU",
    "ECO-SOLVENT": "ECOSOLVENT",
    "ECO SOLVENT": "ECOSOLVENT",
    "ECOSOLVENT": "ECOSOLVENT",
    "SOLVENT": "SOLVENT",
    "SUBLIMATION INK": "SUBLIINK",
    "SUBLI INK": "SUBLIINK",
    "SUBLIMATION PAPER": "PHOTOPAPER",
    "SUBLIMATION FABRIC": "SUBLIFBRIC",
    "SUBLI FABRIC": "SUBLIFBRIC",
    "PHOTO PAPER": "PHOTOPAPER",
    "UV INK": "UV",
    "UV PASTE": "UVPASTE",
    "PRINT HEAD": "PRINTHEAD",
    "PRINTHEAD": "PRINTHEAD",
    "HEAD PARTS": "HEAD PARTS",
    "NOZZLE": "NOZZLEPT",
    "LASER TUBE": "LASER TUBE",
    "LAMINATING": "LAMINATING",
    "LAMINATING FILM": "LAMINATING",
    "TEXTILE": "TEXTILE",
    "ECO EPSON": "ECOEPSON",
    "ECOEPSON": "ECOEPSON",
    "SOLVENT PRINTER": "SOLVENTPR",
    "UV PRINTER": "UVPRINTER",
    "LASER": "LASERMACH",
    "LASER MACHINE": "LASERMACH",
    "HEAT PRESS": "HEAT PRESS",
    "LAMINATOR": "LAMINATOR",
    "CNC ROUTER": "CNCROUTER",
    "CUTTER PLOTTER": "CUTTERPLOT",
    "FLATBED CUTTER": "FLATBED CU",
    "EMBROIDERY": "EMBROIDERY",
    "3D PRINTER": "3D PRINTER",
    "SEWING MACHINE": "SEWINGMACH",
};

const SUPPLY_CODES = new Set(SUPPLY_ITEM_CLASSES.map((code) => code.toUpperCase()));

export function excelSerialToIso(serial) {
    const days = Math.round(Number(serial));
    if (!Number.isFinite(days)) return "";
    return new Date(Date.UTC(1899, 11, 30) + days * 86400000).toISOString().slice(0, 10);
}

export function parseReportDate(value) {
    const text = String(value ?? "").trim();
    if (!text) return "";
    if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
    if (/^\d+(\.\d+)?$/.test(text)) return excelSerialToIso(text);
    const us = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (!us) return "";
    return `${us[3]}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}`;
}

export function acumaticaReportDate(iso) {
    const match = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return "";
    return `${Number(match[2])}/${Number(match[3])}/${match[1]} 12:00:00 AM`;
}

export function customerKey(name) {
    const text = String(name || "").trim().replace(/\s+/g, " ");
    return text.slice(0, 191) || "—";
}

export function branchIdFromInvoice(invoiceRef, branchName = "") {
    const prefix = String(invoiceRef || "").trim().toUpperCase().match(/^[A-Z]+/)?.[0] || "";
    if (prefix && prefix.length <= 12) return prefix;
    const name = String(branchName || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    return name.slice(0, 20) || "UNASSIGNED";
}

export function itemClassCode(itemClass) {
    const text = String(itemClass || "").trim();
    if (!text) return "";
    const upper = text.toUpperCase();
    if (CLASS_ALIASES[upper]) return CLASS_ALIASES[upper];
    if (MACHINE_CLASS_FAMILY[upper] || SUPPLY_CODES.has(upper)) return upper;
    return text;
}

export function classifyProductLine(itemClass, product) {
    const code = itemClassCode(itemClass);
    const description = String(product || "").trim();
    if (MACHINE_CLASS_FAMILY[String(code).toUpperCase()]) {
        return { isMachine: true, unlisted: false, itemClass: code };
    }
    if (isUnlistedMachineLine({ description })) {
        return { isMachine: true, unlisted: true, itemClass: code };
    }
    return { isMachine: false, unlisted: false, itemClass: code };
}

export function isSupplyClass(itemClass) {
    const code = String(itemClassCode(itemClass) || "").toUpperCase();
    return SUPPLY_CODES.has(code);
}

export function machineClassMatchValues() {
    const values = new Set(Object.keys(MACHINE_CLASS_FAMILY).map((code) => code.toUpperCase()));
    for (const [label, code] of Object.entries(CLASS_ALIASES)) {
        if (MACHINE_CLASS_FAMILY[code]) values.add(label);
    }
    return [...values];
}

export function supplyClassMatchValues() {
    const values = new Set([...SUPPLY_CODES]);
    for (const [label, code] of Object.entries(CLASS_ALIASES)) {
        if (SUPPLY_CODES.has(String(code).toUpperCase())) values.add(label);
    }
    return [...values];
}

export const PRODUCT_LINE_COLUMNS = `(branch_name, branch_id, txn_date, invoice_ref, order_type, customer_name, customer_key, product, unit_price, qty, discount_percent, item_class, line_total, salesperson, created_by, source, imported_at)`;

function decodeXml(text) {
    return String(text || "")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, "\"")
        .replace(/&apos;/g, "'")
        .replace(/&amp;/g, "&");
}

function cellsFromRowXml(xml) {
    const cells = {};
    const pattern = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
    let match;
    while ((match = pattern.exec(xml))) {
        const attrs = match[1];
        const body = match[2];
        const ref = /r="([A-Za-z]+)\d+"/i.exec(attrs)?.[1]?.toLowerCase();
        if (!ref) continue;
        const type = /t="([^"]+)"/.exec(attrs)?.[1] || "";
        if (type === "inlineStr") {
            cells[ref] = decodeXml(/<t[^>]*>([\s\S]*?)<\/t>/.exec(body)?.[1] || "");
        } else {
            cells[ref] = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1] || "";
        }
    }
    return cells;
}

export { orderTypeKind, orderTypeLabel } from "./customer-monitoring.js";

export function lineFromRowXml(xml) {
    const cells = cellsFromRowXml(xml);
    const branchName = String(cells.a || "").trim();
    if (!branchName || branchName === "Branch Name") return null;
    const date = parseReportDate(cells.b);
    const invoiceRef = String(cells.c || "").trim();
    if (!date || !invoiceRef) return null;
    const qty = Number(cells.h) || 0;
    const unitPrice = Number(cells.g) || 0;
    const discountPercent = Number(cells.i) || 0;
    const stated = Number(cells.k);
    const lineTotal = Number.isFinite(stated) ? stated : qty * unitPrice * (1 - discountPercent / 100);
    return {
        branchName: branchName.slice(0, 80),
        branchId: branchIdFromInvoice(invoiceRef, branchName),
        date,
        invoiceRef: invoiceRef.slice(0, 40),
        orderType: orderTypeKind(cells.d) || "SO",
        customerName: String(cells.e || "").trim().replace(/\s+/g, " ").slice(0, 255),
        customerKey: customerKey(cells.e),
        product: String(cells.f || "").trim().replace(/\s+/g, " ").slice(0, 255),
        unitPrice,
        qty,
        discountPercent,
        itemClass: String(cells.j || "").trim().slice(0, 80),
        lineTotal,
        salesperson: String(cells.l || "").trim().slice(0, 120),
        createdBy: String(cells.m || "").trim().slice(0, 120),
    };
}

export function linesFromProductXml(xml) {
    const lines = [];
    const source = String(xml || "");
    let cursor = 0;
    while (cursor < source.length) {
        const start = source.indexOf("<row", cursor);
        if (start < 0) break;
        const end = source.indexOf("</row>", start);
        if (end < 0) break;
        const line = lineFromRowXml(source.slice(start, end + 6));
        if (line) lines.push(line);
        cursor = end + 6;
    }
    return lines;
}

/** Inclusive calendar slices. A full month is several short exports instead of one workbook that times out. */
export function reportDateSlices(startDate, endDate, days = 7) {
    const span = Math.max(1, Number(days) || 7);
    const slices = [];
    let cursor = String(startDate || "").slice(0, 10);
    const last = String(endDate || "").slice(0, 10);
    while (cursor && last && cursor <= last) {
        const start = new Date(`${cursor}T00:00:00Z`);
        const end = new Date(start.getTime() + (span - 1) * 86400000);
        const endText = end.toISOString().slice(0, 10);
        const sliceEnd = endText > last ? last : endText;
        slices.push([cursor, sliceEnd]);
        const next = new Date(`${sliceEnd}T00:00:00Z`);
        next.setUTCDate(next.getUTCDate() + 1);
        cursor = next.toISOString().slice(0, 10);
    }
    return slices;
}

export function productMonthFingerprint(lines) {
    let total = 0;
    for (const line of lines || []) total += Number(line.lineTotal) || 0;
    return `${(lines || []).length}:${total.toFixed(2)}`;
}

export function productReportRequestBody({ startDate, endDate, customer = null, branch = null, itemClass = null, company = PRODUCT_REPORT_COMPANY }) {
    const payload = {
        company,
        parameters: {
            Customer: { view_name: "Filter", display_name: "Customer:", is_default: true, value: customer },
            Warehouse: { view_name: "Filter", display_name: "Branch:", is_default: false, value: branch },
            StartDate: { view_name: "Filter", display_name: "Start Date:", is_default: true, value: acumaticaReportDate(startDate) },
            EndDate: { view_name: "Filter", display_name: "End Date:", is_default: false, value: acumaticaReportDate(endDate) },
            ItemClass: { view_name: "Filter", display_name: "Item Class:", is_default: true, value: itemClass },
        },
        filter_name: "Saved Filter",
        filters: {},
        data: {
            design_id: PRODUCT_REPORT_DESIGN_ID,
            parameters: [
                { name: "Customer", is_key: false, value: customer },
                { name: "Warehouse", is_key: false, value: branch },
                { name: "StartDate", is_key: false, value: acumaticaReportDate(startDate) },
                { name: "EndDate", is_key: false, value: acumaticaReportDate(endDate) },
                { name: "ItemClass", is_key: false, value: itemClass },
            ],
            filters: [],
            fields: PRODUCT_REPORT_FIELDS,
        },
    };
    return `requestData=${encodeURIComponent(JSON.stringify(payload))}`;
}

export function readZipEntry(buffer, entryName) {
    const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
    let eocd = -1;
    const min = Math.max(0, buf.length - 22 - 65535);
    for (let i = buf.length - 22; i >= min; i -= 1) {
        if (buf.readUInt32LE(i) === 0x06054b50) {
            eocd = i;
            break;
        }
    }
    if (eocd < 0) throw new Error("The report download was not an Excel file.");
    const count = buf.readUInt16LE(eocd + 10);
    let cursor = buf.readUInt32LE(eocd + 16);
    for (let n = 0; n < count; n += 1) {
        if (buf.readUInt32LE(cursor) !== 0x02014b50) break;
        const method = buf.readUInt16LE(cursor + 10);
        const compSize = buf.readUInt32LE(cursor + 20);
        const nameLen = buf.readUInt16LE(cursor + 28);
        const extraLen = buf.readUInt16LE(cursor + 30);
        const commentLen = buf.readUInt16LE(cursor + 32);
        const localOffset = buf.readUInt32LE(cursor + 42);
        const name = buf.slice(cursor + 46, cursor + 46 + nameLen).toString("utf8");
        if (name === entryName) {
            const localNameLen = buf.readUInt16LE(localOffset + 26);
            const localExtraLen = buf.readUInt16LE(localOffset + 28);
            const start = localOffset + 30 + localNameLen + localExtraLen;
            const raw = buf.slice(start, start + compSize);
            if (method === 0) return raw;
            if (method === 8) return inflateRawSync(raw);
            throw new Error(`The report workbook uses an unsupported compression method (${method}).`);
        }
        cursor += 46 + nameLen + extraLen + commentLen;
    }
    throw new Error(`The report workbook has no ${entryName}.`);
}

export function linesFromProductWorkbook(buffer) {
    const xml = readZipEntry(buffer, "xl/worksheets/sheet1.xml").toString("utf8");
    return linesFromProductXml(xml);
}

/** Walk a worksheet XML file one row at a time. The yearly exports are hundreds of megabytes. */
export async function streamProductSheet(xmlPath, onBatch, batchSize = 800) {
    const stream = createReadStream(xmlPath, { encoding: "utf8", highWaterMark: 1024 * 1024 });
    let buf = "";
    let batch = [];
    let rows = 0;
    for await (const chunk of stream) {
        buf += chunk;
        let end = buf.indexOf("</row>");
        while (end !== -1) {
            const raw = buf.slice(0, end + 6);
            buf = buf.slice(end + 6);
            const start = raw.lastIndexOf("<row");
            if (start >= 0) {
                const line = lineFromRowXml(raw.slice(start));
                if (line) {
                    batch.push(line);
                    rows += 1;
                    if (batch.length >= batchSize) {
                        await onBatch(batch, rows);
                        batch = [];
                    }
                }
            }
            end = buf.indexOf("</row>");
        }
    }
    if (batch.length) await onBatch(batch, rows);
    return rows;
}
