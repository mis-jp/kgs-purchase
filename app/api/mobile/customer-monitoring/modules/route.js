import { MOBILE_SUBMODULES, aiSubmoduleStatus } from "@/lib/mobile-monitoring";
import { loadMobileYear, mobileFail, mobileOk, mobileOptions } from "../_lib";

export const dynamic = "force-dynamic";

export function OPTIONS() {
    return mobileOptions();
}

export async function GET(request) {
    try {
        const loaded = await loadMobileYear(request);
        return mobileOk({
            module: "customer-monitoring",
            year: loaded.year,
            syncedAt: loaded.syncedAt,
            filters: loaded.filters,
            options: loaded.options,
            submodules: MOBILE_SUBMODULES,
            ai: aiSubmoduleStatus(),
        });
    } catch (err) {
        return mobileFail(err.status || 502, err.message || "Could not load the submodules.");
    }
}
