import { customerCard, orderCard } from "@/lib/mobile-monitoring";
import { loadMobileYear, mobileFail, mobileOk, mobileOptions } from "../_lib";

export const dynamic = "force-dynamic";

export function OPTIONS() {
    return mobileOptions();
}

export async function GET(request) {
    try {
        const loaded = await loadMobileYear(request);
        const customerId = String(loaded.searchParams.get("id") || "").trim();
        if (!customerId) return mobileFail(400, "Customer id is required.");
        const row = (loaded.report.customers || []).find((item) => item.customerId === customerId);
        if (!row) return mobileFail(404, "Customer was not found in this saved year.");
        const held = (loaded.machines.customers || []).find((item) => item.customerId === customerId);
        const orders = (loaded.report.orders || []).filter((order) => order.customerId === customerId).slice(0, 40);
        return mobileOk({
            year: loaded.year,
            filters: loaded.filters,
            customer: {
                ...customerCard(row),
                customerStatus: loaded.names[customerId]?.customerStatus || "",
            },
            machinesBought: (held?.bought || []).slice(0, 40).map((item) => ({
                inventoryId: item.inventoryId,
                name: item.name,
                family: item.family,
                qty: item.qty,
                amount: item.amount,
                lastDate: item.lastDate,
            })),
            machinesNotBought: held?.missingCount ?? loaded.machines.metrics?.machines ?? 0,
            missingFamilies: (held?.missingByFamily || []).map((group) => ({
                family: group.family,
                count: group.machines.length,
            })),
            orders: orders.map((order) => orderCard({
                ...order,
                customerName: loaded.names[customerId]?.customerName || "",
            })),
        });
    } catch (err) {
        return mobileFail(err.status || 502, err.message || "Could not load this customer.");
    }
}
