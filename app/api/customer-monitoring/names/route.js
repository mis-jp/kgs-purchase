import { NextResponse } from "next/server";
import { AcumaticaService } from "@/services/acumatica";
import { withAcumaticaCredential } from "@/lib/acumatica-system-auth";
import { getSessionFromRequest } from "@/lib/session-store";

export const dynamic = "force-dynamic";

const NO_STORE = { headers: { "Cache-Control": "no-store" } };

function cleanId(value) {
    return String(value || "").trim().replace(/[^A-Za-z0-9_-]/g, "");
}

export async function GET(request) {
    try {
        const ids = [...new Set(
            String(new URL(request.url).searchParams.get("ids") || "")
                .split(",")
                .map(cleanId)
                .filter(Boolean)
        )].slice(0, 20);
        if (!ids.length) return NextResponse.json({ names: {} }, NO_STORE);

        const userCredential = getSessionFromRequest(request);
        const names = {};
        let cursor = 0;
        async function next() {
            while (cursor < ids.length) {
                const id = ids[cursor];
                cursor += 1;
                try {
                    const record = await withAcumaticaCredential(
                        userCredential,
                        (cookie) => AcumaticaService.fetchCustomerRecord(cookie, id),
                        { label: "CustomerMonitoring" }
                    );
                    if (record?.customerId) names[record.customerId] = record;
                } catch (err) {
                    console.warn("[CustomerMonitoring] name skipped:", id, err.message);
                }
            }
        }
        await Promise.all(Array.from({ length: Math.min(4, ids.length) }, () => next()));
        return NextResponse.json({ names }, NO_STORE);
    } catch (err) {
        console.error("[Customer names]", err);
        return NextResponse.json({ message: err.message || "Could not load customer names." }, { status: 502, ...NO_STORE });
    }
}
