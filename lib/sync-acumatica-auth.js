/**
 * Fresh Acumatica cookie login for long-running sync jobs.
 * OAuth/user tokens expire mid-full-sync; cookie login can be refreshed.
 * Prefer reusing / keeping the system session so Acumatica login slots are not burned.
 */
import { AuthService } from "@/services/auth";
import {
    getAcumaticaBaseUrl,
    getAcumaticaCompany,
    getAcumaticaCredentialCandidates,
    unwrapEnvValue,
} from "@/lib/acumatica-env";
import { isAcumaticaLoginLimit } from "@/lib/acumatica-retry";
import {
    planAfterLoginFailure,
    planSystemLogin,
} from "@/lib/acumatica-session-plan";
import {
    getCachedSystemCredential,
    rememberSystemCredential,
    touchSystemCredential,
} from "@/lib/acumatica-system-auth";

function cookiesToString(cookies) {
    if (!Array.isArray(cookies) || cookies.length === 0) return "";
    return cookies
        .map((c) => String(c).split(";")[0].trim())
        .filter(Boolean)
        .join("; ");
}

async function loginOnce(username, password, company) {
    const cookies = await AuthService.login({
        username,
        password,
        company: company || undefined,
    });
    const cookieString = cookiesToString(cookies);
    if (!cookieString) {
        throw new Error("Acumatica login returned no session cookies.");
    }
    return cookieString;
}

const LOGIN_LIMIT_COOLDOWN_MS = 30 * 60 * 1000;

function loginState() {
    if (!globalThis.__kgs_acu_login_state__) {
        globalThis.__kgs_acu_login_state__ = { until: 0, inflight: null };
    }
    return globalThis.__kgs_acu_login_state__;
}

function isLoginLimitError(err) {
    return isAcumaticaLoginLimit(err);
}

/**
 * A brand-new login that Acumatica immediately rejects must be logged out so
 * it does not occupy an API slot. The previous cookie stays in the cache.
 */
async function acceptNewSession(cookie, previous, label) {
    const probe = await AuthService.validateSession(cookie);
    if (probe?.reason === "acumatica_expired" || probe?.reason === "login_limit") {
        await AuthService.logout(cookie).catch(() => {});
        const rejected = probe.reason === "acumatica_expired";
        if (rejected) {
            // Don't open another session on the next keep-alive tick.
            const state = loginState();
            state.until = Math.max(state.until, Date.now() + 5 * 60 * 1000);
        }
        const err = new Error(
            rejected
                ? "Acumatica login did not stay signed in."
                : "Acumatica API Login Limit reached."
        );
        err.code = rejected ? "session_rejected" : "login_limit";
        throw err;
    }

    const tier = String(label || "").startsWith("secondary") ? "secondary" : "primary";
    rememberSystemCredential(cookie, undefined, { tier });
    if (previous && previous !== cookie) {
        await AuthService.logout(previous).catch(() => {});
        console.log(`>>> [Sync Auth] Logged out the previous Acumatica session after ${label} login`);
    }
    console.log(`>>> [Sync Auth] ${label} Acumatica login succeeded`);
    return cookie;
}

function reuseExistingSession(reason) {
    const existing = getCachedSystemCredential({ allowStale: true });
    if (existing) {
        touchSystemCredential();
        console.log(`>>> [Sync Auth] Keeping existing Acumatica session (${reason})`);
        return existing;
    }
    return null;
}

export async function systemLoginForCompany(acumaticaCompany, { forceRefresh = false } = {}) {
    const state = loginState();
    const fresh = getCachedSystemCredential();
    const stale = getCachedSystemCredential({ allowStale: true });
    const plan = planSystemLogin({
        forceRefresh,
        hasFresh: Boolean(fresh),
        hasStale: Boolean(stale),
        loginLimited: Date.now() < state.until,
    });

    if (plan === "reuse-fresh") {
        touchSystemCredential();
        return fresh;
    }
    if (plan === "reuse-stale") {
        return reuseExistingSession("login limit active");
    }
    if (plan === "wait") {
        throw new Error(
            "Acumatica API Login Limit reached. No saved session is available; waiting for an existing API login to expire."
        );
    }

    if (state.inflight) return state.inflight;

    state.inflight = (async () => {
        try {
            getAcumaticaBaseUrl();
        } catch {
            throw new Error("Acumatica system credentials are not configured in the environment.");
        }

        const candidates = getAcumaticaCredentialCandidates();
        if (!candidates.length) {
            throw new Error("Acumatica system credentials are not configured in the environment.");
        }

        const company = unwrapEnvValue(acumaticaCompany || getAcumaticaCompany() || "");
        const previous = getCachedSystemCredential({ allowStale: true });

        let lastErr;
        for (let i = 0; i < candidates.length; i++) {
            const { username, password } = candidates[i];
            const label = i === 0 ? "primary" : "secondary";
            try {
                const cookie = await loginOnce(username, password, company);
                return await acceptNewSession(cookie, previous, label);
            } catch (err) {
                lastErr = err;
                console.warn(
                    `>>> [Sync Auth] ${label} login${company ? ` for ${company}` : ""} failed:`,
                    err.message
                );
                if (isLoginLimitError(err)) {
                    state.until = Date.now() + LOGIN_LIMIT_COOLDOWN_MS;
                    const kept = reuseExistingSession("login limit");
                    if (kept) return kept;
                    break;
                }
                if (err?.code === "session_rejected" || !company) {
                    if (err?.code === "session_rejected") break;
                    continue;
                }
                try {
                    const cookie = await loginOnce(username, password, "");
                    return await acceptNewSession(cookie, previous, `${label} (no company)`);
                } catch (err2) {
                    lastErr = err2;
                    console.warn(`>>> [Sync Auth] ${label} login without company failed:`, err2.message);
                    if (isLoginLimitError(err2)) {
                        state.until = Date.now() + LOGIN_LIMIT_COOLDOWN_MS;
                        const kept = reuseExistingSession("login limit");
                        if (kept) return kept;
                        break;
                    }
                    if (err2?.code === "session_rejected") break;
                }
            }
        }

        const after = planAfterLoginFailure({
            forceRefresh,
            hasPrevious: Boolean(previous),
            loginLimit: isLoginLimitError(lastErr),
        });
        if (after === "keep-previous") {
            console.warn(
                `>>> [Sync Auth] Login failed; keeping previous Acumatica session: ${lastErr?.message || "unknown"}`
            );
            touchSystemCredential();
            return previous;
        }

        throw new Error(
            `Acumatica login failed for ${company || "(default)"}: ${lastErr?.message || "unknown error"}`
        );
    })().finally(() => {
        state.inflight = null;
    });

    return state.inflight;
}

export function hasSystemAcumaticaCredentials() {
    try {
        getAcumaticaBaseUrl();
    } catch {
        return false;
    }
    return getAcumaticaCredentialCandidates().length > 0;
}

export function isUnauthorizedError(err) {
    const msg = String(err?.message || err || "");
    return /unauthorized|401/i.test(msg);
}

/**
 * Prefer a system cookie for sync. Reuse the in-memory / persisted session when
 * possible so full sync does not burn Acumatica API login slots on every section.
 */
export async function obtainSyncCredential({
    companyName,
    sessionCookie,
    sessionId,
    getSessionCookies,
    getCompanyCredential,
} = {}) {
    try {
        const { ensureAcumaticaKeepAlive } = await import("@/lib/acumatica-keepalive");
        ensureAcumaticaKeepAlive();
    } catch {
        /* keep-alive is best-effort */
    }

    const cached = getCachedSystemCredential({ allowStale: true });
    if (cached) {
        try {
            const probe = await AuthService.validateSession(cached);
            if (probe?.ok) {
                touchSystemCredential();
                console.log(">>> [Sync Auth] Reusing cached ACU_* session");
                return cached;
            }
            if (probe?.reason === "login_limit") {
                touchSystemCredential();
                console.warn(">>> [Sync Auth] API login limit — keeping the saved Acumatica session");
                return cached;
            }
            if (probe?.reason === "acumatica_expired") {
                // Do not delete the saved cookie until a replacement login succeeds.
                console.warn(">>> [Sync Auth] Cached ACU_* session expired — signing in again");
                try {
                    const cookie = await systemLoginForCompany(companyName, { forceRefresh: true });
                    if (cookie) return cookie;
                } catch (err) {
                    console.warn(">>> [Sync Auth] Re-login failed; keeping saved session:", err.message);
                }
                const kept = getCachedSystemCredential({ allowStale: true });
                if (kept) return kept;
            } else {
                // Network / degraded / forbidden — still try the cookie; caller handles failures.
                touchSystemCredential();
                console.log(">>> [Sync Auth] Reusing cached ACU_* session (probe degraded)");
                return cached;
            }
        } catch (probeErr) {
            console.warn(">>> [Sync Auth] Session probe failed; trying cached cookie:", probeErr.message);
            touchSystemCredential();
            return cached;
        }
    }

    if (sessionCookie && sessionCookie !== "__bypass__") return sessionCookie;
    if (sessionId && typeof getSessionCookies === "function") {
        const fromCookies = getSessionCookies(sessionId, "main");
        if (fromCookies && fromCookies !== "__bypass__") return fromCookies;
    }
    if (sessionId && typeof getCompanyCredential === "function") {
        const fromCompany = getCompanyCredential(sessionId, "main");
        if (fromCompany && fromCompany !== "__bypass__") return fromCompany;
    }

    if (hasSystemAcumaticaCredentials()) {
        try {
            const cookie = await systemLoginForCompany(companyName);
            console.log(">>> [Sync Auth] Using ACU_* Acumatica session");
            return cookie;
        } catch (err) {
            console.warn(">>> [Sync Auth] ACU_* login failed, trying session:", err.message);
            const kept = getCachedSystemCredential({ allowStale: true });
            if (kept) return kept;
        }
    }

    return null;
}
