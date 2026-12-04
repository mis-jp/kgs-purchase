import { POST as syncMonth, dynamic, maxDuration } from "../../../customer-monitoring/sync/route";
import { mobileFail, mobileOk, mobileOptions } from "../_lib";

export { dynamic, maxDuration };

export function OPTIONS() {
    return mobileOptions();
}

export async function POST(request) {
    const response = await syncMonth(request);
    const body = await response.json().catch(() => ({}));
    if (!response.ok) return mobileFail(response.status, body.message || "Could not sync this month.");
    return mobileOk(body);
}
