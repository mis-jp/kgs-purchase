import { NextResponse } from "next/server";
import { AuthService } from "@/services/auth";
import { getSessionFromRequest, getSessionCookies, deleteSession, getSessionIdFromRequest } from "@/lib/session-store";
import { buildAppRedirectUrl, clearAllCookies } from "@/lib/base-path";
import { removePersistedAppSession } from "@/lib/persist-session";

export async function GET(request) {
    console.log("[Logout] Clearing session and redirecting to /signin");
    const sessionId = getSessionIdFromRequest(request);
    const cookie = getSessionFromRequest(request);

    // End this user's Acumatica sessions only — never clear the shared system
    // sync session (that must stay logged in across user logouts / restarts).
    // Token sign-in used to also leave a cookie session behind; log both out
    // so neither one keeps an API login slot.
    const cookieBackup = sessionId ? getSessionCookies(sessionId, "main") : null;
    if (cookieBackup) {
        await AuthService.logout(cookieBackup).catch(() => {});
    }
    if (cookie && cookie !== "__bypass__" && cookie !== cookieBackup) {
        await AuthService.logout(cookie).catch(() => {});
    }
    if (sessionId) {
        deleteSession(sessionId);
        await removePersistedAppSession(sessionId);
    }

    const expired = request.nextUrl.searchParams.get("expired") === "1";
    const signInUrl = buildAppRedirectUrl(
        request,
        expired ? "/signin?expired=1" : "/signin"
    );
    const response = NextResponse.redirect(signInUrl);
    clearAllCookies(request, response);
    return response;
}
