import { NextResponse } from "next/server";
import { MySqlService } from "@/services/mysql";
import { getCached } from "@/lib/server-cache";
import { machineFamily } from "@/lib/machines";

export const dynamic = "force-dynamic";

const NO_STORE = { headers: { "Cache-Control": "no-store" } };

export async function GET() {
    try {
        const machines = await getCached("cm-machine-catalog", 10 * 60 * 1000, () => MySqlService.getMachineCatalog());
        return NextResponse.json({
            machines: machines.map((machine) => ({
                ...machine,
                family: machineFamily(machine),
            })),
        }, NO_STORE);
    } catch (err) {
        console.error("[Machine catalog]", err);
        return NextResponse.json({ message: err.message || "Could not load the machine list." }, { status: 502, ...NO_STORE });
    }
}
