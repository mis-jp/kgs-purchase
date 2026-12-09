import { aiSubmoduleStatus } from "@/lib/mobile-monitoring";
import { mobileOk, mobileOptions } from "../_lib";

export const dynamic = "force-dynamic";

export function OPTIONS() {
    return mobileOptions();
}

export async function GET() {
    return mobileOk(aiSubmoduleStatus());
}
