/** Order numbers Acumatica has that MySQL does not. */
export function missingPurchaseOrderNbrs(remoteNbrs = [], localNbrs = []) {
    const local = new Set(
        (localNbrs || []).map((nbr) => String(nbr || "").trim().toUpperCase()).filter(Boolean)
    );
    const missing = [];
    const seen = new Set();
    for (const raw of remoteNbrs || []) {
        const nbr = String(raw || "").trim();
        const key = nbr.toUpperCase();
        if (!nbr || seen.has(key) || local.has(key)) continue;
        seen.add(key);
        missing.push(nbr);
    }
    return missing;
}
