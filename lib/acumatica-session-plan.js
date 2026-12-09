/**
 * Pure decisions for the shared Acumatica system login.
 * A login-limit response must keep the last cookie — deleting it is what
 * turns one refused sign-in into repeated Unauthorized syncs.
 */

export function planSystemLogin({
    forceRefresh = false,
    hasFresh = false,
    hasStale = false,
    loginLimited = false,
} = {}) {
    if (!forceRefresh && hasFresh) return "reuse-fresh";
    if (loginLimited) return hasStale ? "reuse-stale" : "wait";
    return "login";
}

export function planAfterLoginFailure({
    forceRefresh = false,
    hasPrevious = false,
    loginLimit = false,
} = {}) {
    // After a real 401, handing back the same dead cookie loops forever.
    // Login limit is different: there is no new session, so the previous cookie
    // is the only one that can still work.
    if (hasPrevious && (loginLimit || !forceRefresh)) return "keep-previous";
    return "fail";
}
