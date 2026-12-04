import { MySqlService } from "@/services/mysql";
import { mobileFail, mobileOk, mobileOptions } from "../_lib";

export const dynamic = "force-dynamic";

export function OPTIONS() {
    return mobileOptions();
}

export async function GET(request) {
    try {
        const orderNbr = String(new URL(request.url).searchParams.get("nbr") || "").trim();
        if (!/^[A-Za-z0-9-]{1,20}$/.test(orderNbr)) return mobileFail(400, "Order number is not valid.");
        const order = await MySqlService.getCustomerMonitoringOrder(orderNbr);
        if (!order) return mobileFail(404, "This order is not saved yet.");
        return mobileOk({
            order: {
                orderType: order.orderType,
                orderNbr: order.orderNbr,
                status: order.status,
                customerId: order.customerId,
                date: order.date,
                orderTotal: Number(order.orderTotal) || 0,
                orderedQty: Number(order.orderedQty) || 0,
                description: order.description || "",
                customerOrder: order.customerOrder || "",
                branchId: order.branchId || "",
                lines: (order.lines || []).map((line) => ({
                    inventoryId: line.inventoryId,
                    description: line.description || "",
                    branchId: line.branchId || "",
                    warehouseId: line.warehouseId || "",
                    qty: Number(line.qty) || 0,
                    unitPrice: Number(line.unitPrice) || 0,
                    amount: Number(line.amount) || 0,
                })),
            },
        });
    } catch (err) {
        return mobileFail(err.status || 502, err.message || "Could not load the sales order.");
    }
}
