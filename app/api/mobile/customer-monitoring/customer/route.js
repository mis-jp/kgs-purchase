import { customerCard, orderCard } from "@/lib/mobile-monitoring";
import { MySqlService } from "@/services/mysql";
import { getRequestBranchAccess } from "@/lib/branch-access";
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
        let orders = (loaded.report.orders || []).filter((order) => order.customerId === customerId).slice(0, 40);
        let salespeople = "";
        let createdBy = "";
        if (loaded.productReport) {
            const access = await getRequestBranchAccess(request);
            const detail = await MySqlService.getCustomerMonitoringCustomerDetail({
                year: loaded.year,
                customerId,
                branchIds: loaded.filters.branch,
                months: loaded.filters.month ? [loaded.filters.month] : [],
                allowedBranchIds: access?.allBranches ? null : (access?.branchIds || []),
                itemClasses: loaded.filters.itemClass || [],
                orderTypes: loaded.filters.orderType || [],
            });
            orders = (detail?.orders || []).map((order) => ({
                orderType: order.orderType,
                orderNbr: order.orderNbr,
                date: order.date,
                customerId: order.customerId,
                branchIds: [order.branchId],
                qty: Number(order.qty) || 0,
                amount: Number(order.amount) || 0,
            }));
            salespeople = String(detail?.summary?.salespeople || "").trim();
            createdBy = String(detail?.summary?.createdBy || "").trim();
        }
        return mobileOk({
            year: loaded.year,
            recordSource: loaded.recordSource || "",
            filters: loaded.filters,
            customer: {
                ...customerCard(row),
                customerStatus: loaded.names[customerId]?.customerStatus || "",
                salespeople,
                createdBy,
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
