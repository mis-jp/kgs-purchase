"use client";

import { useState } from "react";

function shareLabel(share) {
    if (!(Number(share) > 0)) return "0%";
    if (share < 0.01) return "under 1%";
    return `${Math.round(share * 100)}%`;
}

function PersonColumn({ title, hint, rows, openName, onOpen, fmtMoney, fmtQty }) {
    return (
        <article className="cm-panel">
            <header>
                <h3>{title}</h3>
                <p>{hint}</p>
            </header>
            {rows.length ? (
                <div className="cm-book-list">
                    {rows.map((row) => (
                        <button
                            key={row.name}
                            type="button"
                            className={openName === row.name ? "is-on" : ""}
                            onClick={() => onOpen(row.name)}
                        >
                            <strong>{row.rank}. {row.name}</strong>
                            <span>
                                {fmtMoney(row.orderTotal)} · {shareLabel(row.shareOfNamed)} of this column · {fmtQty(row.customers)} clients
                                {row.companySales ? ` · ${fmtMoney(row.companySales)} our companies` : ""}
                            </span>
                        </button>
                    ))}
                </div>
            ) : <p className="cm-note">No name is filled in for this column.</p>}
        </article>
    );
}

export default function PeopleBoard({ report, fmtMoney, fmtQty, onOpenCustomer }) {
    const [open, setOpen] = useState(null);
    if (!report) return null;
    const rows = open?.role === "created" ? report.creators : report.salespeople;
    const active = open ? rows.find((row) => row.name === open.name) : null;

    return (
        <section className="cm-analysis cm-jump-target" id="cm-people" aria-label="Salesperson and created by">
            <div className="cm-brief">
                {report.paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
            </div>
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
            {report.available ? (
                <div className="cm-analysis-grid">
                    <PersonColumn
                        title="Salesperson"
                        hint="Ranked by the line totals that name this salesperson. The share is of lines with a salesperson, not of created by."
                        rows={report.salespeople}
                        openName={open?.role === "salesperson" ? open.name : ""}
                        onOpen={(name) => setOpen((current) => (current?.role === "salesperson" && current.name === name ? null : { role: "salesperson", name }))}
                        fmtMoney={fmtMoney}
                        fmtQty={fmtQty}
                    />
                    <PersonColumn
                        title="Created by"
                        hint="Ranked by the line totals that name this creator. Created by is who entered the invoice."
                        rows={report.creators}
                        openName={open?.role === "created" ? open.name : ""}
                        onOpen={(name) => setOpen((current) => (current?.role === "created" && current.name === name ? null : { role: "created", name }))}
                        fmtMoney={fmtMoney}
                        fmtQty={fmtQty}
                    />
                </div>
            ) : null}
            {report.compared?.length ? (
                <article className="cm-panel">
                    <header>
                        <h3>Same name in both columns</h3>
                        <p>Each pair is one person. The two amounts count different lines. They are not supposed to match, and they are not added.</p>
                    </header>
                    <div className="cm-book-list">
                        {report.compared.map((row) => (
                            <div key={row.name} className="cm-book-list-row">
                                <strong>{row.name}</strong>
                                <span>
                                    Salesperson {fmtMoney(row.salespersonTotal)} · Created by {fmtMoney(row.createdByTotal)}
                                    {row.difference ? ` · ${fmtMoney(Math.abs(row.difference))} ${row.difference > 0 ? "more as salesperson" : "more as created by"}` : " · same amount"}
                                </span>
                            </div>
                        ))}
                    </div>
                </article>
            ) : null}
            {active ? (
                <article className="cm-panel">
                    <header>
                        <h3>{active.name}</h3>
                        <p>
                            {open.role === "salesperson" ? "Salesperson" : "Created by"} on {fmtMoney(active.orderTotal)}.
                            {" "}{fmtMoney(active.customerSales)} is customer sales and {fmtMoney(active.companySales)} is our companies.
                            {" "}A client amount is only the lines under this name, not that client's whole account when another person also appears.
                            {" "}{shareLabel(active.shareOfNamed)} of this column · {shareLabel(active.shareOfLines)} of invoice lines · average order {fmtMoney(active.averageOrder)}.
                        </p>
                    </header>
                    {active.clients.length ? (
                        <div className="cm-book-list">
                            {active.clients.map((client) => {
                                const body = (
                                    <>
                                        <strong>
                                            {client.customerName || client.customerId}
                                            {client.ownCompany ? <span className="cm-person-tag">Our company</span> : null}
                                        </strong>
                                        <span>{shareLabel(client.share)} · {fmtMoney(client.orderTotal)} · {fmtQty(client.orders)} orders</span>
                                    </>
                                );
                                if (client.ownCompany) {
                                    return <div key={client.customerId} className="cm-book-list-row">{body}</div>;
                                }
                                return (
                                    <button key={client.customerId} type="button" onClick={() => onOpenCustomer?.(client.customerId)}>
                                        {body}
                                    </button>
                                );
                            })}
                        </div>
                    ) : <p className="cm-note">No clients are saved under this name.</p>}
                </article>
            ) : report.available ? <p className="cm-note">Open a name to see the clients under that salesperson or created-by column.</p> : null}
        </section>
    );
}
