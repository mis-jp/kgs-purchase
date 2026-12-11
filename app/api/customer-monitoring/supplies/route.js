import { NextResponse } from "next/server";
import { MySqlService } from "@/services/mysql";
import { customerMonitoringYears, orderTypeKind } from "@/lib/customer-monitoring";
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
        const months = new Set(String(searchParams.get("months") || "").split(",").map((value) => {
            const text = value.trim();
            if (/^\d{4}-\d{2}$/.test(text)) return text;
            if (/^\d{1,2}$/.test(text)) return `${year}-${text.padStart(2, "0")}`;
            return "";
        }).filter(Boolean));
        const classes = new Set(String(searchParams.get("itemClass") || "").split(",").map((value) => value.trim().toLowerCase()).filter(Boolean));
        const types = new Set(String(searchParams.get("orderType") || "").split(",").map((value) => orderTypeKind(value)).filter(Boolean));
        const access = await getRequestBranchAccess(request, { failClosed: true });
        if (hasNoBranchAccess(access)) return NextResponse.json({ purchases: [], window: { year } }, NO_STORE);
        const allowed = access?.allBranches ? null : new Set((access?.branchIds || []).map(normalizeBranchId));
        const saved = await MySqlService.getCustomerSupplyPurchases(year);
        const purchases = saved.filter((row) => {
            const branchId = String(row.branchId || "").trim().toUpperCase();
            if (allowed && !allowed.has(normalizeBranchId(branchId))) return false;
            if (requested.size && !requested.has(branchId)) return false;
            const month = String(row.month || row.lastDate || "").slice(0, 7);
            if (months.size && !months.has(month)) return false;
            if (classes.size && !classes.has(String(row.reportClass || row.itemClass || "").trim().toLowerCase())) return false;
            if (types.size && !types.has(orderTypeKind(row.orderType))) return false;
            return true;
        }).map((row) => ({
            customerId: row.customerId,
            orderType: row.orderType || "",
            inventoryId: row.inventoryId,
            name: row.name || "",
            itemClass: row.itemClass || "",
            reportClass: row.reportClass || row.itemClass || "",
            month: row.month || "",
            branchId: String(row.branchId || "").trim().toUpperCase(),
            qty: Number(row.qty) || 0,
            amount: Number(row.amount) || 0,
            lastDate: row.lastDate || "",
            salesperson: String(row.salesperson || "").trim(),
            createdBy: String(row.createdBy || "").trim(),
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
