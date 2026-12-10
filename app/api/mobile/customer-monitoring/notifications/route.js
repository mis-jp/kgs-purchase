import { buildMobileNotifications } from "@/lib/mobile-monitoring";
import { loadMobileYear, mobileFail, mobileOk, mobileOptions } from "../_lib";

export const dynamic = "force-dynamic";

export function OPTIONS() {
    return mobileOptions();
}

export async function GET(request) {
    try {
        const loaded = await loadMobileYear(request);
        const notifications = buildMobileNotifications({
            year: loaded.year,
            syncedAt: loaded.syncedAt,
            coverage: loaded.coverage,
            report: loaded.report,
            unsoldMachines: loaded.machines.metrics?.unsold || 0,
            machineCount: loaded.machines.metrics?.machines || 0,
            quietDays: loaded.filters?.quietDays || 45,
        });
        return mobileOk({
            year: loaded.year,
            recordSource: loaded.recordSource || "",
            filters: loaded.filters,
            count: notifications.length,
            notifications,
        });
    } catch (err) {
        return mobileFail(err.status || 502, err.message || "Could not load notifications.");
    }
}
