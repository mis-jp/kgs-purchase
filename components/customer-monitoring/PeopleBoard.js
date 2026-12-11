"use client";

import { useState } from "react";
import { DonutChart, GroupChart, HBarChart, StackChart } from "./Charts";

function shareLabel(share) {
    if (!(Number(share) > 0)) return "0%";
    if (share < 0.01) return "under 1%";
    return `${Math.round(share * 100)}%`;
}

function PersonColumn({ title, hint, rows, openName, onOpen, fmtMoney, fmtQty, tone }) {
    return (
        <article className="cm-panel">
            <header>
                <h3>{title}</h3>
                <p>{hint} Bar length is the line total under that name. Open a name to see the clients.</p>
            </header>
            <HBarChart
                label={`${title} ranked by line total`}
                rows={rows}
                keyOf={(row) => row.name}
                labelOf={(row) => `${row.rank}. ${row.name}`}
                amountOf={(row) => row.orderTotal}
                detailOf={(row) => `${fmtMoney(row.orderTotal)} · ${shareLabel(row.shareOfNamed)} of this column · ${fmtQty(row.customers)} clients${row.companySales ? ` · ${fmtMoney(row.companySales)} our companies` : ""}`}
                onSelect={(row) => onOpen(row.name)}
                selected={(row) => openName === row.name}
                tone={tone}
                empty="No name is filled in for this column."
            />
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
            {report.splits?.some((row) => row.named || row.blank) ? (
                <article className="cm-panel">
                    <header>
                        <h3>Named and blank</h3>
                        <p>Each bar is one column and fills the width of that column. Blue is named. Gray is blank. The two columns are not added together.</p>
                    </header>
                    <StackChart
                        label="Named and blank amounts in the salesperson and created-by columns"
                        rows={report.splits}
                        labelOf={(row) => row.label}
                        detailOf={(row) => `${fmtMoney(row.named)} named · ${fmtMoney(row.blank)} blank`}
                        scale="share"
                        segments={[
                            { key: "named", name: "Named", tone: "cm-c-named", valueOf: (row) => row.named },
                            { key: "blank", name: "Blank", tone: "cm-c-blank", valueOf: (row) => row.blank },
                        ]}
                    />
                </article>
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
                        tone="cm-c-sales"
                    />
                    <PersonColumn
                        title="Created by"
                        hint="Ranked by the line totals that name this creator. Created by is who entered the invoice."
                        rows={report.creators}
                        openName={open?.role === "created" ? open.name : ""}
                        onOpen={(name) => setOpen((current) => (current?.role === "created" && current.name === name ? null : { role: "created", name }))}
                        fmtMoney={fmtMoney}
                        fmtQty={fmtQty}
                        tone="cm-c-house"
                    />
                </div>
            ) : null}
            {report.compared?.length ? (
                <article className="cm-panel">
                    <header>
                        <h3>Same name in both columns</h3>
                        <p>Each pair is one person. The two bars count different lines. They are not supposed to match, and they are not added. Both bars use the same scale.</p>
                    </header>
                    <GroupChart
                        label="Same name compared as salesperson and as created by"
                        rows={report.compared}
                        labelOf={(row) => row.name}
                        detailOf={(row) => `Salesperson ${fmtMoney(row.salespersonTotal)} · Created by ${fmtMoney(row.createdByTotal)}${row.difference ? ` · ${fmtMoney(Math.abs(row.difference))} ${row.difference > 0 ? "more as salesperson" : "more as created by"}` : " · same amount"}`}
                        series={[
                            { key: "salesperson", name: "Salesperson", tone: "cm-c-sales", valueOf: (row) => row.salespersonTotal },
                            { key: "created", name: "Created by", tone: "cm-c-house", valueOf: (row) => row.createdByTotal },
                        ]}
                    />
                </article>
            ) : null}
            {active ? (
                <article className="cm-panel">
                    <header>
                        <h3>{active.name}</h3>
                        <p>
                            {open.role === "salesperson" ? "Salesperson" : "Created by"} on {fmtMoney(active.orderTotal)}.
                            {" "}{fmtMoney(active.customerSales)} is customer sales and {fmtMoney(active.companySales)} is our companies.
                            {" "}A client amount is only the lines under this name, not the whole account when another person also appears.
                            {" "}{shareLabel(active.shareOfNamed)} of this column · {shareLabel(active.shareOfLines)} of invoice lines · average order {fmtMoney(active.averageOrder)}.
                        </p>
                    </header>
                    {(active.customerSales > 0 || active.companySales > 0) ? (
                        <DonutChart
                            label={`${active.name} split into customer sales and our companies`}
                            slices={[
                                { key: "customers", name: "Customer sales", value: active.customerSales, text: fmtMoney(active.customerSales), tone: "cm-c-sales" },
                                { key: "companies", name: "Our companies", value: active.companySales, text: fmtMoney(active.companySales), tone: "cm-c-house" },
                            ]}
                        />
                    ) : null}
                    <HBarChart
                        label={`Clients under ${active.name}`}
                        rows={active.clients}
                        keyOf={(row) => row.customerId}
                        labelOf={(row) => `${row.customerName || row.customerId}${row.ownCompany ? " · Our company" : ""}`}
                        amountOf={(row) => row.orderTotal}
                        detailOf={(row) => `${shareLabel(row.share)} · ${fmtMoney(row.orderTotal)} · ${fmtQty(row.orders)} orders`}
                        onSelect={(row) => onOpenCustomer?.(row.customerId)}
                        clickable={(row) => !row.ownCompany}
                        empty="No clients are saved under this name."
                    />
                </article>
            ) : report.available ? <p className="cm-note">Open a name to see the clients under that salesperson or created-by column.</p> : null}
        </section>
    );
}
