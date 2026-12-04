import { NextResponse } from "next/server";
import { aiSubmoduleStatus } from "@/lib/mobile-monitoring";

export const dynamic = "force-dynamic";

export async function GET() {
    return NextResponse.json(aiSubmoduleStatus(), { headers: { "Cache-Control": "no-store" } });
}
