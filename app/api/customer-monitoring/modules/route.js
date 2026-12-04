import { NextResponse } from "next/server";
import { WEB_SUBMODULES, aiSubmoduleStatus } from "@/lib/mobile-monitoring";
import { loadMobileYear } from "@/app/api/mobile/customer-monitoring/_lib";

export const dynamic = "force-dynamic";

const NO_STORE = { headers: { "Cache-Control": "no-store" } };

export async function GET(request) {
    try {
        const loaded = await loadMobileYear(request);
        return NextResponse.json({
            module: "customer-monitoring",
            year: loaded.year,
            syncedAt: loaded.syncedAt,
            filters: loaded.filters,
            options: loaded.options,
            submodules: WEB_SUBMODULES,
            ai: aiSubmoduleStatus(),
        }, NO_STORE);
    } catch (err) {
        console.error("[Customer monitoring modules]", err);
        return NextResponse.json({ message: err.message || "Could not load the submodules." }, { status: err.status || 502, ...NO_STORE });
    }
}
