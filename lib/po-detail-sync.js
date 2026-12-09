import { isPoLineCompleted } from "./open-po-match.js";

function getF(obj, keyName) {
    if (!obj) return "";
    const k = Object.keys(obj).find((i) => i.toLowerCase() === keyName.toLowerCase());
    if (!k) return "";
    const val = obj[k];
    if (val === null || val === undefined) return "";
    if (typeof val === "object") return val.value ?? "";
    return val;
}

function getAny(obj, ...keys) {
    for (const k of keys) {
        const v = getF(obj, k);
        if (v !== "" && v !== null && v !== undefined) return v;
    }
    return "";
}

function detailRows(order) {
    let details = order?.Details ?? order?.details ?? order?.Transactions ?? order?.transactions ?? order?.PurchaseOrderDetails ?? null;
    if (details && !Array.isArray(details) && Array.isArray(details.value)) details = details.value;
    if (!Array.isArray(details)) return { detailsFetched: false, details: [] };
    return { detailsFetched: true, details };
}

/**
 * Full PO line snapshot from an Acumatica PurchaseOrder ($expand=Details).
 * Line identity is Acumatica LineNbr. Cancelled lines are left out — the printed
 * PO does not include them. Lines with no LineNbr are counted as `unnumbered`
 * and must not be used to delete the saved copy (a partial payload).
 */
export function mapAcumaticaPoDetailLines(order, orderNbr, { lastSync = new Date() } = {}) {
    const nbr = String(orderNbr || "").trim();
    const { detailsFetched, details } = detailRows(order);
    const lines = [];
    let unnumbered = 0;

    for (const d of details) {
        if (isPoLineCompleted(getAny(d, "Cancelled", "Canceled"))) continue;
        const lineNbr = parseInt(getF(d, "LineNbr") || 0, 10) || 0;
        if (!lineNbr) {
            unnumbered += 1;
            continue;
        }
        const qty = parseFloat(getAny(d, "OrderQty", "Qty", "Quantity") || 0) || 0;
        const unitCost = parseFloat(getAny(d, "UnitCost", "CuryUnitCost") || 0) || 0;
        let extCost = parseFloat(getAny(d, "ExtendedCost", "LineAmount", "Amount", "CuryExtCost", "CuryLineAmt") || 0) || 0;
        if (!extCost && qty && unitCost) extCost = qty * unitCost;
        const warehouseId = String(
            getAny(d, "WarehouseID", "SiteID", "DestinationWarehouseID") ||
            getAny(d, "BranchID", "Branch") ||
            ""
        ).trim();
        lines.push({
            order_nbr: nbr,
            line_nbr: lineNbr,
            inventory_id: String(getF(d, "InventoryID") || "").trim(),
            description: getAny(d, "LineDescription", "Description", "TransactionDescription"),
            qty,
            received_qty: parseFloat(getAny(d, "QtyOnReceipts", "ReceivedQty", "QtyReceived", "ReceivedQuantity") || 0) || 0,
            line_completed: isPoLineCompleted(getAny(d, "Completed", "LineCompleted")) ? 1 : 0,
            uom: getF(d, "UOM"),
            warehouse_id: warehouseId || null,
            branch_id: warehouseId || null,
            ext_cost: extCost,
            last_sync: lastSync,
        });
    }

    return { detailsFetched, unnumbered, lines };
}

/** True when this payload is the whole PO, so line numbers missing from it were removed in Acumatica. */
export function isFullPoLineSnapshot(snapshot) {
    return Boolean(snapshot?.detailsFetched) && !snapshot.unnumbered;
}
