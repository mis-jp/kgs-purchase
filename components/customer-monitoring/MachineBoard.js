"use client";

import { useEffect, useMemo, useState } from "react";
import PaginationBar from "@/components/PaginationBar";
import PickerModal from "@/components/customer-monitoring/PickerModal";
import { isOwnBranchCustomer } from "@/lib/customer-monitoring";

const PAGE_SIZE = 25;
const MODES = [
    ["machines", "Catalog", "Every machine on the equipment list, and whether it sold in this selection."],
    ["customers", "By client", "Open a client to see the machines they bought and the families they have not."],
    ["unsold", "Not sold", "Machines on the list with no completed sale in this selection."],
    ["supplies", "Supplies only", "Customers who ordered, but did not buy a machine."],
];

export default function MachineBoard({
    coverage,
    loading,
    names,
    orderCustomers,
    query,
    mode,
    onMode,
    family = "",
    onFamily,
    fmtMoney,
    fmtQty,
    fmtDate,
    error,
    onOpenCustomer,
    salesKnown = true,
}) {
    const [focusId, setFocusId] = useState("");
    const [page, setPage] = useState(1);
    const needle = String(query || "").trim().toLowerCase();
    const active = MODES.find((item) => item[0] === mode) || MODES[0];

    useEffect(() => {
        setPage(1);
        setFocusId("");
    }, [mode, family, needle]);

    useEffect(() => {
        if (mode !== "customers" || !focusId) return undefined;
        function onKey(event) {
            if (event.key === "Escape") setFocusId("");
        }
        document.addEventListener("keydown", onKey);
        return () => document.removeEventListener("keydown", onKey);
    }, [mode, focusId]);

    const machines = useMemo(() => {
        return (coverage?.machines || []).filter((row) => {
            if (family && row.family !== family) return false;
            if (!needle) return true;
            return `${row.inventoryId} ${row.name} ${row.family}`.toLowerCase().includes(needle);
        });
    }, [coverage, family, needle]);

    const suppliesCount = useMemo(() => {
        if (!salesKnown) return null;
        const boughtIds = new Set((coverage?.customers || []).map((row) => row.customerId));
        return (orderCustomers || []).filter((row) => row.customerId && !boughtIds.has(row.customerId)).length;
    }, [coverage, orderCustomers, salesKnown]);

    const suppliesOnly = useMemo(() => {
        if (!salesKnown) return [];
        const boughtIds = new Set((coverage?.customers || []).map((row) => row.customerId));
        return (orderCustomers || []).filter((row) => {
            if (!row.customerId || boughtIds.has(row.customerId)) return false;
            const name = names?.[row.customerId]?.customerName || row.customerName || "";
            if (isOwnBranchCustomer({ customerId: row.customerId, customerName: name })) return false;
            return !needle || `${row.customerId} ${name}`.toLowerCase().includes(needle);
        });
    }, [coverage, orderCustomers, names, needle, salesKnown]);

    function clientName(row) {
        return names?.[row.customerId]?.customerName || row.customerName || "";
    }

    const clients = useMemo(() => {
        return (coverage?.customers || []).filter((row) => {
            const name = clientName(row);
            if (isOwnBranchCustomer({ customerId: row.customerId, customerName: name })) return false;
            if (family && !row.bought.some((item) => item.family === family)) return false;
            if (!needle) return true;
            return `${row.customerId} ${name}`.toLowerCase().includes(needle);
        });
    }, [coverage, family, needle, names]);

    const unsold = salesKnown ? machines.filter((row) => row.qty <= 0) : [];
    const source = mode === "unsold" ? unsold : mode === "customers" ? clients : mode === "supplies" ? suppliesOnly : machines;
    const pageRows = source.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    const focused = mode === "customers"
        ? (clients.find((row) => row.customerId === focusId) || pageRows[0] || null)
        : null;
    const metrics = coverage?.metrics || { machines: 0, sold: 0, unsold: 0, customers: 0 };
    const counts = {
        machines: machines.length,
        customers: clients.length,
        unsold: unsold.length,
        supplies: suppliesOnly.length,
    };

    return (
        <section className="cm-machines">
            <div className="cm-metric-strip" data-tour="kpi-cards">
                <div className="cm-metric"><span>On the list</span><b>{fmtQty(metrics.machines)}</b><small>Equipment catalog</small></div>
                <div className="cm-metric"><span>Sold</span><b>{salesKnown ? fmtQty(metrics.sold) : "—"}</b><small>{salesKnown ? "Completed sale here" : "Machine sales did not load"}</small></div>
                <div className="cm-metric"><span>Not sold</span><b>{salesKnown ? fmtQty(metrics.unsold) : "—"}</b><small>{salesKnown ? "On the list, no sale" : "Waiting for machine sales"}</small></div>
                <div className="cm-metric"><span>Bought a machine</span><b>{salesKnown ? fmtQty(metrics.customers) : "—"}</b><small>{salesKnown ? `${fmtQty(suppliesCount)} ordered supplies only` : "Waiting for machine sales"}</small></div>
            </div>
            {error ? <p className="cm-error">{error}</p> : null}
            <div className="cm-machine-bar">
                <div className="cm-segments" role="tablist" aria-label="Machine views">
                    {MODES.map(([id, label]) => (
                        <button key={id} type="button" role="tab" aria-selected={mode === id} className={mode === id ? "is-active" : ""} onClick={() => onMode?.(id)}>
                            {label}
                            <em>{fmtQty(counts[id] || 0)}</em>
                        </button>
                    ))}
                </div>
                <div className="cm-filter cm-family-select">
                    <span>Family</span>
                    <PickerModal
                        value={family || "All families"}
                        title="Machine family"
                        hint="Sold and catalog counts are for this selection."
                        multiple={false}
                    >
                        {(close) => (
                            <>
                                <button type="button" role="option" aria-selected={!family} className={!family ? "is-current" : ""} onClick={() => { onFamily?.(""); close(); }}>
                                    <span>All families</span>
                                </button>
                                {(coverage?.families || []).map((row) => (
                                    <button key={row.family} type="button" role="option" aria-selected={family === row.family} className={family === row.family ? "is-current" : ""} onClick={() => { onFamily?.(row.family); close(); }}>
                                        <span>{row.family}</span>
                                        <span className="cm-menu-meta"><em>{row.sold}/{row.machines}</em></span>
                                    </button>
                                ))}
                            </>
                        )}
                    </PickerModal>
                </div>
            </div>
            <p className="cm-intro">{loading ? "Loading machine sales…" : active[2]}</p>

            {mode === "machines" || mode === "unsold" ? (
                <div className="db-table-wrap cm-machine-table">
                    <table className="db-table db-table--fit">
                        <thead>
                            <tr>
                                <th>Machine</th>
                                <th>Family</th>
                                <th>Status</th>
                                {mode === "machines" ? <th className="cm-num">Clients</th> : null}
                                {mode === "machines" ? <th className="cm-num">Qty</th> : null}
                                {mode === "machines" ? <th className="cm-num">Amount</th> : null}
                                {mode === "machines" ? <th>Last sale</th> : null}
                            </tr>
                        </thead>
                        <tbody>
                            {pageRows.length === 0 ? (
                                <tr><td colSpan={mode === "machines" ? 7 : 3}>{!salesKnown && mode === "unsold" ? "Machine sales did not load." : "No machines match this family or search."}</td></tr>
                            ) : null}
                            {pageRows.map((row) => {
                                const sold = row.qty > 0;
                                return (
                                    <tr key={row.inventoryId}>
                                        <td>
                                            <div className="cm-machine-title">
                                                <strong>{row.name || row.inventoryId}</strong>
                                                <span>{row.inventoryId}</span>
                                            </div>
                                        </td>
                                        <td><span className="cm-pill is-family">{row.family}</span></td>
                                        <td>{salesKnown ? <span className={`cm-pill ${sold ? "is-sold" : "is-idle"}`}>{sold ? "Sold" : "No sale"}</span> : <span className="cm-pill is-idle">—</span>}</td>
                                        {mode === "machines" ? <td className="cm-num">{salesKnown ? fmtQty(row.customers) : "—"}</td> : null}
                                        {mode === "machines" ? <td className="cm-num">{salesKnown && sold ? fmtQty(row.qty) : "—"}</td> : null}
                                        {mode === "machines" ? <td className="cm-num">{salesKnown && sold ? fmtMoney(row.amount) : "—"}</td> : null}
                                        {mode === "machines" ? <td>{salesKnown && row.lastDate ? fmtDate(row.lastDate) : "—"}</td> : null}
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            ) : null}

            {mode === "customers" ? (
                <div className="db-table-wrap cm-machine-table">
                    <table className="db-table db-table--fit">
                            <thead>
                                <tr>
                                    <th>Client</th>
                                    <th className="cm-num">Bought</th>
                                    <th className="cm-num">Not bought</th>
                                    <th className="cm-num">Amount</th>
                                </tr>
                            </thead>
                            <tbody>
                                {pageRows.length === 0 ? <tr><td colSpan={4}>{salesKnown ? "No client bought a machine in this selection." : "Machine sales did not load."}</td></tr> : null}
                                {pageRows.map((row) => (
                                    <tr key={row.customerId} className={`cm-row${focused?.customerId === row.customerId ? " is-on" : ""}`} onClick={() => setFocusId(row.customerId)}>
                                        <td>
                                            <div className="cm-machine-title">
                                                <strong>{clientName(row) || row.customerId}</strong>
                                                {clientName(row) ? <span>{row.customerId}</span> : null}
                                            </div>
                                        </td>
                                        <td className="cm-num">{fmtQty(row.boughtCount)}</td>
                                        <td className="cm-num">{fmtQty(row.missingCount)}</td>
                                        <td className="cm-num">{fmtMoney(row.amount)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                </div>
            ) : null}

            {mode === "customers" && focused ? (
                <div className="cm-modal-root" onClick={() => setFocusId("")}>
                    <div className="cm-modal cm-machine-focus" role="dialog" aria-modal="true" aria-label="Machines this client bought" onClick={(event) => event.stopPropagation()}>
                        <header>
                            <div>
                                <strong>{clientName(focused) || focused.customerId}</strong>
                                <p>{focused.customerId}</p>
                            </div>
                            <div className="cm-modal-actions">
                                <button type="button" onClick={() => { setFocusId(""); onOpenCustomer?.(focused.customerId); }}>Open customer</button>
                                <button type="button" className="cm-modal-close" onClick={() => setFocusId("")} aria-label="Close">×</button>
                            </div>
                        </header>
                        <h3>Bought</h3>
                        <ul className="cm-bought-list">
                            {focused.bought.filter((row) => !family || row.family === family).map((row) => (
                                <li key={row.inventoryId}>
                                    <b>{row.name || row.inventoryId}</b>
                                    <span>{row.family} · {fmtQty(row.qty)} · {fmtMoney(row.amount)}</span>
                                </li>
                            ))}
                        </ul>
                        <h3>Not bought</h3>
                        {focused.missingByFamily.filter((group) => !family || group.family === family).map((group) => (
                            <details key={group.family}>
                                <summary>{group.family} <em>{group.machines.length}</em></summary>
                                <ul>
                                    {group.machines.slice(0, 12).map((row) => <li key={row.inventoryId}>{row.name || row.inventoryId}</li>)}
                                    {group.machines.length > 12 ? <li>+ {group.machines.length - 12} more in this family</li> : null}
                                </ul>
                            </details>
                        ))}
                    </div>
                </div>
            ) : null}
            {mode === "supplies" ? (
                <div className="db-table-wrap cm-machine-table">
                    <table className="db-table db-table--fit">
                        <thead><tr><th>Customer</th><th>Machine</th><th className="cm-num">Orders</th><th className="cm-num">Amount</th></tr></thead>
                        <tbody>
                            {pageRows.length === 0 ? <tr><td colSpan={4}>{salesKnown ? "No supplies-only customers in this selection." : "Machine sales did not load."}</td></tr> : null}
                            {pageRows.map((row) => (
                                <tr key={row.customerId} className="cm-row" onClick={() => onOpenCustomer?.(row.customerId)}>
                                    <td>
                                        <div className="cm-machine-title">
                                            <strong>{names?.[row.customerId]?.customerName || row.customerName || row.customerId}</strong>
                                            <span>{row.customerId}</span>
                                        </div>
                                    </td>
                                    <td><span className="cm-pill is-idle">No machine</span></td>
                                    <td className="cm-num">{fmtQty(row.orders)}</td>
                                    <td className="cm-num">{fmtMoney(row.orderTotal)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            ) : null}

            <PaginationBar
                page={page}
                onPageChange={setPage}
                pageSize={PAGE_SIZE}
                totalCount={source.length}
                itemLabel={mode === "customers" || mode === "supplies" ? "customers" : "machines"}
            />

            {(coverage?.unlisted || []).length > 0 ? (
                <p className="cm-note">
                    {coverage.unlisted.length} sold item{coverage.unlisted.length === 1 ? "" : "s"} look like machines but are not on the catalog yet: {coverage.unlisted.slice(0, 6).map((row) => row.name || row.inventoryId).join(", ")}.
                </p>
            ) : null}
        </section>
    );
}
