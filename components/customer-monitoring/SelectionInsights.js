"use client";

const TOPICS = [
    ["credits", "Credits"],
    ["discount", "Discount"],
    ["people", "Salespeople"],
    ["classes", "Item classes"],
    ["compare", "Last year"],
];

function RankList({ rows, labelOf, detailOf }) {
    const max = rows.reduce((highest, row) => Math.max(highest, Number(row.orderTotal) || 0), 0);
    if (!rows.length) return <p className="cm-note">Nothing in this selection.</p>;
    return (
        <div className="cm-rank">
            {rows.map((row) => {
                const amount = Number(row.orderTotal) || 0;
                const width = max ? Math.max(4, Math.round((amount / max) * 100)) : 0;
                return (
                    <div key={labelOf(row)} className="cm-rank-row">
                        <span>{labelOf(row)}</span>
                        <span className="cm-bar" aria-hidden="true"><span style={{ width: `${width}%` }} /></span>
                        <strong>{detailOf(row)}</strong>
                    </div>
                );
            })}
        </div>
    );
}

export default function SelectionInsights({
    topic,
    onTopic,
    metrics = {},
    itemClasses = [],
    salespeople = [],
    discount = null,
    compare = null,
    compareLoading = false,
    months = [],
    fmtMoney,
    fmtQty,
    onShowCredits,
}) {
    const discountAmount = Number(discount?.discountAmount) || 0;
    const priorByMonth = new Map((compare?.months || []).map((row) => [String(row.month).slice(5, 7), row]));
    const compareRows = (months || []).filter((row) => row.saved !== false || Number(row.orders) > 0 || Number(priorByMonth.get(String(row.month).slice(5, 7))?.orders) > 0);
    const maxCompare = compareRows.reduce((highest, row) => {
        const prior = Number(priorByMonth.get(String(row.month).slice(5, 7))?.orderTotal) || 0;
        return Math.max(highest, Number(row.orderTotal) || 0, prior);
    }, 0);
    const discountRows = [...salespeople]
        .filter((row) => row.discountAmount)
        .sort((a, b) => b.discountAmount - a.discountAmount)
        .map((row) => ({ ...row, orderTotal: row.discountAmount }));

    return (
        <div className="cm-figures">
            <div className="cm-figure-tabs" role="tablist" aria-label="Figures">
                {TOPICS.map(([id, label]) => (
                    <button key={id} type="button" role="tab" aria-selected={topic === id} className={topic === id ? "is-on" : ""} onClick={() => onTopic(id)}>
                        {label}
                    </button>
                ))}
            </div>
            {topic === "credits" ? (
                <div className="cm-figure-body">
                    <p>Credit memos are listed on their own. The sales total still includes those amounts as they are stored.</p>
                    <dl className="cm-facts">
                        <div><dt>Sales orders</dt><dd>{fmtQty(metrics.salesOrders)} · {fmtMoney(metrics.salesTotal)}</dd></div>
                        <div><dt>Credit memos</dt><dd>{fmtQty(metrics.creditOrders)} · {fmtMoney(metrics.creditTotal)}</dd></div>
                    </dl>
                    <button type="button" className="cm-export" onClick={onShowCredits}>Show credit memos in Orders</button>
                </div>
            ) : null}
            {topic === "discount" ? (
                <div className="cm-figure-body">
                    <p>
                        {discountAmount
                            ? `${fmtMoney(discountAmount)} across ${fmtQty(discount.discountedLines)} discounted lines.`
                            : "No discount is stored on the lines in this selection."}
                    </p>
                    <RankList
                        rows={discountRows}
                        labelOf={(row) => row.salesperson}
                        detailOf={(row) => fmtMoney(row.discountAmount)}
                    />
                </div>
            ) : null}
            {topic === "people" ? (
                <div className="cm-figure-body">
                    <p>Named on the Customer Product Report. A sales-order year does not store a salesperson.</p>
                    <RankList
                        rows={salespeople}
                        labelOf={(row) => row.salesperson}
                        detailOf={(row) => `${fmtMoney(row.orderTotal)} · ${fmtQty(row.customers)}`}
                    />
                </div>
            ) : null}
            {topic === "classes" ? (
                <div className="cm-figure-body">
                    <p>The largest classes in this selection. The item class filter at the top changes the totals.</p>
                    <RankList
                        rows={itemClasses.slice(0, 8)}
                        labelOf={(row) => row.itemClass}
                        detailOf={(row) => fmtMoney(row.orderTotal)}
                    />
                </div>
            ) : null}
            {topic === "compare" ? (
                <div className="cm-figure-body">
                    {compareLoading ? <p className="cm-note">Loading last year…</p> : compare?.classesApplied === false ? (
                        <p className="cm-note">Last year is the sales-order file. It has no item class, so this chart stays off while an item class is selected.</p>
                    ) : compare ? (
                        <>
                            <p>
                                The same branches, months, and documents in {compare.year} came to {fmtMoney(compare.orderTotal)} across {fmtQty(compare.orders)} documents.
                            </p>
                            <div className="cm-compare" aria-label={`Sales in this year and ${compare.year}`}>
                                {compareRows.map((row) => {
                                    const key = String(row.month).slice(5, 7);
                                    const prior = priorByMonth.get(key);
                                    const currentHeight = maxCompare ? Math.round(((Number(row.orderTotal) || 0) / maxCompare) * 100) : 0;
                                    const priorHeight = maxCompare ? Math.round(((Number(prior?.orderTotal) || 0) / maxCompare) * 100) : 0;
                                    return (
                                        <div key={row.month} className="cm-compare-col" title={`${row.month}: ${fmtMoney(row.orderTotal)} · ${compare.year}: ${fmtMoney(prior?.orderTotal)}`}>
                                            <div className="cm-compare-plot">
                                                <span className="is-prior" style={{ height: `${priorHeight}%` }} />
                                                <span style={{ height: `${currentHeight}%` }} />
                                            </div>
                                            <b>{key}</b>
                                        </div>
                                    );
                                })}
                            </div>
                            <p className="cm-note">The lighter bar is {compare.year}. The darker bar is this year. A month is left out only when neither year has sales. An unsaved month of this year stays at zero.</p>
                        </>
                    ) : <p className="cm-note">There is no earlier year in the list to compare.</p>}
                </div>
            ) : null}
        </div>
    );
}
