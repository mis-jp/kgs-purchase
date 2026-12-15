"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronIcon, FamilyMark, OpenCustomerIcon } from "@/components/customer-monitoring/FamilyMark";
import PickerModal from "@/components/customer-monitoring/PickerModal";
import { isOwnBranchCustomer } from "@/lib/customer-monitoring";
import { buildSupplyGap } from "@/lib/supply-gap";
import { downloadCsv } from "@/lib/download-csv";

const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function monthLabel(key) {
    const month = Number(String(key || "").slice(5, 7));
    const year = String(key || "").slice(0, 4);
    const name = MONTH_LABELS[month - 1] || key || "this month";
    return year ? `${name} ${year}` : name;
}

function focusMonthKey(year, months) {
    const now = new Date();
    if (Number(year) === now.getFullYear()) {
        return `${year}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    }
    const active = (months || []).filter((row) => Number(row.orders) > 0);
    return active.length ? String(active[active.length - 1].month) : `${year}-12`;
}

function inMonth(value, month) {
    return String(value || "").slice(0, 7) === month;
}

function activity(client, month) {
    if (inMonth(client.lastOrderDate, month)) return "bought";
    const lines = [...(client.machines || []), ...(client.supplies || [])];
    if (lines.some((row) => inMonth(row.lastDate, month))) return "bought";
    const last = String(client.lastOrderDate || "").slice(0, 7);
    if (last && last < month) return "quiet";
    return "unknown";
}

function Check({ on, children, ...props }) {
    return (
        <label className={`cm-checkline${on ? " is-on" : ""}`}>
            <input type="checkbox" checked={on} {...props} />
            <span>{children}</span>
        </label>
    );
}

function MissingList({ groups, empty }) {
    if (!groups.length) return <p className="cm-note">{empty}</p>;
    return (
        <div className="cm-gap-missing">
            {groups.map((group) => (
                <div key={group.id}>
                    <strong>{group.label}</strong>
                    {group.items.length ? (
                        <ul>
                            {group.items.map((item) => <li key={item.inventoryId}>{item.name}</li>)}
                        </ul>
                    ) : <p>No one in this selection bought this either.</p>}
                </div>
            ))}
        </div>
    );
}

export default function GapBoard({
    customers,
    coverage,
    purchases,
    year,
    months,
    loading,
    warning,
    fmtMoney,
    fmtQty,
    onOpenCustomer,
    supplyKind = "all",
}) {
    const [customerId, setCustomerId] = useState("");
    const [customerQuery, setCustomerQuery] = useState("");
    const [search, setSearch] = useState("");
    const [boughtMonth, setBoughtMonth] = useState(false);
    const [quietMonth, setQuietMonth] = useState(false);
    const [hasMachine, setHasMachine] = useState(true);
    const [hideHouse, setHideHouse] = useState(true);
    const [ink, setInk] = useState(true);
    const [parts, setParts] = useState(true);
    const [media, setMedia] = useState(true);
    const [view, setView] = useState("client");
    const [limit, setLimit] = useState(12);
    const focusMonth = focusMonthKey(year, months);
    const needle = search.trim().toLowerCase();

    useEffect(() => {
        if (supplyKind === "ink") {
            setInk(true);
            setParts(false);
            setMedia(false);
        } else if (supplyKind === "parts") {
            setInk(false);
            setParts(true);
            setMedia(false);
        } else if (supplyKind === "media") {
            setInk(false);
            setParts(false);
            setMedia(true);
        } else if (supplyKind === "consumables") {
            setInk(true);
            setParts(false);
            setMedia(true);
        } else {
            setInk(true);
            setParts(true);
            setMedia(true);
        }
    }, [supplyKind]);

    useEffect(() => {
        setLimit(12);
        setCustomerId("");
    }, [year, boughtMonth, quietMonth, hasMachine, hideHouse, ink, parts, media, view, needle]);

    const yearGap = useMemo(
        () => buildSupplyGap({ customers, coverage, purchases }),
        [customers, coverage, purchases]
    );
    const monthPurchases = useMemo(
        () => (purchases || []).filter((row) => inMonth(row.month || row.lastDate, focusMonth)),
        [purchases, focusMonth]
    );
    const monthGap = useMemo(
        () => buildSupplyGap({ customers, coverage, purchases: monthPurchases }),
        [customers, coverage, monthPurchases]
    );
    const useMonthWindow = boughtMonth;
    const gap = useMonthWindow ? monthGap : yearGap;
    const activityById = useMemo(() => {
        const map = new Map();
        for (const client of yearGap.clients) map.set(client.customerId, activity(client, focusMonth));
        return map;
    }, [yearGap, focusMonth]);

    const kinds = new Set([ink ? "ink" : "", parts ? "parts" : "", media ? "media" : ""].filter(Boolean));

    function visibleMissing(groups) {
        return (groups || []).filter((group) => kinds.has(group.kind));
    }

    function keep(client) {
        if (hideHouse && isOwnBranchCustomer(client)) return false;
        if (hasMachine && !client.machines.length) return false;
        const state = activityById.get(client.customerId) || "unknown";
        if (boughtMonth && state !== "bought") return false;
        if (!boughtMonth && quietMonth && state !== "quiet") return false;
        if (kinds.size && !visibleMissing(client.missing).length) return false;
        return true;
    }

    function matchesName(row) {
        if (!needle) return true;
        return `${row.customerId || ""} ${row.customerName || row.name || ""} ${row.inventoryId || ""} ${row.family || ""}`.toLowerCase().includes(needle);
    }

    const clients = gap.clients.filter((row) => keep(row) && matchesName(row));
    const options = clients;
    const selected = customerId ? clients.find((row) => row.customerId === customerId) : null;
    const shown = selected ? [selected] : clients.slice(0, limit);
    const machines = gap.machines
        .map((machine) => ({
            ...machine,
            owners: machine.owners.filter((owner) => {
                const client = gap.clients.find((row) => row.customerId === owner.customerId);
                if (!client || !keep(client)) return false;
                if (kinds.size && !visibleMissing(owner.missing).length) return false;
                if (needle && !matchesName(machine) && !matchesName(owner)) return false;
                return true;
            }).map((owner) => ({ ...owner, missing: visibleMissing(owner.missing) })),
        }))
        .filter((machine) => machine.owners.length > 0);

    const windowLabel = useMonthWindow ? monthLabel(focusMonth) : String(year || "this year");
    const suppliesFailed = Boolean(warning) && !(purchases || []).length;

    return (
        <article className="cm-panel cm-gap cm-jump-target" id="cm-supplies">
            <header>
                <h3>What they did not buy</h3>
                <p>
                    Per client or per machine. A customer who owns a printer should also be buying the ink, parts, or media that go with it.
                    The list uses completed orders in {windowLabel}.
                </p>
            </header>

            <div className="cm-gap-filters">
                <div className="cm-filter cm-gap-customer">
                    <span>Customer</span>
                    <PickerModal
                        value={customerId ? (options.find((row) => row.customerId === customerId)?.customerName || customerId) : "All matching customers"}
                        title="Customer"
                        hint="This list is the customers who match the checks below."
                        multiple={false}
                        query={customerQuery}
                        onQuery={setCustomerQuery}
                    >
                        {(close) => {
                            const needle = customerQuery.trim().toLowerCase();
                            const visible = options.filter((row) => `${row.customerName || ""} ${row.customerId}`.toLowerCase().includes(needle));
                            return (
                                <>
                                    <button type="button" role="option" aria-selected={!customerId} className={!customerId ? "is-current" : ""} onClick={() => { setCustomerId(""); close(); }}>
                                        <span>All matching customers</span>
                                    </button>
                                    {visible.map((row) => (
                                        <button key={row.customerId} type="button" role="option" aria-selected={customerId === row.customerId} className={customerId === row.customerId ? "is-current" : ""} onClick={() => { setCustomerId(row.customerId); close(); }}>
                                            <span>{row.customerName || row.customerId}</span>
                                        </button>
                                    ))}
                                </>
                            );
                        }}
                    </PickerModal>
                </div>
                <label className="cm-gap-customer">
                    <span>Find</span>
                    <input
                        type="search"
                        value={search}
                        placeholder="Name or customer id"
                        aria-label="Find a customer or machine"
                        onChange={(event) => setSearch(event.target.value)}
                    />
                </label>
                <div className="cm-segments" role="tablist" aria-label="Consolidate by">
                    <button type="button" className={view === "client" ? "is-active" : ""} onClick={() => setView("client")}>Per client</button>
                    <button type="button" className={view === "machine" ? "is-active" : ""} onClick={() => setView("machine")}>Per machine</button>
                </div>
                <button
                    type="button"
                    className="cm-export"
                    onClick={() => downloadCsv(
                        `supply-gaps-${year}.csv`,
                        ["Customer", "Customer id", "Missing", "Machines"],
                        clients.map((row) => [
                            row.customerName || row.customerId,
                            row.customerId,
                            visibleMissing(row.missing).map((group) => group.label).join("; "),
                            (row.machines || []).map((machine) => machine.name).join("; "),
                        ])
                    )}
                >
                    Download this list
                </button>
            </div>
            <div className="cm-gap-groups">
                <div className="cm-gap-group">
                    <span className="cm-gap-label">Window</span>
                    <div className="cm-segments" role="tablist" aria-label="Supply window">
                        <button type="button" className={boughtMonth ? "" : "is-active"} onClick={() => setBoughtMonth(false)}>This year</button>
                        <button type="button" className={boughtMonth ? "is-active" : ""} onClick={() => { setBoughtMonth(true); setQuietMonth(false); }}>{monthLabel(focusMonth)}</button>
                    </div>
                </div>
                <div className="cm-gap-group">
                    <span className="cm-gap-label">Who</span>
                    <Check on={quietMonth} disabled={boughtMonth} onChange={(event) => setQuietMonth(event.target.checked)}>No order in {monthLabel(focusMonth)}</Check>
                    <Check on={hasMachine} onChange={(event) => setHasMachine(event.target.checked)}>Has a machine</Check>
                    <Check on={hideHouse} onChange={(event) => setHideHouse(event.target.checked)}>Hide our companies</Check>
                </div>
                <div className="cm-gap-group">
                    <span className="cm-gap-label">Missing</span>
                    <Check on={ink} onChange={(event) => setInk(event.target.checked)}>Ink</Check>
                    <Check on={parts} onChange={(event) => setParts(event.target.checked)}>Parts</Check>
                    <Check on={media} onChange={(event) => setMedia(event.target.checked)}>Film, paper, and powder</Check>
                </div>
            </div>

            {loading ? <p className="cm-note">Loading machines, ink, parts, and media for this year.</p> : null}
            {warning ? <p className="cm-error">{warning}</p> : null}
            {!loading && !suppliesFailed ? (
                <p className="cm-note">
                    {fmtQty(view === "machine" ? machines.length : clients.length)} {view === "machine" ? "machines" : "customers"} in {windowLabel}.
                    {boughtMonth ? " Only customers who bought in that month." : quietMonth ? " Only customers whose last order is before that month." : ""}
                </p>
            ) : null}

            {!loading && !suppliesFailed && view === "client" ? (
                <div className="cm-gap-list">
                    {shown.length === 0 ? (
                        <p className="cm-note">
                            {needle
                                ? "No machine owner matches that name. A customer with no machine in this selection has no ink or parts list to compare."
                                : "No customer matches these filters."}
                        </p>
                    ) : null}
                    {shown.map((client) => {
                        const missing = visibleMissing(client.missing);
                        return (
                            <section key={client.customerId} className="cm-gap-card">
                                <header>
                                    <div>
                                        <strong>{client.customerName || client.customerId}</strong>
                                        <span>{client.customerId} · {fmtQty(client.orders)} orders · last {client.lastOrderDate || "—"}</span>
                                    </div>
                                    <button type="button" className="cm-open-customer" onClick={() => onOpenCustomer?.(client.customerId)}>
                                        <OpenCustomerIcon />
                                        Open customer
                                    </button>
                                </header>
                                <div className="cm-gap-cols">
                                    <div>
                                        <h4>Machines they bought</h4>
                                        {client.machines.length === 0 ? <p className="cm-note">No machine in this selection.</p> : (
                                            <ul className="cm-gap-bought">
                                                {client.machines.map((machine) => (
                                                    <li key={machine.inventoryId} className="cm-gap-machine">
                                                        <FamilyMark family={machine.family} compact />
                                                        <div>
                                                            <b>{machine.name || machine.inventoryId}</b>
                                                            <span>{machine.family} · {fmtQty(machine.qty)} · {fmtMoney(machine.amount)}</span>
                                                        </div>
                                                    </li>
                                                ))}
                                            </ul>
                                        )}
                                        {client.supplies.length ? (
                                            <>
                                                <h4>Supplies they did buy</h4>
                                                <ul className="cm-gap-bought">
                                                    {client.supplies.slice(0, 6).map((item) => (
                                                        <li key={item.inventoryId}>
                                                            <b>{item.name}</b>
                                                            <span>{fmtQty(item.qty)} · {fmtMoney(item.amount)}</span>
                                                        </li>
                                                    ))}
                                                </ul>
                                            </>
                                        ) : null}
                                    </div>
                                    <div>
                                        <h4>Ink, parts, and media they did not buy</h4>
                                        <MissingList groups={missing} empty="Nothing missing for the machines they own, in the groups that are turned on." />
                                        <h4>Machine families they did not buy</h4>
                                        {client.missingFamilies.length === 0 ? <p className="cm-note">They have bought every family on the equipment list.</p> : (
                                            <div className="cm-gap-families">
                                                {client.missingFamilies.map((group) => (
                                                    <details key={group.family} className="cm-gap-family">
                                                        <summary>
                                                            <FamilyMark family={group.family} compact />
                                                            <span>{group.family}</span>
                                                            <em>{fmtQty(group.count)}</em>
                                                            <ChevronIcon />
                                                        </summary>
                                                        <p>{group.sample.join(", ")}</p>
                                                    </details>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </section>
                        );
                    })}
                    {!selected && clients.length > shown.length ? (
                        <button type="button" className="cm-gap-more" onClick={() => setLimit((value) => value + 12)}>
                            Show more · {fmtQty(clients.length - shown.length)} left
                        </button>
                    ) : null}
                </div>
            ) : null}

            {!loading && !suppliesFailed && view === "machine" ? (
                <div className="cm-gap-list">
                    {machines.length === 0 ? <p className="cm-note">No sold machine matches these filters.</p> : null}
                    {machines.slice(0, limit).map((machine) => (
                        <section key={machine.inventoryId} className="cm-gap-card">
                            <header>
                                <div className="cm-gap-title">
                                    <FamilyMark family={machine.family} compact />
                                    <div>
                                        <strong>{machine.name}</strong>
                                        <span>{machine.family} · {fmtQty(machine.owners.length)} clients · {fmtMoney(machine.amount)}</span>
                                    </div>
                                </div>
                            </header>
                            <ul className="cm-gap-owners">
                                {machine.owners.map((owner) => (
                                    <li key={owner.customerId}>
                                        <button type="button" onClick={() => onOpenCustomer?.(owner.customerId)}>
                                            {owner.customerName || owner.customerId}
                                        </button>
                                        {owner.missing.length ? (
                                            <MissingList groups={owner.missing} empty="" />
                                        ) : <p className="cm-note">Bought the supplies that go with this machine.</p>}
                                    </li>
                                ))}
                            </ul>
                        </section>
                    ))}
                    {machines.length > limit ? (
                        <button type="button" className="cm-gap-more" onClick={() => setLimit((value) => value + 12)}>
                            Show more · {fmtQty(machines.length - limit)} left
                        </button>
                    ) : null}
                </div>
            ) : null}
        </article>
    );
}
