import { NextResponse } from "next/server";
import { MySqlService } from "@/services/mysql";
import { customerMonitoringYears, orderTypeKind } from "@/lib/customer-monitoring";
import { getRequestBranchAccess, hasNoBranchAccess, normalizeBranchId } from "@/lib/branch-access";
import { parseBranchIds, parseMonthFilter } from "@/lib/mobile-monitoring";

export const dynamic = "force-dynamic";

const NO_STORE = { headers: { "Cache-Control": "no-store" } };

export async function GET(request) {
    try {
        const { searchParams } = new URL(request.url);
        const now = new Date();
        const year = Number(searchParams.get("year") || now.getFullYear());
        const monthText = parseMonthFilter(searchParams.get("month"), year);
        if (!customerMonitoringYears(now).includes(year) || monthText == null) {
            return NextResponse.json({ lines: [], hasMore: false }, NO_STORE);
        }
        const month = monthText ? Number(monthText.slice(5, 7)) : null;
        const requested = new Set(parseBranchIds(searchParams.get("branch")));
        const months = new Set(String(searchParams.get("months") || "").split(",").map((value) => value.trim().slice(-2)).filter((value) => /^\d{2}$/.test(value)));
        const classes = new Set(String(searchParams.get("itemClass") || "").split(",").map((value) => value.trim().toLowerCase()).filter(Boolean));
        const types = new Set(String(searchParams.get("orderType") || "").split(",").map((value) => orderTypeKind(value)).filter(Boolean));
        const access = await getRequestBranchAccess(request, { failClosed: true });
        if (hasNoBranchAccess(access)) return NextResponse.json({ lines: [], hasMore: false, window: { year } }, NO_STORE);
        const allowed = access?.allBranches ? null : new Set((access?.branchIds || []).map(normalizeBranchId));
        const saved = await MySqlService.getCustomerMonitoringMachineLines(year, month);
        const lines = saved.filter((line) => {
            const branchId = String(line.branchId || "").trim().toUpperCase();
            if (allowed && !allowed.has(normalizeBranchId(branchId))) return false;
            if (requested.size && !requested.has(branchId)) return false;
            if (months.size && !months.has(String(line.date || "").slice(5, 7))) return false;
            if (classes.size && !classes.has(String(line.reportClass || line.itemClass || "").trim().toLowerCase())) return false;
            if (types.size && !types.has(orderTypeKind(line.orderType))) return false;
            return true;
        }).map((line, index) => ({
            key: `${line.orderNbr}-${index}`,
            orderNbr: line.orderNbr,
            orderType: line.orderType || "",
            customerId: line.customerId,
            customerName: line.customerName || "",
            date: line.date,
            branchId: line.branchId,
            inventoryId: line.inventoryId,
            description: line.description || "",
            itemClass: line.itemClass || "",
            reportClass: line.reportClass || line.itemClass || "",
            qty: Number(line.qty) || 0,
            amount: Number(line.amount) || 0,
            unlisted: Number(line.unlisted) === 1,
            salesperson: String(line.salesperson || "").trim(),
            createdBy: String(line.createdBy || "").trim(),
        }));
        return NextResponse.json({ lines, hasMore: false, window: { year } }, NO_STORE);
    } catch (err) {
        console.error("[Customer machine lines]", err);
        return NextResponse.json({ message: err.message || "Could not load saved machine lines." }, { status: 502, ...NO_STORE });
    }
}
