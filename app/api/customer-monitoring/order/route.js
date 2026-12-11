import { NextResponse } from "next/server";
import { MySqlService } from "@/services/mysql";
import { branchAllowed, getRequestBranchAccess } from "@/lib/branch-access";

export const dynamic = "force-dynamic";

const NO_STORE = { headers: { "Cache-Control": "no-store" } };

export async function GET(request) {
    try {
        const orderNbr = String(new URL(request.url).searchParams.get("nbr") || "").trim();
        if (!/^[A-Za-z0-9-]{1,40}$/.test(orderNbr)) {
            return NextResponse.json({ message: "Order number is not valid." }, { status: 400, ...NO_STORE });
        }
        const order = await MySqlService.getCustomerMonitoringOrder(orderNbr);
        const access = await getRequestBranchAccess(request, { failClosed: true });
        if (!order || !branchAllowed(access, order.branchId)) {
            return NextResponse.json({ message: "This order is not saved yet. Press Sync to store it." }, { status: 404, ...NO_STORE });
        }
        return NextResponse.json({
            order: {
                ...order,
                salesperson: String(order.salesperson || "").trim(),
                createdBy: String(order.createdBy || "").trim(),
                orderTotal: Number(order.orderTotal) || 0,
                orderedQty: Number(order.orderedQty) || 0,
                lines: (order.lines || []).map((line) => ({
                    ...line,
                    salesperson: String(line.salesperson || "").trim(),
                    createdBy: String(line.createdBy || "").trim(),
                    qty: Number(line.qty) || 0,
                    unitPrice: Number(line.unitPrice) || 0,
                    amount: Number(line.amount) || 0,
                })),
            },
        }, NO_STORE);
    } catch (err) {
        console.error("[Customer order detail]", err);
        return NextResponse.json({ message: err.message || "Could not load the sales order." }, { status: 502, ...NO_STORE });
    }
}
