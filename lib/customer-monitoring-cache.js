import crypto from "node:crypto";

const hits = new Map();
const inflight = new Map();
const TTL_MS = 10 * 60 * 1000;

export function clearCustomerMonitoringYear(year) {
    const prefix = `${Number(year)}:`;
    for (const key of hits.keys()) {
        if (String(key).startsWith(prefix)) hits.delete(key);
    }
}

/** Keeps one prepared year in memory so a repeat open in this process skips MySQL. */
export async function rememberCustomerMonitoringYear(key, loader) {
    const hit = hits.get(key);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
    const value = await loader();
    hits.set(key, { at: Date.now(), value });
    return value;
}

function listed(values, upper) {
    const normalized = (values || []).map((value) => {
        const text = String(value || "").trim();
        return upper ? text.toUpperCase() : text;
    }).filter(Boolean);
    return [...new Set(normalized)].sort();
}

/** Stable identity for one saved board, rollup, or people list. */
export function customerMonitoringCacheParts({
    branchIds = [],
    months = [],
    allowedBranchIds = null,
    itemClasses = [],
    orderTypes = [],
    extra = null,
} = {}) {
    return {
        branchIds: listed(branchIds, true),
        months: listed(months, false).map((value) => value.slice(-2)).filter((value) => /^\d{2}$/.test(value)).sort(),
        allowed: allowedBranchIds == null ? "*" : listed(allowedBranchIds, true),
        itemClasses: listed(itemClasses, true),
        orderTypes: listed(orderTypes, true),
        extra,
    };
}

export function customerMonitoringCacheHash(kind, year, parts) {
    return crypto.createHash("sha1").update(JSON.stringify({ kind, year: Number(year), parts })).digest("hex");
}

/** One compute for a key, even when several requests arrive together. */
export function singleFlight(key, loader) {
    const existing = inflight.get(key);
    if (existing) return existing;
    const job = Promise.resolve().then(loader).finally(() => {
        if (inflight.get(key) === job) inflight.delete(key);
    });
    inflight.set(key, job);
    return job;
}
