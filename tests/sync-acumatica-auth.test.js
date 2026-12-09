import test from "node:test";
import assert from "node:assert/strict";
import {
    planAfterLoginFailure,
    planSystemLogin,
} from "../lib/acumatica-session-plan.js";
import {
    classifyAcumaticaAuthFailure,
    isAcumaticaLoginLimit,
    isAcumaticaUnauthorized,
} from "../lib/acumatica-retry.js";

test("a fresh system session is reused instead of opening another API login", () => {
    assert.equal(
        planSystemLogin({ forceRefresh: false, hasFresh: true, hasStale: true, loginLimited: false }),
        "reuse-fresh"
    );
});

test("while the API login limit is active the last cookie is kept", () => {
    assert.equal(
        planSystemLogin({ forceRefresh: true, hasFresh: false, hasStale: true, loginLimited: true }),
        "reuse-stale"
    );
    assert.equal(
        planSystemLogin({ forceRefresh: false, hasFresh: false, hasStale: true, loginLimited: true }),
        "reuse-stale"
    );
});

test("login limit with no saved session waits instead of signing in again", () => {
    assert.equal(
        planSystemLogin({ forceRefresh: true, hasFresh: false, hasStale: false, loginLimited: true }),
        "wait"
    );
});

test("a failed refresh keeps the previous cookie when Acumatica refuses another login", () => {
    assert.equal(
        planAfterLoginFailure({ forceRefresh: true, hasPrevious: true, loginLimit: true }),
        "keep-previous"
    );
    assert.equal(
        planAfterLoginFailure({ forceRefresh: true, hasPrevious: false, loginLimit: true }),
        "fail"
    );
    assert.equal(
        planAfterLoginFailure({ forceRefresh: true, hasPrevious: true, loginLimit: false }),
        "fail"
    );
});

test("API login limit is not treated as an expired session", () => {
    const body = JSON.stringify({
        exceptionMessage: "API Login Limit",
        message: "An error has occurred.",
    });
    assert.equal(classifyAcumaticaAuthFailure(401, body), "login_limit");
    assert.equal(classifyAcumaticaAuthFailure(401, ""), "acumatica_expired");
    assert.equal(classifyAcumaticaAuthFailure(403, "API Login Limit"), "login_limit");
    assert.equal(classifyAcumaticaAuthFailure(403, "Forbidden"), "forbidden");
    assert.equal(classifyAcumaticaAuthFailure(500, body), null);
    assert.equal(isAcumaticaLoginLimit(new Error("Acumatica API Login Limit reached.")), true);
    assert.equal(isAcumaticaUnauthorized(new Error("Acumatica API Login Limit reached.")), false);
});
