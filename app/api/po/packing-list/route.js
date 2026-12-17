import { NextResponse } from "next/server";
import { getActiveCompanyFromRequest, getPoCredentialFromRequest } from "@/lib/session-store";
import { getSystemAcumaticaCredential } from "@/lib/acumatica-system-auth";
import { isAcumaticaUnauthorized } from "@/lib/acumatica-retry";
import { copyMissingRecentPurchaseOrders, refreshPurchaseOrdersByNumbers } from "@/lib/po-live-sync";
import {
    constrainBranchParam,
    emptyRestrictedPayload,
    getRequestBranchAccess,
    hasNoBranchAccess,
} from "@/lib/branch-access";
import { getPoDestinationIdsForBranch } from "@/lib/companies";
import { MySqlService } from "@/services/mysql";
import { normalizeInvKey } from "@/lib/forecast-generator";
import { isPackingSellableLine, MAIN_BRANCH } from "@/lib/packing-list";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { headers: { "Cache-Control": "no-store" } };
const MAX_ORDER_NBRS = 200;
const PO_NBR_SEARCH = /^[A-Za-z]{2,}\d{3,}$/;
const RECENT_COPY_TTL_MS = 60_000;
let recentCopyAt = 0;
let recentCopyInflight = null;

/**
 * Copy the named POs from Acumatica before reading MySQL.
 * The printed PO is the ERP document. MySQL used to keep lines that staff had
 * already removed, and it missed lines added later on an Open PO. A failed
 * refresh still returns the saved copy.
 */
async function refreshOrdersFromAcumatica(request, orderNbrs) {
    const nbrs = [...new Set((orderNbrs || []).map((n) => String(n || "").trim()).filter(Boolean))].slice(0, MAX_ORDER_NBRS);
    if (!nbrs.length) return 0;
    const creds = [];
    const userCred = getPoCredentialFromRequest(request);
    if (userCred && userCred !== "__bypass__") creds.push(userCred);
    try {
        const systemCred = await getSystemAcumaticaCredential();
        if (systemCred && systemCred !== "__bypass__" && !creds.includes(systemCred)) creds.push(systemCred);
    } catch (err) {
        console.warn("[PO Packing List] Acumatica session unavailable:", err?.message || err);
    }
    for (const cred of creds) {
        try {
            const result = await refreshPurchaseOrdersByNumbers(cred, nbrs);
            if (result.refreshed) {
                console.log(`[PO Packing List] Refreshed ${result.refreshed} purchase order(s) from Acumatica.`);
                return result.refreshed;
            }
        } catch (err) {
            if (isAcumaticaUnauthorized(err)) continue;
            console.warn("[PO Packing List] refresh skipped:", err?.message || err);
            return 0;
        }
    }
    return 0;
}

/**
 * Packing List reads MySQL. A new PO stays hidden until that copy includes it.
 * Before the order list loads, copy any purchase order from the last 7 days
 * that Acumatica has and MySQL does not.
 */
async function copyMissingRecentOrders(request) {
    if (recentCopyInflight) return recentCopyInflight;
    if (Date.now() - recentCopyAt < RECENT_COPY_TTL_MS) return 0;

    recentCopyInflight = (async () => {
        const creds = [];
        const userCred = getPoCredentialFromRequest(request);
        if (userCred && userCred !== "__bypass__") creds.push(userCred);
        try {
            const systemCred = await getSystemAcumaticaCredential();
            if (systemCred && systemCred !== "__bypass__" && !creds.includes(systemCred)) creds.push(systemCred);
        } catch (err) {
            console.warn("[PO Packing List] Acumatica session unavailable:", err?.message || err);
        }
        for (const cred of creds) {
            try {
                const result = await copyMissingRecentPurchaseOrders(cred, { maxPages: 12 });
                recentCopyAt = Date.now();
                if (result.saved) {
                    console.log(`[PO Packing List] Copied ${result.saved} missing recent purchase order(s).`);
                }
                return result.saved || 0;
            } catch (err) {
                if (isAcumaticaUnauthorized(err)) continue;
                console.warn("[PO Packing List] recent PO copy skipped:", err?.message || err);
                return 0;
            }
        }
        return 0;
    })().finally(() => {
        recentCopyInflight = null;
    });

    return recentCopyInflight;
}

/**
 * Packing List Generator.
 *   mode=orders  POs that have lines for the branch (light rows for the pick list)
 *   mode=lines   lines of the chosen POs for that branch, refreshed from Acumatica
 *                first, then read from MySQL with item dimensions and stock
 */

function branchLineMatcher(branch) {
    const ids = new Set(
        getPoDestinationIdsForBranch(branch)
            .map((id) => String(id).trim().toUpperCase())
            .filter(Boolean)
    );
    return (line) => {
        if (!isPackingSellableLine(line)) return false;
        const wh = String(line.warehouseId || "").trim().toUpperCase();
        const br = String(line.branchId || "").trim().toUpperCase();
        return (wh && ids.has(wh)) || (br && ids.has(br));
    };
}

/** Lines for the branch. Older POs may have no warehouse on the line; the branch filter already matched the PO. */
function branchLines(lines, inBranch) {
    const all = (lines || []).filter(isPackingSellableLine);
    const mine = all.filter(inBranch);
    return mine.length ? mine : all.filter((l) => !String(l.warehouseId || l.branchId || "").trim());
}

function int(value, fallback, min, max) {
    const n = parseInt(String(value ?? ""), 10);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
}

async function listOrders(sp, branch, companyId) {
    const page = int(sp.get("page"), 1, 1, 10000);
    const pageSize = int(sp.get("pageSize"), 50, 1, 100);
    const result = await MySqlService.getPurchaseOrders({
        page,
        pageSize,
        branch,
        companyId,
        status: (sp.get("status") || "active").trim(),
        startDate: (sp.get("startDate") || "").trim(),
        endDate: (sp.get("endDate") || "").trim(),
        search: (sp.get("search") || "").trim(),
    });
    const inBranch = branchLineMatcher(branch);
    const seen = new Set();
    const orders = [];
    for (const o of result.orders || []) {
        const orderNbr = String(o.orderNbr || "").trim();
        if (!orderNbr || seen.has(orderNbr)) continue;
        seen.add(orderNbr);
        const used = branchLines(o.lines, inBranch);
        orders.push({
            orderNbr,
            date: o.date,
            vendorId: o.vendorId,
            vendorName: o.vendorName,
            status: o.status,
            lineCount: used.length,
            totalQty: used.reduce((sum, l) => sum + (Number(l.qty) || 0), 0),
        });
    }
    return {
        orders,
        totalCount: result.totalCount ?? orders.length,
        hasMore: typeof result.totalCount === "number" ? page * pageSize < result.totalCount : Boolean(result.hasMore),
        page,
        pageSize,
    };
}

async function listLines(sp, branch, companyId) {
    const orderNbrs = [...new Set(
        String(sp.get("orderNbrs") || "").split(",").map((s) => s.trim()).filter(Boolean)
    )].slice(0, MAX_ORDER_NBRS);
    if (!orderNbrs.length) return { lines: [] };

    const result = await MySqlService.getPurchaseOrders({
        page: 1,
        pageSize: orderNbrs.length,
        orderNbrs,
        branch,
        companyId,
        excludeZeroQty: false,
    });
    const inBranch = branchLineMatcher(branch);
    const lines = [];
    for (const o of result.orders || []) {
        for (const l of branchLines(o.lines, inBranch)) {
            lines.push({
                orderNbr: o.orderNbr,
                orderDate: o.date,
                lineNbr: l.lineNbr ?? null,
                inventoryId: l.inventoryId,
                description: l.description,
                qty: Number(l.qty) || 0,
                uom: l.uom || "",
                warehouseId: l.warehouseId || "",
            });
        }
    }

    const ids = [...new Set(lines.map((l) => String(l.inventoryId || "").trim()).filter(Boolean))];
    const dims = {};
    for (let i = 0; i < ids.length; i += 200) {
        Object.assign(dims, await MySqlService.getItemDimensionsBatch(ids.slice(i, i + 200)));
    }
    const isMain = branch.toUpperCase() === MAIN_BRANCH;
    const [branchStock, mainStock, inventoryLastSync] = await Promise.all([
        MySqlService.getBranchOnHandForItems(ids, { branch, companyId }),
        isMain ? null : MySqlService.getBranchOnHandForItems(ids, { branch: MAIN_BRANCH, companyId: "main" }),
        MySqlService.getLastInventorySyncTime().catch(() => null),
    ]);
    for (const line of lines) {
        const key = String(line.inventoryId || "").trim();
        const stockKey = normalizeInvKey(key);
        line.dimensions = dims[key] || dims[key.toUpperCase()] || null;
        line.branchStock = branchStock.get(stockKey) ?? 0;
        line.mainStock = isMain ? line.branchStock : (mainStock.get(stockKey) ?? 0);
    }
    return {
        lines,
        inventoryLastSync: inventoryLastSync
            ? new Date(inventoryLastSync).toISOString()
            : null,
    };
}

export async function GET(request) {
    try {
        const sp = new URL(request.url).searchParams;
        const mode = sp.get("mode") || "orders";
        if (mode !== "orders" && mode !== "lines") {
            return NextResponse.json({ message: "Unknown mode." }, { status: 400 });
        }

        const access = await getRequestBranchAccess(request);
        if (hasNoBranchAccess(access)) {
            return NextResponse.json(emptyRestrictedPayload({ lines: [] }), NO_STORE);
        }
        const requested = (sp.get("branch") || "").trim();
        if (!requested && access.allBranches) {
            return NextResponse.json({ message: "Pick a branch first." }, { status: 400 });
        }
        const branch = constrainBranchParam(access, requested);
        const companyId = getActiveCompanyFromRequest(request) || "main";

        if (mode === "lines") {
            const requestedNbrs = String(sp.get("orderNbrs") || "").split(",").map((s) => s.trim()).filter(Boolean);
            // A handful of ticked POs is refreshed live. Select all (a whole branch) reads
            // the saved copy immediately so the checkboxes and the list are not stuck waiting.
            if (requestedNbrs.length > 0 && requestedNbrs.length <= 12) {
                await refreshOrdersFromAcumatica(request, requestedNbrs);
            }
        } else {
            await copyMissingRecentOrders(request);
            const search = (sp.get("search") || "").trim();
            if (PO_NBR_SEARCH.test(search)) await refreshOrdersFromAcumatica(request, [search]);
        }

        const data = mode === "lines"
            ? await listLines(sp, branch, companyId)
            : await listOrders(sp, branch, companyId);
        return NextResponse.json({ ...data, branch }, NO_STORE);
    } catch (err) {
        console.error("[PO Packing List]", err);
        return NextResponse.json({ message: "Could not load the packing list. Please try again." }, { status: 500 });
    }
}
