/**
 * Supplies a machine owner is expected to reorder.
 * A wide-format printer with no ink, or a DTF printer with no film, shows up here.
 */
export const SUPPLY_GROUPS = [
    { id: "dtf-ink", label: "DTF ink", kind: "ink", classes: ["DTFINK"], kinds: ["dtf"] },
    { id: "dtf-media", label: "DTF film and powder", kind: "media", classes: ["DTFCONSU"], kinds: ["dtf"] },
    { id: "subli-ink", label: "Sublimation ink", kind: "ink", classes: ["SUBLIINK"], kinds: ["sublimation"] },
    { id: "subli-media", label: "Sublimation paper and fabric", kind: "media", classes: ["SUBLIFBRIC", "PHOTOPAPER", "SUBLIMTION"], kinds: ["sublimation", "heat"] },
    { id: "solvent-ink", label: "Solvent and eco-solvent ink", kind: "ink", classes: ["SOLVENT", "ECOSOLVENT"], kinds: ["solvent", "printer"] },
    { id: "uv-ink", label: "UV ink", kind: "ink", classes: ["UV", "UVPASTE"], kinds: ["uv"] },
    { id: "textile", label: "Textile supplies", kind: "media", classes: ["TEXTILE"], kinds: ["textile"] },
    { id: "print-parts", label: "Print heads and nozzles", kind: "parts", classes: ["PRINTHEAD", "HEAD PARTS", "NOZZLEPT"], kinds: ["dtf", "sublimation", "solvent", "uv", "printer", "textile"] },
    { id: "laser-parts", label: "Laser tubes", kind: "parts", classes: ["LASER TUBE"], kinds: ["laser"] },
    { id: "laminating", label: "Laminating film", kind: "media", classes: ["LAMINATING"], kinds: ["laminator"] },
];

const CLASS_TO_GROUP = new Map();
for (const group of SUPPLY_GROUPS) {
    for (const itemClass of group.classes) CLASS_TO_GROUP.set(itemClass.toUpperCase(), group);
}

export const SUPPLY_ITEM_CLASSES = [...CLASS_TO_GROUP.keys()];

export function supplyGroupForClass(itemClass) {
    return CLASS_TO_GROUP.get(String(itemClass || "").trim().toUpperCase()) || null;
}

/** What kind of supplies this machine should pull. Named from the model, then the family. */
export function machineKind(machine) {
    const name = String(machine?.name || machine?.description || "").toLowerCase();
    const family = String(machine?.family || "");
    if (/powder shaker|\bdtf\b/.test(name)) return "dtf";
    if (/sublim/.test(name)) return "sublimation";
    if (/eco-?solvent|\bsolvent\b/.test(name) || family === "Solvent printer") return "solvent";
    if (/\buv\b/.test(name) || family === "UV printer") return "uv";
    if (/textile/.test(name)) return "textile";
    if (family === "Heat press") return "heat";
    if (family === "Laser") return "laser";
    if (family === "Laminator") return "laminator";
    if (family === "Printer") return "printer";
    return "";
}

function addAmount(map, key, row) {
    const held = map.get(key) || {
        inventoryId: key,
        name: row.name || row.description || key,
        groupId: row.groupId,
        qty: 0,
        amount: 0,
        lastDate: "",
    };
    held.qty += Number(row.qty) || 0;
    held.amount += Number(row.amount) || 0;
    if (row.name || row.description) held.name = row.name || row.description;
    const date = String(row.lastDate || row.date || "").slice(0, 10);
    if (date > held.lastDate) held.lastDate = date;
    map.set(key, held);
    return held;
}

/**
 * For each customer who bought a machine, list the supply groups that go with
 * those machines and that they have no purchase for, plus machine families
 * they have not bought.
 */
export function buildSupplyGap({ customers = [], coverage, purchases = [] } = {}) {
    const names = new Map((customers || []).map((row) => [row.customerId, row]));
    const byCustomer = new Map();
    const soldItems = new Map();

    for (const row of purchases || []) {
        const group = supplyGroupForClass(row.itemClass) || (row.groupId ? SUPPLY_GROUPS.find((item) => item.id === row.groupId) : null);
        if (!group) continue;
        const customerId = String(row.customerId || "").trim();
        const inventoryId = String(row.inventoryId || "").trim();
        if (!customerId || !inventoryId) continue;
        const tagged = { ...row, groupId: group.id, name: row.name || row.description || inventoryId };
        const held = byCustomer.get(customerId) || new Map();
        addAmount(held, inventoryId, tagged);
        byCustomer.set(customerId, held);

        const sold = soldItems.get(inventoryId) || {
            inventoryId,
            name: tagged.name,
            groupId: group.id,
            amount: 0,
            customers: new Set(),
        };
        sold.amount += Number(row.amount) || 0;
        sold.customers.add(customerId);
        if (tagged.name) sold.name = tagged.name;
        soldItems.set(inventoryId, sold);
    }

    const popular = new Map();
    for (const item of soldItems.values()) {
        const list = popular.get(item.groupId) || [];
        list.push({
            inventoryId: item.inventoryId,
            name: item.name,
            amount: item.amount,
            customers: item.customers.size,
        });
        popular.set(item.groupId, list);
    }
    for (const list of popular.values()) {
        list.sort((a, b) => b.customers - a.customers || b.amount - a.amount || a.name.localeCompare(b.name));
    }

    const catalog = (coverage?.machines || []).filter((machine) => machine.family && machine.family !== "Not on the machine list");
    const clients = (coverage?.customers || []).map((row) => {
        const profile = names.get(row.customerId) || {};
        const machines = (row.bought || [])
            .filter((item) => item.family !== "Not on the machine list")
            .map((item) => ({ ...item, kind: machineKind(item) }));
        const kinds = new Set(machines.map((item) => item.kind).filter(Boolean));
        const expected = SUPPLY_GROUPS.filter((group) => group.kinds.some((kind) => kinds.has(kind)));
        const held = byCustomer.get(row.customerId) || new Map();
        const heldGroups = new Set([...held.values()].map((item) => item.groupId));
        const missing = expected
            .filter((group) => !heldGroups.has(group.id))
            .map((group) => ({
                id: group.id,
                label: group.label,
                kind: group.kind,
                items: (popular.get(group.id) || [])
                    .filter((item) => !held.has(item.inventoryId))
                    .slice(0, 6),
            }));
        const boughtFamilies = new Set(machines.map((item) => item.family));
        const missingFamilies = [];
        const grouped = new Map();
        for (const machine of catalog) {
            if (boughtFamilies.has(machine.family)) continue;
            const bucket = grouped.get(machine.family) || { family: machine.family, count: 0, sample: [] };
            bucket.count += 1;
            if (bucket.sample.length < 4) bucket.sample.push(machine.name || machine.inventoryId);
            grouped.set(machine.family, bucket);
        }
        for (const bucket of grouped.values()) missingFamilies.push(bucket);
        missingFamilies.sort((a, b) => b.count - a.count || a.family.localeCompare(b.family));
        return {
            customerId: row.customerId,
            customerName: profile.customerName || "",
            lastOrderDate: profile.lastOrderDate || "",
            orders: profile.orders || 0,
            machines,
            supplies: [...held.values()].sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name)),
            missing,
            missingFamilies,
        };
    }).sort((a, b) => b.missing.length - a.missing.length || b.machines.length - a.machines.length || a.customerName.localeCompare(b.customerName));

    const ownersByMachine = new Map();
    for (const client of clients) {
        for (const machine of client.machines) {
            const list = ownersByMachine.get(machine.inventoryId) || [];
            list.push(client);
            ownersByMachine.set(machine.inventoryId, list);
        }
    }

    const machines = (coverage?.machines || [])
        .filter((machine) => (ownersByMachine.get(machine.inventoryId) || []).length > 0)
        .map((machine) => {
            const kind = machineKind(machine);
            const expectedIds = new Set(SUPPLY_GROUPS.filter((group) => group.kinds.includes(kind)).map((group) => group.id));
            return {
                inventoryId: machine.inventoryId,
                name: machine.name || machine.inventoryId,
                family: machine.family,
                kind,
                qty: machine.qty,
                amount: machine.amount,
                owners: (ownersByMachine.get(machine.inventoryId) || []).map((client) => ({
                    customerId: client.customerId,
                    customerName: client.customerName,
                    lastOrderDate: client.lastOrderDate,
                    missing: client.missing.filter((group) => expectedIds.has(group.id)),
                    supplies: client.supplies.filter((item) => expectedIds.has(item.groupId)),
                })),
            };
        })
        .sort((a, b) => b.owners.length - a.owners.length || b.amount - a.amount || a.name.localeCompare(b.name));

    return { clients, machines };
}

function blankSupplyKind() {
    return { amount: 0, qty: 0, customers: new Set(), missing: new Set() };
}

/**
 * Ink, parts, and other consumables in this selection.
 * Missing counts are machine owners who have no saved purchase in a supply group their equipment should pull.
 */
export function summarizeSupplies({ coverage, purchases = [] } = {}) {
    const kinds = { ink: blankSupplyKind(), parts: blankSupplyKind(), media: blankSupplyKind() };
    const groups = new Map();
    const heldByCustomer = new Map();
    for (const row of purchases || []) {
        const group = supplyGroupForClass(row.itemClass) || (row.groupId ? SUPPLY_GROUPS.find((item) => item.id === row.groupId) : null);
        if (!group || !kinds[group.kind]) continue;
        const customerId = String(row.customerId || "").trim();
        const bucket = kinds[group.kind];
        bucket.amount += Number(row.amount) || 0;
        bucket.qty += Number(row.qty) || 0;
        if (customerId) bucket.customers.add(customerId);
        const grouped = groups.get(group.id) || { id: group.id, label: group.label, kind: group.kind, amount: 0, qty: 0 };
        grouped.amount += Number(row.amount) || 0;
        grouped.qty += Number(row.qty) || 0;
        groups.set(group.id, grouped);
        if (!customerId) continue;
        const held = heldByCustomer.get(customerId) || new Set();
        held.add(group.id);
        heldByCustomer.set(customerId, held);
    }
    const consumableMissing = new Set();
    for (const customer of coverage?.customers || []) {
        const machines = (customer.bought || [])
            .filter((item) => item.family && item.family !== "Not on the machine list")
            .map((item) => ({ ...item, kind: machineKind(item) }));
        const machineKinds = new Set(machines.map((item) => item.kind).filter(Boolean));
        if (!machineKinds.size || !customer.customerId) continue;
        const expected = SUPPLY_GROUPS.filter((group) => group.kinds.some((kind) => machineKinds.has(kind)));
        const held = heldByCustomer.get(customer.customerId) || new Set();
        const missingKinds = new Set();
        for (const group of expected) {
            if (!held.has(group.id)) missingKinds.add(group.kind);
        }
        for (const kind of missingKinds) {
            if (kinds[kind]) kinds[kind].missing.add(customer.customerId);
        }
        if (missingKinds.has("ink") || missingKinds.has("media")) consumableMissing.add(customer.customerId);
    }
    const finish = (bucket) => ({
        amount: bucket.amount,
        qty: bucket.qty,
        customers: bucket.customers.size,
        missing: bucket.missing.size,
    });
    const ink = finish(kinds.ink);
    const parts = finish(kinds.parts);
    const media = finish(kinds.media);
    const leading = [...groups.values()].sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label))[0] || null;
    const missingAny = new Set([...kinds.ink.missing, ...kinds.parts.missing, ...kinds.media.missing]);
    return {
        ink,
        parts,
        media,
        leading,
        missingAny: missingAny.size,
        consumables: {
            amount: ink.amount + media.amount,
            qty: ink.qty + media.qty,
            customers: new Set([...kinds.ink.customers, ...kinds.media.customers]).size,
            missing: consumableMissing.size,
        },
    };
}
