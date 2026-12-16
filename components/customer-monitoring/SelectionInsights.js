"use client";

import { LineCompare, PairChart } from "./Charts";

const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const TOPICS = [
    ["credits", "Credits"],
    ["discount", "Discount"],
    ["people", "People"],
    ["classes", "Item classes"],
    ["compare", "Years"],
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

const YEAR_COLORS = ["#3157d5", "#8eaaef", "#e0a106", "#3d9b72", "#d4654a", "#8b6bb8"];

function monthKey(row) {
    return String(row?.month || "").slice(5, 7);
}

export function YearCompare({
    year,
    earlierYears = [],
    selectedYears = [],
    onChange,
    compares = [],
    compareLoading = false,
    months = [],
    fmtMoney,
    fmtQty,
}) {
    const choices = [...earlierYears].sort((a, b) => b - a);
    const byYear = new Map((compares || []).map((row) => [Number(row.year), row]));
    const blocked = selectedYears
        .map((item) => byYear.get(item))
        .filter((row) => row && row.classesApplied === false);
    const series = [
        { year, months, color: YEAR_COLORS[0] },
        ...selectedYears
            .map((item) => byYear.get(item))
            .filter((row) => row && row.classesApplied !== false)
            .map((row, index) => ({ ...row, color: YEAR_COLORS[(index + 1) % YEAR_COLORS.length] })),
    ];
    const monthMaps = series.map((item) => new Map((item.months || []).map((row) => [monthKey(row), row])));
    const compareRows = (months || []).filter((row) => {
        const key = monthKey(row);
        if (row.saved !== false || Number(row.orders) > 0) return true;
        return monthMaps.some((map) => Number(map.get(key)?.orders) > 0);
    });
    const linePoints = compareRows.map((row) => {
        const key = monthKey(row);
        return {
            key: row.month || key,
            name: MONTH_LABELS[Number(key) - 1] || key,
            values: monthMaps.map((map) => Number(map.get(key)?.orderTotal) || 0),
        };
    });
    const lineSeries = series.map((item) => ({ name: String(item.year), color: item.color }));
    const lineHasAmount = linePoints.some((point) => point.values.some((value) => value > 0));
    function choose(next) {
        onChange?.([...next].sort((a, b) => b - a));
    }
    if (!choices.length) {
        return <p className="cm-note">{year} is the only year in this module, so there is no other year to compare.</p>;
    }
    const selectedLabel = selectedYears.length ? selectedYears.join(", ") : "this year only";
    return (
        <div className="cm-figure-body">
            <p>
                The filters stay on. Check every year you want next to {year}. A later year is included the same way as an earlier one.
                Selling branch, month, item class, and document apply to every year in the chart.
            </p>
            <div className="cm-jumps" role="group" aria-label="Years to compare">
                {choices.map((item) => (
                    <button
                        key={item}
                        type="button"
                        aria-pressed={selectedYears.includes(item)}
                        className={selectedYears.includes(item) ? "is-active" : ""}
                        onClick={() => choose(selectedYears.includes(item) ? selectedYears.filter((value) => value !== item) : [...selectedYears, item])}
                    >
                        {item}
                    </button>
                ))}
                <button type="button" onClick={() => choose(choices)}>All other years</button>
                <button type="button" onClick={() => choose([])}>This year only</button>
            </div>
            {compareLoading ? <p className="cm-note">Loading {selectedLabel}…</p> : null}
            {blocked.map((row) => (
                <p key={row.year} className="cm-note">{row.year} is the sales-order file. It has no item class, so it stays off this chart while an item class is selected.</p>
            ))}
            {compareRows.length ? (
                <>
                    <p>
                        {series.map((item) => `${item.year} came to ${fmtMoney(item.orderTotal ?? (item.months || []).reduce((sum, row) => sum + (Number(row.orderTotal) || 0), 0))} across ${fmtQty(item.orders ?? (item.months || []).reduce((sum, row) => sum + (Number(row.orders) || 0), 0))} documents`).join(". ")}.
                    </p>
                    {lineHasAmount ? (
                        <>
                            <LineCompare
                                label={`Sales by month for ${series.map((item) => item.year).join(", ")}`}
                                points={linePoints}
                                series={lineSeries}
                                formatValue={fmtMoney}
                            />
                            <p className="cm-note">Each line is one year. A month is left out only when none of the selected years has sales. An unsaved month of {year} is drawn at zero. Point to a dot for the exact amount.</p>
                        </>
                    ) : <p className="cm-note">No sales amount to plot for these months.</p>}
                </>
            ) : <p className="cm-note">No saved months to compare yet.</p>}
        </div>
    );
}

export default function SelectionInsights({
    topic,
    onTopic,
    metrics = {},
    itemClasses = [],
    salespeople = [],
    creators = [],
    discount = null,
    compares = [],
    compareLoading = false,
    months = [],
    year,
    earlierYears = [],
    selectedYears = [],
    onChange,
    fmtMoney,
    fmtQty,
    onShowCredits,
}) {
    const discountAmount = Number(discount?.discountAmount) || 0;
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
                    <PairChart
                        label="Sales orders and credit memos by stored amount"
                        left={{ name: "Sales orders", value: metrics.salesTotal, tone: "cm-c-sales" }}
                        right={{ name: "Credit memos", value: metrics.creditTotal, tone: "cm-c-quiet" }}
                        formatValue={fmtMoney}
                    />
                    {Number(metrics.salesTotal) < 0 || Number(metrics.creditTotal) < 0 ? (
                        <p className="cm-note">Column height is the size of the stored amount. The number above the column is the stored amount.</p>
                    ) : null}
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
                    <p>Salesperson and created by are two columns on the Customer Product Report. Adding them counts the same invoices twice. The People page ranks both and lists the clients under each name. A sales-order year does not store either column.</p>
                    <p><strong>Salesperson</strong></p>
                    <RankList
                        rows={salespeople}
                        labelOf={(row) => row.name || row.salesperson}
                        detailOf={(row) => `${fmtMoney(row.orderTotal)} · ${fmtQty(row.customers)} clients`}
                    />
                    <p><strong>Created by</strong></p>
                    <RankList
                        rows={creators}
                        labelOf={(row) => row.name || row.salesperson}
                        detailOf={(row) => `${fmtMoney(row.orderTotal)} · ${fmtQty(row.customers)} clients`}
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
                <YearCompare
                    year={year}
                    earlierYears={earlierYears}
                    selectedYears={selectedYears}
                    onChange={onChange}
                    compares={compares}
                    compareLoading={compareLoading}
                    months={months}
                    fmtMoney={fmtMoney}
                    fmtQty={fmtQty}
                />
            ) : null}
        </div>
    );
}
