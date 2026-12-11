"use client";

import { DonutChart, HBarChart, PairChart, branchTone } from "./Charts";

function shareLabel(share) {
    if (!(Number(share) > 0)) return "0%";
    if (share < 0.01) return "under 1%";
    return `${Math.round(share * 100)}%`;
}

export default function BookBrief({ brief, fmtMoney, fmtQty, branchName, onOpenCustomer, onSelectBranch, part = "all" }) {
    if (!brief) return null;
    const story = part === "all" || part === "story";
    const lists = part === "all" || part === "lists";
    const followDays = brief.quietDays || 45;
    const peopleLabel = (row) => [row.salespeople, row.createdBy ? `created by ${row.createdBy}` : ""].filter(Boolean).join(" · ");
    const repeatSales = Number(brief.repeatSales) || 0;
    const oneTimeSales = Number(brief.oneTimeSales) || 0;
    const otherSales = Math.max(0, (Number(brief.outsideSales) || 0) - repeatSales - oneTimeSales);
    const paceName = brief.paceChart?.pace
        ? brief.paceChart.pace[0].toUpperCase() + brief.paceChart.pace.slice(1)
        : "";
    const paceBand = paceName === "Rising"
        ? "at least 15% higher"
        : paceName === "Slowing"
            ? "at least 15% lower"
            : "within 15%";
    const customerShare = (row) => (brief.outsideSales ? (Number(row.orderTotal) || 0) / brief.outsideSales : 0);

    function companyChart(empty) {
        return (
            <HBarChart
                label="Our companies by invoice amount"
                rows={brief.companies || []}
                keyOf={(row) => row.customerId}
                labelOf={(row) => row.customerName || row.customerId}
                amountOf={(row) => row.orderTotal}
                detailOf={(row) => {
                    const who = peopleLabel(row);
                    return `${fmtMoney(row.orderTotal)} · ${fmtQty(row.orders)} orders${who ? ` · ${who}` : ""}`;
                }}
                tone="cm-c-house"
                empty={empty}
            />
        );
    }

    function branchChart() {
        const rows = brief.branches || [];
        if (!rows.length) return <p className="cm-note">No selling branch in this selection.</p>;
        const sized = rows.filter((row) => Number(row.orderTotal) > 0);
        if (sized.length >= 1 && sized.length <= 6 && sized.length === rows.length) {
            return (
                <DonutChart
                    label="Share of selling-branch totals"
                    slices={rows.map((row, index) => ({
                        key: row.branchId,
                        name: branchName(row.branchId),
                        value: row.orderTotal,
                        text: `${fmtMoney(row.orderTotal)} · ${fmtQty(row.customers)} accounts`,
                        tone: branchTone(index),
                        onSelect: () => onSelectBranch?.(row.branchId),
                    }))}
                />
            );
        }
        return (
            <HBarChart
                label="Selling branches by invoice amount"
                rows={rows}
                keyOf={(row) => row.branchId}
                labelOf={(row) => branchName(row.branchId)}
                amountOf={(row) => row.orderTotal}
                detailOf={(row) => `${shareLabel(row.share)} · ${fmtMoney(row.orderTotal)} · ${fmtQty(row.customers)} accounts`}
                onSelect={(row) => onSelectBranch?.(row.branchId)}
                tone="cm-c-house"
            />
        );
    }

    return (
        <section className="cm-book cm-jump-target" id="cm-overview" aria-label="This selection">
            {story ? (
                <>
                    <div className="cm-brief">
                        {brief.paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
                    </div>
                    <dl className="cm-facts">
                        {brief.facts.map((fact) => (
                            <div key={fact.label}>
                                <dt>{fact.label}</dt>
                                <dd>{fact.value}</dd>
                            </div>
                        ))}
                    </dl>
                    {brief.completedSales > 0 || brief.paceChart ? (
                        <div className="cm-chart-grid">
                            {brief.completedSales > 0 ? (
                                <article className="cm-panel">
                                    <header>
                                        <h3>Completed sales</h3>
                                        <p>Customer sales and our companies. Added together, they are completed sales.</p>
                                    </header>
                                    <DonutChart
                                        label="Completed sales split into customer sales and our companies"
                                        slices={[
                                            { key: "customers", name: "Customer sales", value: brief.outsideSales, text: fmtMoney(brief.outsideSales), tone: "cm-c-sales" },
                                            { key: "companies", name: "Our companies", value: brief.houseSales, text: fmtMoney(brief.houseSales), tone: "cm-c-house" },
                                        ]}
                                    />
                                </article>
                            ) : null}
                            {brief.outsideSales > 0 && (repeatSales > 0 || oneTimeSales > 0 || otherSales > 0.5) ? (
                                <article className="cm-panel">
                                    <header>
                                        <h3>Repeat and one-time</h3>
                                        <p>Share of customer sales. Repeat means more than one completed order. Our companies are not in this chart.</p>
                                    </header>
                                    <DonutChart
                                        label="Customer sales split into repeat and one-time"
                                        slices={[
                                            { key: "repeat", name: "Repeat", value: repeatSales, text: fmtMoney(repeatSales), tone: "cm-c-repeat" },
                                            { key: "once", name: "One-time", value: oneTimeSales, text: fmtMoney(oneTimeSales), tone: "cm-c-once" },
                                            ...(otherSales > 0.5 ? [{ key: "other", name: "Other", value: otherSales, text: fmtMoney(otherSales), tone: "cm-c-blank" }] : []),
                                        ]}
                                    />
                                </article>
                            ) : null}
                            {brief.paceChart ? (
                                <article className="cm-panel">
                                    <header>
                                        <h3>Pace · {paceName}</h3>
                                        <p>{brief.paceChart.earlyLabel} is the earlier window. {brief.paceChart.lateLabel} is the later window. {paceName} means the later window is {paceBand}.</p>
                                    </header>
                                    <PairChart
                                        label={`Pace windows, ${brief.paceChart.earlyLabel} and ${brief.paceChart.lateLabel}`}
                                        left={{ name: brief.paceChart.earlyLabel, value: brief.paceChart.early, tone: "cm-c-early" }}
                                        right={{ name: brief.paceChart.lateLabel, value: brief.paceChart.late, tone: "cm-c-late" }}
                                        formatValue={fmtMoney}
                                    />
                                </article>
                            ) : null}
                        </div>
                    ) : null}
                    <div className="cm-chart-grid">
                        <article className="cm-panel">
                            <header>
                                <h3>Our companies</h3>
                                <p>Accounts we bill, such as Kelin, Maximma, and the branch companies. These are not selling locations. Bar length is the invoices billed to that account.</p>
                            </header>
                            {companyChart("No invoices billed to our own companies in this selection.")}
                        </article>
                        <article className="cm-panel">
                            <header>
                                <h3>Selling branches</h3>
                                <p>The branch printed on the invoice, such as BCD or MNL. The chart is how those invoices split. It is not added to customer sales or to our companies. Open a branch to filter.</p>
                            </header>
                            {branchChart()}
                        </article>
                    </div>
                </>
            ) : null}
            {lists ? (
            <div className="cm-analysis-grid">
                <article className="cm-panel">
                    <header>
                        <h3>Largest customers</h3>
                        <p>
                            {brief.outsideCustomers > (brief.topCustomers?.length || 0)
                                ? `The ${fmtQty(brief.topCustomers.length)} largest of ${fmtQty(brief.outsideCustomers)} customers. Bar length is customer sales. Open a name to read that account. Our companies are not in this list.`
                                : "Customers only. Bar length is customer sales. Our companies are not in this list. Open a name to read that account."}
                        </p>
                    </header>
                    <HBarChart
                        label="Largest customers by customer sales"
                        rows={brief.topCustomers || []}
                        keyOf={(row) => row.customerId}
                        labelOf={(row) => row.customerName || row.customerId}
                        amountOf={(row) => row.orderTotal}
                        detailOf={(row) => {
                            const who = peopleLabel(row);
                            return `${shareLabel(customerShare(row))} · ${fmtMoney(row.orderTotal)} · ${fmtQty(row.orders)} orders${who ? ` · ${who}` : ""}`;
                        }}
                        onSelect={(row) => onOpenCustomer?.(row.customerId)}
                        empty="No customers in this selection."
                    />
                </article>
                <article className="cm-panel">
                    <header>
                        <h3>Our companies</h3>
                        <p>Accounts we bill. Not selling branches. A row stays closed because these names are not customers. Bar length is the invoices billed to that account.</p>
                    </header>
                    {companyChart("No invoices billed to our own companies in this selection.")}
                </article>
                <article className="cm-panel">
                    <header>
                        <h3>Selling branches</h3>
                        <p>The branch on the invoice. These amounts are the same completed sales, split by who sold them. They are not added to customer sales or to our companies. Open a branch to filter.</p>
                    </header>
                    {branchChart()}
                </article>
                <article className="cm-panel">
                    <header>
                        <h3>Follow-up by sales</h3>
                        <p>
                            {brief.quietCustomers > brief.quietLeaders.length
                                ? `The ${fmtQty(brief.quietLeaders.length)} largest of ${fmtQty(brief.quietCustomers)} customers with no completed order in ${followDays} days. Bar length is what they already bought. Repeat means they ordered more than once before they stopped.`
                                : `Customers with no completed order in the last ${followDays} days. Bar length is what they already bought. Repeat means they ordered more than once before they stopped.`}
                        </p>
                    </header>
                    <HBarChart
                        label="Customers to follow up, by sales already made"
                        rows={brief.quietLeaders}
                        keyOf={(row) => row.customerId}
                        labelOf={(row) => `${row.customerName || row.customerId}${row.orders >= 2 ? " · Repeat" : ""}`}
                        amountOf={(row) => row.orderTotal}
                        detailOf={(row) => {
                            const who = peopleLabel(row);
                            return `${fmtMoney(row.orderTotal)} · ${fmtQty(row.daysSinceLastOrder)} days${who ? ` · ${who}` : ""}`;
                        }}
                        onSelect={(row) => onOpenCustomer?.(row.customerId)}
                        tone="cm-c-quiet"
                        empty={brief.outsideCustomers ? `No customer is past ${followDays} days.` : "No customers in this selection."}
                    />
                </article>
            </div>
            ) : null}
        </section>
    );
}
