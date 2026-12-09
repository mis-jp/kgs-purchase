import { NextResponse } from "next/server";
import { MySqlService } from "@/services/mysql";
import { customerMonitoringYears } from "@/lib/customer-monitoring";
import { getRequestBranchAccess, hasNoBranchAccess, normalizeBranchId } from "@/lib/branch-access";
import { parseBranchIds } from "@/lib/mobile-monitoring";

export const dynamic = "force-dynamic";

const NO_STORE = { headers: { "Cache-Control": "no-store" } };

export async function GET(request) {
    try {
        const { searchParams } = new URL(request.url);
        const now = new Date();
        const year = Number(searchParams.get("year") || now.getFullYear());
        if (!customerMonitoringYears(now).includes(year)) {
            return NextResponse.json({ purchases: [] }, NO_STORE);
        }
        const requested = new Set(parseBranchIds(searchParams.get("branch")));
        const access = await getRequestBranchAccess(request);
        if (hasNoBranchAccess(access)) return NextResponse.json({ purchases: [], window: { year } }, NO_STORE);
        const allowed = access?.allBranches ? null : new Set((access?.branchIds || []).map(normalizeBranchId));
        const saved = await MySqlService.getCustomerSupplyPurchases(year);
        const purchases = saved.filter((row) => {
            const branchId = String(row.branchId || "").trim().toUpperCase();
            if (allowed && !allowed.has(normalizeBranchId(branchId))) return false;
            if (requested.size && !requested.has(branchId)) return false;
            return true;
        }).map((row) => ({
            customerId: row.customerId,
            inventoryId: row.inventoryId,
            name: row.name || "",
            itemClass: row.itemClass || "",
            reportClass: row.reportClass || row.itemClass || "",
            month: row.month || "",
            branchId: String(row.branchId || "").trim().toUpperCase(),
            qty: Number(row.qty) || 0,
            amount: Number(row.amount) || 0,
            lastDate: row.lastDate || "",
        }));
        return NextResponse.json({ purchases, window: { year } }, NO_STORE);
    } catch (err) {
        console.error("[Customer supply purchases]", err);
        return NextResponse.json({
            purchases: [],
            message: err.message || "Could not load ink, parts, and media.",
        }, NO_STORE);
    }
}
