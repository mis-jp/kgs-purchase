"use client";

import { ChartLegend, DonutChart, PairChart, StackChart } from "./Charts";

const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function monthName(key) {
    const month = Number(String(key || "").slice(5, 7));
    return MONTH_LABELS[month - 1] || key || "—";
}

function RankList({ rows, labelOf, amountOf, detailOf }) {
    const max = rows.reduce((highest, row) => Math.max(highest, Number(amountOf(row)) || 0), 0);
    if (!rows.length) return <p className="cm-note">Nothing in this selection.</p>;
    return (
        <div className="cm-rank">
            {rows.map((row, index) => {
                const amount = Number(amountOf(row)) || 0;
                const width = max ? Math.max(4, Math.round((amount / max) * 100)) : 0;
                return (
                    <div key={`${labelOf(row)}-${index}`} className="cm-rank-row">
                        <span>{labelOf(row)}</span>
                        <span className="cm-bar" aria-hidden="true"><span style={{ width: `${width}%` }} /></span>
                        <strong>{detailOf(row)}</strong>
                    </div>
                );
            })}
        </div>
    );
}

export default function AnalysisBoard({ analysis, months, loadingMachines, fmtMoney, fmtQty, branchName, chartsOnly = false, quietDays = 45, section = "all", onSelectMonth }) {
    if (!analysis) return <p className="cm-empty">Loading the analysis for this selection.</p>;
    const showMonths = section === "all" || section === "months";
    const showMachines = section === "all" || section === "machines";
    const showLists = !chartsOnly && section === "all";
    const pct = (value) => `${Math.round((Number(value) || 0) * 100)}%`;
    const monthRows = Array.isArray(months) ? months : [];
    const maxMonth = monthRows.reduce((highest, row) => Math.max(highest, Number(row.orderTotal) || 0), 0);
    const customers = (analysis.repeatCustomers || 0) + (analysis.oneTimeCustomers || 0);

    return (
        <section className="cm-analysis cm-jump-target" id={showMonths ? "cm-months" : "cm-machines"}>
            {showLists ? (
                <div className="cm-brief">
                    <p>
                        {customers
                            ? `${fmtQty(customers)} customers placed completed orders in this selection, averaging ${fmtMoney(analysis.averageOrder)}.`
                            : "No completed orders in this selection."}
                        {customers
                            ? ` ${fmtQty(analysis.repeatCustomers)} ordered more than once and account for ${pct(analysis.repeatShare)} of customer sales. ${fmtQty(analysis.oneTimeCustomers)} ordered once.`
                            : ""}
                    </p>
                    <p>
                        Our own companies are left out of the largest-customer list
                        {analysis.houseCustomers ? ` (${fmtQty(analysis.houseCustomers)} accounts)` : ""}.
                        {" "}The {fmtQty(analysis.topCustomers.length)} largest customers hold {pct(analysis.topShare)} of customer sales.
                        {" "}{fmtQty(analysis.quietCustomers)} customers ({pct(analysis.quietShare)}) have no completed order in the last {quietDays} days of this view.
                    </p>
                </div>
            ) : null}

            {showMonths ? (
            <>
            <article className="cm-panel">
                <header>
                    <h3>Months</h3>
                    <p>
                        {analysis.bestMonth
                            ? `${monthName(analysis.bestMonth.month)} is the strongest, at ${fmtMoney(analysis.bestMonth.orderTotal)}.`
                            : "No month has sales."}
                        {analysis.slowMonth ? ` ${monthName(analysis.slowMonth.month)} is the quietest month that still has sales.` : ""}
                        {" "}Column height is completed sales. Open a month to filter the selection.
                    </p>
                </header>
                <div className="cm-month-chart" aria-label="Sales by month">
                    {monthRows.map((row) => {
                        const missing = row.saved === false;
                        const best = !missing && analysis.bestMonth && row.month === analysis.bestMonth.month;
                        const slow = !missing && !best && analysis.slowMonth && row.month === analysis.slowMonth.month;
                        const height = !missing && maxMonth ? Math.round(((Number(row.orderTotal) || 0) / maxMonth) * 100) : 0;
                        const label = missing ? `${row.month}: not saved` : `${row.month}: ${fmtMoney(row.orderTotal)}`;
                        const className = ["cm-month-col", missing ? "is-missing" : "", best ? "is-best" : "", slow ? "is-slow" : ""].filter(Boolean).join(" ");
                        return (
                            <button
                                key={row.month}
                                type="button"
                                className={className}
                                title={label}
                                onClick={() => onSelectMonth?.(String(row.month).slice(5, 7))}
                            >
                                <div className="cm-month-plot">
                                    <span style={{ height: `${height}%` }} />
                                </div>
                                <b>{missing ? "—" : monthName(row.month)}</b>
                            </button>
                        );
                    })}
                </div>
                <ChartLegend items={[
                    analysis.bestMonth ? { name: "Strongest", tone: "cm-c-best" } : null,
                    analysis.slowMonth && analysis.slowMonth.month !== analysis.bestMonth?.month ? { name: "Quietest month with sales", tone: "cm-c-slow" } : null,
                    monthRows.some((row) => row.saved === false) ? { name: "Not saved", tone: "cm-c-missing" } : null,
                ].filter(Boolean)} />
            </article>
            {analysis.paceChart ? (
                <article className="cm-panel">
                    <header>
                        <h3>Pace · {analysis.paceChart.pace[0].toUpperCase()}{analysis.paceChart.pace.slice(1)}</h3>
                        <p>{analysis.paceChart.earlyLabel} is the earlier window. {analysis.paceChart.lateLabel} is the later window. Rising means the later window is at least 15% higher. Slowing means it is at least 15% lower.</p>
                    </header>
                    <PairChart
                        label={`Pace windows, ${analysis.paceChart.earlyLabel} and ${analysis.paceChart.lateLabel}`}
                        left={{ name: analysis.paceChart.earlyLabel, value: analysis.paceChart.early, tone: "cm-c-early" }}
                        right={{ name: analysis.paceChart.lateLabel, value: analysis.paceChart.late, tone: "cm-c-late" }}
                        formatValue={fmtMoney}
                    />
                </article>
            ) : null}
            </>
            ) : null}

            {showLists ? (
            <div className="cm-analysis-grid">
                <article className="cm-panel">
                    <header>
                        <h3>Largest customers</h3>
                        <p>Customers only. Our companies are not in this list.</p>
                    </header>
                    <RankList
                        rows={analysis.topCustomers}
                        labelOf={(row) => row.customerName || row.customerId}
                        amountOf={(row) => row.orderTotal}
                        detailOf={(row) => `${pct(row.share)} · ${fmtMoney(row.orderTotal)}`}
                    />
                </article>
                <article className="cm-panel">
                    <header>
                        <h3>Selling branches</h3>
                        <p>The branch on the invoice. Amounts are that branch&apos;s portion of completed sales, including our companies.</p>
                    </header>
                    <RankList
                        rows={analysis.branches}
                        labelOf={(row) => branchName(row.branchId)}
                        amountOf={(row) => row.orderTotal}
                        detailOf={(row) => `${fmtMoney(row.orderTotal)} · ${fmtQty(row.customers)}`}
                    />
                </article>
            </div>
            ) : null}

            {showMachines ? (
            <article className="cm-panel">
                <header>
                    <h3>Machines</h3>
                    <p>
                        {loadingMachines
                            ? "Loading machine sales for this year."
                            : `${fmtQty(analysis.machinesSold)} of ${fmtQty(analysis.machineCount)} machines sold. ${fmtQty(analysis.machinesUnsold)} have no sale. ${fmtQty(analysis.suppliesOnly)} customers ordered and did not buy a machine. The circle counts machines. A family bar’s length is how many machines that family has, and the green part is how many sold.`}
                    </p>
                </header>
                {loadingMachines ? null : (
                    <>
                        <DonutChart
                            label="Machines sold and machines with no sale"
                            slices={[
                                { key: "sold", name: "Sold", value: analysis.machinesSold, text: fmtQty(analysis.machinesSold), tone: "cm-c-sold" },
                                { key: "unsold", name: "No sale", value: analysis.machinesUnsold, text: fmtQty(analysis.machinesUnsold), tone: "cm-c-unsold" },
                            ]}
                        />
                        <StackChart
                            label="Machine families by how many sold"
                            rows={analysis.families}
                            labelOf={(row) => row.family}
                            detailOf={(row) => `${fmtQty(row.sold)} of ${fmtQty(row.machines)} · ${fmtMoney(row.amount)}`}
                            segments={[
                                { key: "sold", name: "Sold", tone: "cm-c-sold", valueOf: (row) => row.sold },
                                { key: "unsold", name: "No sale", tone: "cm-c-unsold", valueOf: (row) => Math.max(0, (Number(row.machines) || 0) - (Number(row.sold) || 0)) },
                            ]}
                        />
                    </>
                )}
            </article>
            ) : null}
        </section>
    );
}
