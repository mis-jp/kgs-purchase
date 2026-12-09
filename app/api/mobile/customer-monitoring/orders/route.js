import { filterOrders, orderCard, pageSlice } from "@/lib/mobile-monitoring";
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
        if (loaded.productReport) {
            const access = await getRequestBranchAccess(request);
            const page = await MySqlService.getCustomerMonitoringOrderPage({
                year: loaded.year,
                branchIds: loaded.filters.branch,
                months: loaded.filters.month ? [loaded.filters.month] : [],
                allowedBranchIds: access?.allBranches ? null : (access?.branchIds || []),
                itemClasses: loaded.filters.itemClass || [],
                orderTypes: loaded.filters.orderType || [],
                q: loaded.filters.q,
                page: loaded.searchParams.get("page"),
                pageSize: loaded.searchParams.get("pageSize"),
            });
            return mobileOk({
                year: loaded.year,
                recordSource: loaded.recordSource || "",
                filters: loaded.filters,
                options: loaded.options,
                orders: page.rows.map((row) => orderCard({
                    orderType: row.orderType,
                    orderNbr: row.orderNbr,
                    date: row.date,
                    customerId: row.customerId,
                    customerName: row.customerName || "",
                    branchIds: [row.branchId],
                    qty: Number(row.qty) || 0,
                    amount: Number(row.amount) || 0,
                })),
                page: page.page,
                pageSize: page.pageSize,
                totalCount: page.total,
                hasMore: page.page * page.pageSize < page.total,
            });
        }
        const orders = filterOrders(loaded.report.orders, {
            ...loaded.filters,
            quietIds: (loaded.report.quietCustomers || []).map((row) => row.customerId),
        }, loaded.names);
        const page = pageSlice(orders, loaded.searchParams.get("page"), loaded.searchParams.get("pageSize"));
        return mobileOk({
            year: loaded.year,
            recordSource: loaded.recordSource || "",
            filters: loaded.filters,
            options: loaded.options,
            orders: page.rows.map((row) => orderCard({ ...row, customerName: loaded.names[row.customerId]?.customerName || "" })),
            page: page.page,
            pageSize: page.pageSize,
            totalCount: page.totalCount,
            hasMore: page.hasMore,
        });
    } catch (err) {
        return mobileFail(err.status || 502, err.message || "Could not load orders.");
    }
}
