import { buildCustomerAnalysis } from "@/lib/customer-analysis";
import { loadMobileYear, mobileFail, mobileOk, mobileOptions } from "../_lib";

export const dynamic = "force-dynamic";

export function OPTIONS() {
    return mobileOptions();
}

export async function GET(request) {
    try {
        const loaded = await loadMobileYear(request);
        return mobileOk({
            year: loaded.year,
            recordSource: loaded.recordSource || "",
            syncedAt: loaded.syncedAt,
            restricted: loaded.restricted,
            filters: loaded.filters,
            options: loaded.options,
            analysis: loaded.syncedAt || loaded.restricted
                ? buildCustomerAnalysis(loaded.report, loaded.machines, { quietDays: loaded.filters?.quietDays || 45 })
                : null,
            salespeople: loaded.salespeople || [],
            creators: loaded.creators || [],
            salespersonClients: loaded.salespersonClients || [],
            creatorClients: loaded.creatorClients || [],
            peopleCoverage: loaded.peopleCoverage || null,
            discount: loaded.discount || null,
            documents: loaded.documents || null,
            compare: loaded.compare || null,
        });
    } catch (err) {
        return mobileFail(err.status || 502, err.message || "Could not load the analysis.");
    }
}
