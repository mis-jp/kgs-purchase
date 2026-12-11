"use client";

import { useEffect, useMemo, useState } from "react";
import PaginationBar from "@/components/PaginationBar";
import { downloadCsv } from "@/lib/download-csv";

const PAGE_SIZE = 25;

function shareLabel(share) {
    if (!(Number(share) > 0)) return "0%";
    if (share < 0.01) return "under 1%";
    return `${Math.round(share * 100)}%`;
}

function sortRows(rows, sortKey, sortDir) {
    const dir = sortDir === "asc" ? 1 : -1;
    const valueOf = (row) => {
        if (sortKey === "name") return row.name || "";
        if (sortKey === "share") return Number(row.shareOfNamed) || 0;
        if (sortKey === "lines") return Number(row.shareOfLines) || 0;
        if (sortKey === "clients") return Number(row.customers) || 0;
        if (sortKey === "orders") return Number(row.orders) || 0;
        if (sortKey === "average") return Number(row.averageOrder) || 0;
        if (sortKey === "customerSales") return Number(row.customerSales) || 0;
        if (sortKey === "companySales") return Number(row.companySales) || 0;
        return Number(row.orderTotal) || 0;
    };
    return [...rows].sort((a, b) => {
        const left = valueOf(a);
        const right = valueOf(b);
        if (typeof left === "string" || typeof right === "string") return dir * String(left).localeCompare(String(right));
        return dir * (left - right) || String(a.name).localeCompare(String(b.name));
    });
}

export default function SalespersonBoard({ report, year, query = "", fmtMoney, fmtQty, onOpenCustomer }) {
    const [role, setRole] = useState("salesperson");
    const [selected, setSelected] = useState("");
    const [sortKey, setSortKey] = useState("amount");
    const [sortDir, setSortDir] = useState("desc");
    const [page, setPage] = useState(1);
    const needle = query.trim().toLowerCase();
    useEffect(() => {
        setPage(1);
    }, [needle]);
    const source = role === "created" ? (report?.creators || []) : (report?.salespeople || []);
    const otherByName = useMemo(() => {
        const map = new Map();
        for (const row of report?.compared || []) map.set(row.name.toUpperCase(), row);
        return map;
    }, [report]);
    const filtered = useMemo(() => source.filter((row) => {
        if (!needle) return true;
        if (String(row.name || "").toLowerCase().includes(needle)) return true;
        return (row.clients || []).some((client) => `${client.customerName || ""} ${client.customerId || ""}`.toLowerCase().includes(needle));
    }), [source, needle]);
    const sorted = useMemo(() => sortRows(filtered, sortKey, sortDir), [filtered, sortKey, sortDir]);
    const pageRows = sorted.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    const active = source.find((row) => row.name === selected) || null;
    const clients = (active?.clients || []).filter((client) => {
        if (!needle) return true;
        if (String(active.name || "").toLowerCase().includes(needle)) return true;
        return `${client.customerName || ""} ${client.customerId || ""}`.toLowerCase().includes(needle);
    });
    const roleLabel = role === "created" ? "Created by" : "Salesperson";

    function chooseRole(next) {
        setRole(next);
        setSelected("");
        setPage(1);
    }

    function toggleSort(key) {
        setPage(1);
        if (sortKey === key) setSortDir((dir) => (dir === "asc" ? "desc" : "asc"));
        else {
            setSortKey(key);
            setSortDir(key === "name" ? "asc" : "desc");
        }
    }

    if (!report?.available) {
        return <p className="cm-empty">{report?.paragraphs?.[0] || "Salesperson and created by are not saved for this year."}</p>;
    }

    const columns = [
        ["name", roleLabel],
        ["amount", "Sales"],
        ["share", "Share of column"],
        ["lines", "Share of invoices"],
        ["clients", "Clients"],
        ["orders", "Orders"],
        ["average", "Average order"],
        ["customerSales", "Customer sales"],
        ["companySales", "Our companies"],
    ];

    return (
        <section className="cm-analysis" aria-label="Salesperson and created by">
            <nav className="cm-jumps" aria-label="Person column">
                <button type="button" className={role === "salesperson" ? "is-active" : ""} onClick={() => chooseRole("salesperson")}>Salesperson</button>
                <button type="button" className={role === "created" ? "is-active" : ""} onClick={() => chooseRole("created")}>Created by</button>
            </nav>
            <p className="cm-note">
                {roleLabel} is a column on the Customer Product Report. The two columns are not added together.
                {" "}A client amount is only the lines under that name. Open a row to see those clients.
            </p>
            {report.facts?.length ? (
                <dl className="cm-facts">
                    {report.facts.map((fact) => (
                        <div key={fact.label}>
                            <dt>{fact.label}</dt>
                            <dd>{fact.value}</dd>
                        </div>
                    ))}
                </dl>
            ) : null}
            <div className="cm-section-head">
                <button
                    type="button"
                    className="cm-export"
                    onClick={() => downloadCsv(
                        `${role}-${year}.csv`,
                        [roleLabel, "Sales", "Share of column", "Share of invoices", "Clients", "Orders", "Average order", "Customer sales", "Our companies"],
                        sorted.map((row) => [
                            row.name,
                            row.orderTotal,
                            shareLabel(row.shareOfNamed),
                            shareLabel(row.shareOfLines),
                            row.customers,
                            row.orders,
                            row.averageOrder,
                            row.customerSales,
                            row.companySales,
                        ])
                    )}
                >
                    Download this list
                </button>
                <p className="cm-note">{fmtQty(sorted.length)} {role === "created" ? "created-by names" : "salespeople"} in this selection.</p>
            </div>
            <div className="db-table-wrap">
                <table className="db-table db-table--fit">
                    <thead>
                        <tr>
                            {columns.map(([key, label]) => (
                                <th key={key} className={key === "name" ? "" : "cm-num"}>
                                    <button type="button" className={`cm-sort${sortKey === key ? " is-on" : ""}`} onClick={() => toggleSort(key)}>
                                        {label}{sortKey === key ? (sortDir === "asc" ? " ↑" : " ↓") : ""}
                                    </button>
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {pageRows.length === 0 ? (
                            <tr><td colSpan={columns.length}>{needle ? `No ${roleLabel.toLowerCase()} matches “${query.trim()}”.` : `No ${roleLabel.toLowerCase()} is filled in for this selection.`}</td></tr>
                        ) : null}
                        {pageRows.map((row) => {
                            const other = otherByName.get(String(row.name || "").toUpperCase());
                            const otherAmount = role === "salesperson" ? other?.createdByTotal : other?.salespersonTotal;
                            return (
                                <tr
                                    key={row.name}
                                    className={`cm-row${selected === row.name ? " is-on" : ""}`}
                                    tabIndex={0}
                                    onClick={() => setSelected((current) => (current === row.name ? "" : row.name))}
                                    onKeyDown={(event) => {
                                        if (event.key !== "Enter" && event.key !== " ") return;
                                        event.preventDefault();
                                        setSelected((current) => (current === row.name ? "" : row.name));
                                    }}
                                >
                                    <td>
                                        <div className="cm-person">
                                            <strong>{row.rank}. {row.name}</strong>
                                            {other ? <span>{role === "salesperson" ? "Created by" : "Salesperson"} {fmtMoney(otherAmount)}</span> : null}
                                        </div>
                                    </td>
                                    <td className="cm-num">{fmtMoney(row.orderTotal)}</td>
                                    <td className="cm-num">{shareLabel(row.shareOfNamed)}</td>
                                    <td className="cm-num">{shareLabel(row.shareOfLines)}</td>
                                    <td className="cm-num">{fmtQty(row.customers)}</td>
                                    <td className="cm-num">{fmtQty(row.orders)}</td>
                                    <td className="cm-num">{fmtMoney(row.averageOrder)}</td>
                                    <td className="cm-num">{fmtMoney(row.customerSales)}</td>
                                    <td className="cm-num">{fmtMoney(row.companySales)}</td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
            <PaginationBar page={page} onPageChange={setPage} pageSize={PAGE_SIZE} totalCount={sorted.length} itemLabel={role === "created" ? "names" : "salespeople"} />
            {active ? (
                <article className="cm-panel">
                    <header>
                        <h3>Clients under {active.name}</h3>
                        <p>
                            {roleLabel} on {fmtMoney(active.orderTotal)}. {fmtMoney(active.customerSales)} is customer sales and {fmtMoney(active.companySales)} is our companies.
                            {" "}{shareLabel(active.shareOfNamed)} of this column · {shareLabel(active.shareOfLines)} of invoice lines · average order {fmtMoney(active.averageOrder)}.
                        </p>
                    </header>
                    {clients.length ? (
                        <div className="db-table-wrap">
                            <table className="db-table db-table--fit">
                                <thead>
                                    <tr>
                                        <th>Client</th>
                                        <th className="cm-num">Share of this name</th>
                                        <th className="cm-num">Orders</th>
                                        <th className="cm-num">Amount</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {clients.map((client) => (
                                        <tr
                                            key={client.customerId}
                                            className={client.ownCompany ? "" : "cm-row"}
                                            tabIndex={client.ownCompany ? undefined : 0}
                                            onClick={() => { if (!client.ownCompany) onOpenCustomer?.(client.customerId); }}
                                            onKeyDown={(event) => {
                                                if (client.ownCompany) return;
                                                if (event.key !== "Enter" && event.key !== " ") return;
                                                event.preventDefault();
                                                onOpenCustomer?.(client.customerId);
                                            }}
                                        >
                                            <td>
                                                <strong>{client.customerName || client.customerId}</strong>
                                                {client.ownCompany ? <span className="cm-person-tag">Our company</span> : null}
                                            </td>
                                            <td className="cm-num">{shareLabel(client.share)}</td>
                                            <td className="cm-num">{fmtQty(client.orders)}</td>
                                            <td className="cm-num">{fmtMoney(client.orderTotal)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    ) : <p className="cm-note">No clients are saved under this name.</p>}
                </article>
            ) : null}
        </section>
    );
}
