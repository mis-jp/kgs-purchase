import { NextResponse } from "next/server";
import { buildCustomerAnalysis } from "@/lib/customer-analysis";
import { parseQuietDays } from "@/lib/customer-monitoring";
import { loadMobileYear } from "@/app/api/mobile/customer-monitoring/_lib";

export const dynamic = "force-dynamic";

const NO_STORE = { headers: { "Cache-Control": "no-store" } };

export async function GET(request) {
    try {
        const loaded = await loadMobileYear(request);
        return NextResponse.json({
            year: loaded.year,
            syncedAt: loaded.syncedAt,
            restricted: loaded.restricted,
            filters: loaded.filters,
            options: loaded.options,
            analysis: buildCustomerAnalysis(loaded.report, loaded.machines, { quietDays: parseQuietDays(loaded.filters?.quietDays) }),
            salespeople: loaded.salespeople || [],
            creators: loaded.creators || [],
            salespersonClients: loaded.salespersonClients || [],
            creatorClients: loaded.creatorClients || [],
            peopleCoverage: loaded.peopleCoverage || null,
            discount: loaded.discount || null,
            documents: loaded.documents || null,
            compare: loaded.compare || null,
        }, NO_STORE);
    } catch (err) {
        console.error("[Customer analysis]", err);
        return NextResponse.json({ message: err.message || "Could not load the analysis." }, { status: err.status || 502, ...NO_STORE });
    }
}
