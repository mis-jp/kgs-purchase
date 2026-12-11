import { MySqlService } from "@/services/mysql";
import { branchAllowed, getRequestBranchAccess } from "@/lib/branch-access";
import { mobileFail, mobileOk, mobileOptions } from "../_lib";

export const dynamic = "force-dynamic";

export function OPTIONS() {
    return mobileOptions();
}

export async function GET(request) {
    try {
        const orderNbr = String(new URL(request.url).searchParams.get("nbr") || "").trim();
        if (!/^[A-Za-z0-9-]{1,40}$/.test(orderNbr)) return mobileFail(400, "Order number is not valid.");
        const order = await MySqlService.getCustomerMonitoringOrder(orderNbr);
        const access = await getRequestBranchAccess(request, { failClosed: true });
        if (!order || !branchAllowed(access, order.branchId)) return mobileFail(404, "This order is not saved yet.");
        return mobileOk({
            order: {
                orderType: order.orderType,
                orderNbr: order.orderNbr,
                status: order.status,
                customerId: order.customerId,
                customerName: order.customerName || "",
                date: order.date,
                orderTotal: Number(order.orderTotal) || 0,
                orderedQty: Number(order.orderedQty) || 0,
                description: order.description || "",
                customerOrder: order.customerOrder || "",
                branchId: order.branchId || "",
                branchName: order.branchName || "",
                salesperson: String(order.salesperson || "").trim(),
                createdBy: String(order.createdBy || "").trim(),
                lines: (order.lines || []).map((line) => ({
                    inventoryId: line.inventoryId,
                    description: line.description || "",
                    itemClass: line.itemClass || "",
                    branchId: line.branchId || "",
                    branchName: line.branchName || "",
                    warehouseId: line.warehouseId || "",
                    qty: Number(line.qty) || 0,
                    unitPrice: Number(line.unitPrice) || 0,
                    discountPercent: Number(line.discountPercent) || 0,
                    amount: Number(line.amount) || 0,
                    salesperson: String(line.salesperson || "").trim(),
                    createdBy: String(line.createdBy || "").trim(),
                })),
            },
        });
    } catch (err) {
        return mobileFail(err.status || 502, err.message || "Could not load the sales order.");
    }
}
