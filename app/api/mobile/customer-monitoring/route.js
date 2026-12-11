import { customerCard, filterCustomers, pageSlice } from "@/lib/mobile-monitoring";
import { loadMobileYear, mobileFail, mobileOk, mobileOptions } from "./_lib";

export const dynamic = "force-dynamic";

export function OPTIONS() {
    return mobileOptions();
}

export async function GET(request) {
    try {
        const loaded = await loadMobileYear(request);
        const { searchParams, report } = loaded;
        const customers = filterCustomers({
            all: report.customers,
            quiet: report.quietCustomers,
        }, loaded.filters);
        const page = pageSlice(customers, searchParams.get("page"), searchParams.get("pageSize"));
        return mobileOk({
            year: loaded.year,
            recordSource: loaded.recordSource || "",
            syncedAt: loaded.syncedAt,
            restricted: loaded.restricted,
            filters: loaded.filters,
            options: loaded.options,
            metrics: report.metrics,
            branches: report.branches,
            months: report.months,
            coverage: loaded.coverage,
            machines: loaded.machines.metrics,
            salespeople: loaded.salespeople || [],
            creators: loaded.creators || [],
            salespersonClients: loaded.salespersonClients || [],
            creatorClients: loaded.creatorClients || [],
            peopleCoverage: loaded.peopleCoverage || null,
            discount: loaded.discount || null,
            documents: loaded.documents || null,
            compare: loaded.compare || null,
            compares: loaded.compares || [],
            customers: page.rows.map(customerCard),
            page: page.page,
            pageSize: page.pageSize,
            totalCount: page.totalCount,
            hasMore: page.hasMore,
        });
    } catch (err) {
        return mobileFail(err.status || 502, err.message || "Could not load customer monitoring.");
    }
}
