import { isOwnBranchCustomer } from "./customer-monitoring.js";

/** Item classes that are equipment. Parts, media, and ink stay out of this list. */
export const MACHINE_CLASS_FAMILY = {
    ECOEPSON: "Printer",
    SOLVENTPR: "Solvent printer",
    UVPRINTER: "UV printer",
    LASERMACH: "Laser",
    HEATPRESS: "Heat press",
    "HEAT PRESS": "Heat press",
    LAMINATOR: "Laminator",
    CNCROUTER: "CNC router",
    CUTTERPLOT: "Cutter plotter",
    "FLATBED CU": "Flatbed cutter",
    "BENDING MA": "Bending machine",
    EMBROIDERY: "Embroidery",
    "3D PRINTER": "3D printer",
    GARMACHINE: "Garment machine",
    SEWINGMACH: "Sewing machine",
    TRADEDMCH: "Traded machine",
    OTHERMACH: "Other machine",
};

export function normalizeInventoryId(value) {
    return String(value || "").trim().toUpperCase();
}

export function machineFamily(item) {
    const itemClass = String(item?.itemClass || "").trim().toUpperCase();
    const name = String(item?.name || item?.description || "");
    if (itemClass === "ECOEPSON" && /powder shaker/i.test(name)) return "DTF shaker";
    return MACHINE_CLASS_FAMILY[itemClass] || "";
}

/** A catalog row is a machine when its class is equipment and the name is not a spare part. */
export function isCatalogMachine(item) {
    const itemClass = String(item?.itemClass || "").trim().toUpperCase();
    if (!MACHINE_CLASS_FAMILY[itemClass]) return false;
    const name = String(item?.name || "");
    if (itemClass === "HEAT PRESS" && /pad|sponge|teflon sheet/i.test(name)) return false;
    if (itemClass === "FLATBED CU" && /tool|belt/i.test(name)) return false;
    if (itemClass === "SOLVENTPR" && /heater/i.test(name)) return false;
    if (itemClass === "OTHERMACH" && /gun|rail/i.test(name)) return false;
    return true;
}

/** A sold line that is missing from the catalog but still reads as a machine. */
export function isUnlistedMachineLine(line) {
    const name = String(line?.description || "");
    if (!name) return false;
    if (/paper|ink|pad|blade|cable|heater|sticker|fabric/i.test(name)) return false;
    return /printer|laminator|plotter|router|flatbed cutter|bending machine|embroidery|heat press|sublimation machine/i.test(name);
}

function finish(row) {
    return {
        inventoryId: row.inventoryId,
        name: row.name,
        itemClass: row.itemClass,
        family: row.family,
        qty: row.qty,
        amount: row.amount,
        orders: row.orders,
        customers: row.customers.size,
        lastDate: row.lastDate,
        unlisted: row.unlisted === true,
    };
}

/**
 * Compare the machine catalog with completed sales-order lines.
 * "Not purchased" is every catalog machine that customer has no line for.
 */
export function buildMachineCoverage(catalog, purchases, options = {}) {
    const selected = new Set(
        (options.branchIds || []).map((id) => String(id || "").trim().toUpperCase()).filter(Boolean)
    );
    const filtering = selected.size > 0;
    const machines = new Map();

    for (const item of catalog || []) {
        if (!isCatalogMachine(item)) continue;
        const inventoryId = normalizeInventoryId(item.inventoryId);
        if (!inventoryId || machines.has(inventoryId)) continue;
        machines.set(inventoryId, {
            inventoryId,
            name: String(item.name || "").trim(),
            itemClass: String(item.itemClass || "").trim(),
            family: machineFamily(item),
            qty: 0,
            amount: 0,
            customers: new Set(),
            orders: 0,
            lastDate: "",
        });
    }

    const byCustomer = new Map();
    const unlisted = new Map();

    for (const line of purchases || []) {
        const branchId = String(line.branchId || "").trim().toUpperCase();
        if (filtering && !selected.has(branchId)) continue;
        const inventoryId = normalizeInventoryId(line.inventoryId);
        if (!inventoryId) continue;
        const customerId = String(line.customerId || "").trim();
        const qty = Number(line.qty) || 0;
        const amount = Number(line.amount) || 0;
        let machine = machines.get(inventoryId);
        if (!machine) {
            machine = unlisted.get(inventoryId) || {
                inventoryId,
                name: String(line.description || inventoryId).trim(),
                itemClass: "",
                family: "Not on the machine list",
                qty: 0,
                amount: 0,
                customers: new Set(),
                orders: 0,
                lastDate: "",
                unlisted: true,
            };
            unlisted.set(inventoryId, machine);
        }
        machine.qty += qty;
        machine.amount += amount;
        machine.orders += 1;
        const buyerName = String(line.customerName || "").trim();
        const branchAccount = customerId && isOwnBranchCustomer({ customerId, customerName: buyerName });
        if (customerId && !branchAccount) machine.customers.add(customerId);
        if (line.date && String(line.date) > machine.lastDate) machine.lastDate = String(line.date).slice(0, 10);

        if (!customerId || branchAccount) continue;
        const customer = byCustomer.get(customerId) || { customerId, customerName: buyerName, bought: new Map() };
        if (!customer.customerName && buyerName) customer.customerName = buyerName;
        const held = customer.bought.get(inventoryId) || {
            inventoryId,
            name: machine.name,
            family: machine.family,
            qty: 0,
            amount: 0,
            orders: 0,
            lastDate: "",
        };
        held.qty += qty;
        held.amount += amount;
        held.orders += 1;
        if (line.date && String(line.date) > held.lastDate) held.lastDate = String(line.date).slice(0, 10);
        customer.bought.set(inventoryId, held);
        byCustomer.set(customerId, customer);
    }

    const list = [...machines.values()].map(finish).sort((a, b) => (
        b.amount - a.amount || a.family.localeCompare(b.family) || a.name.localeCompare(b.name)
    ));
    const familyMap = new Map();
    for (const machine of list) {
        const family = familyMap.get(machine.family) || {
            family: machine.family,
            machines: 0,
            sold: 0,
            qty: 0,
            amount: 0,
        };
        family.machines += 1;
        if (machine.qty > 0) family.sold += 1;
        family.qty += machine.qty;
        family.amount += machine.amount;
        familyMap.set(machine.family, family);
    }

    const customers = [...byCustomer.values()].map((customer) => {
        const bought = [...customer.bought.values()].sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
        const boughtIds = new Set(bought.map((row) => row.inventoryId));
        const missing = list.filter((machine) => !boughtIds.has(machine.inventoryId));
        const missingByFamily = [];
        const grouped = new Map();
        for (const machine of missing) {
            const bucket = grouped.get(machine.family) || [];
            bucket.push(machine);
            grouped.set(machine.family, bucket);
        }
        for (const [family, rows] of grouped) {
            missingByFamily.push({ family, machines: rows });
        }
        missingByFamily.sort((a, b) => b.machines.length - a.machines.length || a.family.localeCompare(b.family));
        return {
            customerId: customer.customerId,
            customerName: customer.customerName || "",
            bought,
            missing,
            missingByFamily,
            boughtCount: bought.length,
            missingCount: missing.length,
            amount: bought.reduce((sum, row) => sum + row.amount, 0),
            qty: bought.reduce((sum, row) => sum + row.qty, 0),
        };
    }).sort((a, b) => b.amount - a.amount || b.boughtCount - a.boughtCount);

    return {
        machines: list,
        unsold: list.filter((machine) => machine.qty <= 0),
        families: [...familyMap.values()].sort((a, b) => b.amount - a.amount || a.family.localeCompare(b.family)),
        customers,
        unlisted: [...unlisted.values()].map(finish),
        metrics: {
            machines: list.length,
            sold: list.filter((machine) => machine.qty > 0).length,
            unsold: list.filter((machine) => machine.qty <= 0).length,
            customers: customers.length,
        },
    };
}
