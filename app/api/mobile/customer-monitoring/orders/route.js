import { filterOrders, orderCard, pageSlice } from "@/lib/mobile-monitoring";
import { loadMobileYear, mobileFail, mobileOk, mobileOptions } from "../_lib";

export const dynamic = "force-dynamic";

export function OPTIONS() {
    return mobileOptions();
}

export async function GET(request) {
    try {
        const loaded = await loadMobileYear(request);
        const orders = filterOrders(loaded.report.orders, {
            ...loaded.filters,
            quietIds: (loaded.report.quietCustomers || []).map((row) => row.customerId),
        }, loaded.names);
        const page = pageSlice(orders, loaded.searchParams.get("page"), loaded.searchParams.get("pageSize"));
        return mobileOk({
            year: loaded.year,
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
