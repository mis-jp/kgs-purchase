import { filterMachines, pageSlice } from "@/lib/mobile-monitoring";
import { loadMobileYear, mobileFail, mobileOk, mobileOptions } from "../_lib";

export const dynamic = "force-dynamic";

export function OPTIONS() {
    return mobileOptions();
}

export async function GET(request) {
    try {
        const loaded = await loadMobileYear(request);
        if (loaded.modeInvalid) return mobileFail(400, "Choose a machine view: machines, unsold, customers, or supplies.");
        const rows = filterMachines(loaded);
        const page = pageSlice(rows, loaded.searchParams.get("page"), loaded.searchParams.get("pageSize"));
        return mobileOk({
            year: loaded.year,
            syncedAt: loaded.syncedAt,
            filters: loaded.filters,
            options: loaded.options,
            metrics: loaded.machines.metrics,
            families: loaded.machines.families,
            mode: loaded.filters.mode,
            rows: page.rows,
            page: page.page,
            pageSize: page.pageSize,
            totalCount: page.totalCount,
            hasMore: page.hasMore,
        });
    } catch (err) {
        return mobileFail(err.status || 502, err.message || "Could not load machines.");
    }
}
