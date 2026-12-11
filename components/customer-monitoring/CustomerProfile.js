"use client";

import { DonutChart, branchTone } from "./Charts";

const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function monthName(key) {
    const month = Number(String(key || "").slice(5, 7));
    return MONTH_LABELS[month - 1] || key || "—";
}

export default function CustomerProfile({
    profile,
    loading,
    error,
    orders = null,
    orderCount = 0,
    onOpenOrder,
    fmtMoney,
    fmtQty,
    fmtDate,
    branchName,
}) {
    if (!profile) {
        if (error) return <p className="cm-error">{error}</p>;
        return <p className="cm-note">{loading ? "Reading this customer's invoices…" : "Choose a customer to read their analysis."}</p>;
    }

    const monthRows = profile.months || [];
    const maxMonth = monthRows.reduce((highest, row) => Math.max(highest, Number(row.orderTotal) || 0), 0);
    const largestLines = [...(profile.lines || [])].sort((a, b) => (Number(b.amount) || 0) - (Number(a.amount) || 0));

    return (
        <section className="cm-profile" aria-label={`Analysis for ${profile.customerName}`}>
            {error ? <p className="cm-error">{error}</p> : null}
            <div className="cm-brief">
                {profile.paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
            </div>
            <dl className="cm-facts">
                {profile.facts.map((fact) => (
                    <div key={fact.label}>
                        <dt>{fact.label}</dt>
                        <dd>{fact.value}</dd>
                    </div>
                ))}
            </dl>
            {maxMonth > 0 ? (
                <div className="cm-month-chart" aria-label="This customer's sales by month">
                    {monthRows.map((row) => {
                        const amount = Number(row.orderTotal) || 0;
                        const height = Math.round((amount / maxMonth) * 100);
                        const best = amount === maxMonth;
                        return (
                            <div key={row.month} className={`cm-month-col${best ? " is-best" : ""}`} title={`${row.month}: ${fmtMoney ? fmtMoney(amount) : amount} · ${row.orders} orders`}>
                                <div className="cm-month-plot">
                                    <span style={{ height: `${height}%` }} />
                                </div>
                                <b>{monthName(row.month)}</b>
                            </div>
                        );
                    })}
                </div>
            ) : null}
            {(profile.branches || []).filter((row) => Number(row.orderTotal) > 0).length > 1 ? (
                <div className="cm-block">
                    <h3>Selling branches</h3>
                    <p className="cm-note">How invoices for this customer split by the branch on the invoice.</p>
                    <DonutChart
                        label="This customer's sales by selling branch"
                        slices={profile.branches.filter((row) => Number(row.orderTotal) > 0).map((row, index) => ({
                            key: row.branchId,
                            name: branchName ? branchName(row.branchId) : (row.branchName || row.branchId),
                            value: row.orderTotal,
                            text: fmtMoney ? fmtMoney(row.orderTotal) : row.orderTotal,
                            tone: branchTone(index),
                        }))}
                    />
                </div>
            ) : null}
            {largestLines.length ? (
                <div className="cm-block">
                    <h3>Largest saved lines</h3>
                    <ul className="cm-line-list">
                        {largestLines.map((line, index) => (
                            <li key={`${line.inventoryId}-${line.description}-${index}`}>
                                <div>
                                    <strong>{line.description || line.inventoryId || "Item"}</strong>
                                    <span>
                                        {line.itemClass && line.itemClass !== line.description ? line.itemClass : (line.inventoryId || "—")}
                                        {line.isMachine ? " · Machine" : ""}
                                        {fmtQty ? ` · ${fmtQty(line.qty)}` : ""}
                                        {line.salesperson ? ` · ${line.salesperson}` : ""}
                                        {line.createdBy ? ` · created by ${line.createdBy}` : ""}
                                    </span>
                                </div>
                                <b>{fmtMoney ? fmtMoney(line.amount) : line.amount}</b>
                            </li>
                        ))}
                    </ul>
                </div>
            ) : null}
            {profile.missing?.length ? (
                <div className="cm-block">
                    <h3>Not on the saved lines</h3>
                    <div className="cm-chips">
                        {profile.missing.map((row) => (
                            <span key={row.id || row.label} className="cm-pill is-idle">{row.label}</span>
                        ))}
                    </div>
                </div>
            ) : null}
            {Array.isArray(orders) ? (
                <div className="cm-block">
                    <h3>Orders</h3>
                    {orderCount > orders.length ? (
                        <p className="cm-note">Showing the {orders.length} newest of {fmtQty ? fmtQty(orderCount) : orderCount}.</p>
                    ) : null}
                    {orders.length === 0 ? <p className="cm-note">No invoices in this selection.</p> : (
                        <div className="db-table-wrap cm-order-sheet">
                            <table className="db-table db-table--fit cm-invoice-table">
                                <thead>
                                    <tr>
                                        <th>Date</th>
                                        <th>Invoice</th>
                                        <th>Selling branch</th>
                                        <th>Salesperson</th>
                                        <th>Created by</th>
                                        <th className="cm-num">Amount</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {orders.map((order) => (
                                        <tr
                                            key={order.orderNbr}
                                            className="cm-row"
                                            tabIndex={0}
                                            onClick={() => onOpenOrder?.(order)}
                                            onKeyDown={(event) => {
                                                if (event.key !== "Enter" && event.key !== " ") return;
                                                event.preventDefault();
                                                onOpenOrder?.(order);
                                            }}
                                        >
                                            <td>{fmtDate ? fmtDate(order.date) : order.date}</td>
                                            <td>{order.orderType ? `${order.orderType} ` : ""}{order.orderNbr}</td>
                                            <td>{branchName ? (order.branchIds || []).map(branchName).join(", ") || "—" : "—"}</td>
                                            <td>{order.salesperson || "—"}</td>
                                            <td>{order.createdBy || "—"}</td>
                                            <td className="cm-num">{fmtMoney ? fmtMoney(order.amount) : order.amount}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            ) : null}
        </section>
    );
}
