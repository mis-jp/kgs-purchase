const hits = new Map();
const TTL_MS = 60 * 1000;

export function clearCustomerMonitoringYear(year) {
    const prefix = `${Number(year)}:`;
    for (const key of hits.keys()) {
        if (String(key).startsWith(prefix)) hits.delete(key);
    }
}

/** Keeps one prepared year in memory so branch and month changes do not re-read every order. */
export async function rememberCustomerMonitoringYear(key, loader) {
    const hit = hits.get(key);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
    const value = await loader();
    hits.set(key, { at: Date.now(), value });
    return value;
}
