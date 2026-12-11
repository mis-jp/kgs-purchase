"use client";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const YEAR_COLORS = ["#3157d5", "#8eaaef", "#e0a106", "#3d9b72", "#d4654a", "#8b6bb8"];

function monthName(key) {
    const month = Number(String(key || "").slice(5, 7));
    return MONTHS[month - 1] || "—";
}

function shareText(share) {
    if (!(share > 0)) return "0%";
    if (share < 0.01) return "under 1%";
    return `${Math.round(share * 100)}%`;
}

function paceTone(pace) {
    const word = String(pace || "").toLowerCase();
    if (word.startsWith("rising")) return "is-good";
    if (word.startsWith("slow")) return "is-warn";
    return "";
}

function changeOf(current, prior) {
    const now = Number(current) || 0;
    const then = Number(prior) || 0;
    if (!(then > 0)) return null;
    return (now - then) / then;
}

function changeText(delta) {
    if (delta == null) return "";
    const pct = Math.round(Math.abs(delta) * 100);
    if (pct === 0) return "Level with that year";
    return delta > 0 ? `${pct}% higher` : `${pct}% lower`;
}

function ShareBar({ label, parts, fmtMoney }) {
    const rows = (parts || []).filter((part) => Number(part.amount) > 0);
    const total = rows.reduce((sum, part) => sum + Number(part.amount), 0);
    if (!rows.length || total <= 0) return null;
    return (
        <div className="cm-share">
            {label ? <span>{label}</span> : null}
            <div className="cm-share-track" aria-hidden="true">
                {rows.map((part) => (
                    <i key={part.key} className={part.tone} style={{ width: `${(Number(part.amount) / total) * 100}%` }} />
                ))}
            </div>
            <ul>
                {parts.map((part) => {
                    const amount = Number(part.amount) || 0;
                    return (
                        <li key={part.key}>
                            <i className={part.tone} aria-hidden="true" />
                            <span>{part.name}</span>
                            <strong>{shareText(total ? Math.max(0, amount) / total : 0)} · {fmtMoney(amount)}</strong>
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}

function RankBars({ label, rows, onSelect, selected, empty }) {
    if (!rows?.length) return <p className="cm-note">{empty}</p>;
    const max = rows.reduce((highest, row) => Math.max(highest, Number(row.amount) || 0), 0);
    return (
        <div className="cm-rank" aria-label={label}>
            {rows.map((row, index) => {
                const amount = Number(row.amount) || 0;
                const width = !max || amount <= 0 ? 0 : Math.max(4, Math.round((amount / max) * 100));
                const className = `cm-rank-row${selected?.(row) ? " is-on" : ""}`;
                const body = (
                    <>
                        <span><b className="cm-rank-no">{index + 1}</b>{row.name}</span>
                        <span className="cm-bar" aria-hidden="true"><span className={row.tone || "cm-c-sales"} style={{ width: `${width}%` }} /></span>
                        <strong>{row.detail}</strong>
                    </>
                );
                if (!onSelect) return <div key={row.key} className={className}>{body}</div>;
                return (
                    <button key={row.key} type="button" className={className} onClick={() => onSelect(row)}>
                        {body}
                    </button>
                );
            })}
        </div>
    );
}

export default function SummaryBoard({
    year,
    book,
    months = [],
    itemClasses = [],
    salespeople = [],
    machines = null,
    linesReady = false,
    linesFailed = false,
    compares = [],
    compareLoading = false,
    earlierYears = [],
    selectedYears = [],
    onYears,
    fmtMoney,
    fmtQty,
    branchName,
    selectedBranches = [],
    selectedMonths = [],
    onSelectBranch,
    onSelectMonth,
    onOpenCustomer,
    onOpenSalesperson,
    onSelectClass,
}) {
    if (!book) return null;
    const monthRows = Array.isArray(months) ? months : [];
    const maxMonth = monthRows.reduce((highest, row) => Math.max(highest, Number(row.orderTotal) || 0), 0);
    const usableCompares = (compares || []).filter((row) => row && row.classesApplied !== false);
    const blockedYears = (compares || []).filter((row) => row && row.classesApplied === false);
    const nearest = [...selectedYears].sort((a, b) => b - a).map((item) => usableCompares.find((row) => Number(row.year) === item)).find(Boolean) || null;
    const yearDelta = nearest ? changeOf(book.completedSales, nearest.orderTotal) : null;
    const customers = Number(book.outsideCustomers) || 0;
    const followShare = customers ? (Number(book.quietCustomers) || 0) / customers : 0;
    const repeatShare = book.outsideSales ? (Number(book.repeatSales) || 0) / book.outsideSales : 0;
    const machineCount = Number(machines?.metrics?.machines) || 0;
    const machinesSold = Number(machines?.metrics?.sold) || 0;
    const machineShare = machineCount ? machinesSold / machineCount : 0;
    const followTone = !customers ? "" : followShare >= 0.4 ? "is-bad" : followShare >= 0.25 ? "is-warn" : "is-good";
    const yearTone = yearDelta == null ? "" : yearDelta >= 0 ? "is-good" : yearDelta <= -0.15 ? "is-warn" : "";

    const yearSeries = [
        { year, months: monthRows, color: YEAR_COLORS[0] },
        ...[...selectedYears].sort((a, b) => b - a).map((item, index) => {
            const row = usableCompares.find((entry) => Number(entry.year) === item);
            return row ? { ...row, color: YEAR_COLORS[(index + 1) % YEAR_COLORS.length] } : null;
        }).filter(Boolean),
    ];
    const yearMaps = yearSeries.map((item) => new Map((item.months || []).map((row) => [String(row.month || "").slice(5, 7), row])));
    const compareRows = monthRows.filter((row) => {
        const key = String(row.month || "").slice(5, 7);
        if (row.saved !== false || Number(row.orders) > 0) return true;
        return yearMaps.some((map) => Number(map.get(key)?.orders) > 0);
    });
    const maxCompare = compareRows.reduce((highest, row) => {
        const key = String(row.month || "").slice(5, 7);
        return yearMaps.reduce((peak, map) => Math.max(peak, Number(map.get(key)?.orderTotal) || 0), highest);
    }, 0);

    const branchSeries = [
        { year, branches: book.branches || [], color: YEAR_COLORS[0] },
        ...[...selectedYears].sort((a, b) => b - a).map((item, index) => {
            const row = usableCompares.find((entry) => Number(entry.year) === item);
            return row ? { year: row.year, branches: row.branches || [], color: YEAR_COLORS[(index + 1) % YEAR_COLORS.length] } : null;
        }).filter(Boolean),
    ];
    const branchLookups = branchSeries.map((item) => new Map((item.branches || []).map((row) => [row.branchId, row])));
    const branchIds = [];
    for (const row of book.branches || []) {
        if (branchIds.length >= 6) break;
        branchIds.push(row.branchId);
    }
    for (const series of branchSeries.slice(1)) {
        const lead = series.branches?.[0]?.branchId;
        if (lead && !branchIds.includes(lead) && branchIds.length < 8) branchIds.push(lead);
    }
    const maxBranch = branchIds.reduce((highest, id) => branchLookups.reduce((peak, map) => Math.max(peak, Number(map.get(id)?.orderTotal) || 0), highest), 0);

    const branchRows = (book.branches || []).slice(0, 8).map((row, index) => ({
        key: row.branchId,
        id: row.branchId,
        name: branchName(row.branchId),
        amount: row.orderTotal,
        detail: `${shareText(row.share)} · ${fmtMoney(row.orderTotal)}`,
        tone: ["cm-c-sales", "cm-c-house", "cm-c-repeat", "cm-c-once", "cm-c-quiet", "cm-c-sold"][index % 6],
    }));
    const customerRows = (book.topCustomers || []).slice(0, 6).map((row) => ({
        key: row.customerId,
        id: row.customerId,
        name: row.customerName || row.customerId,
        amount: row.orderTotal,
        detail: `${book.outsideSales ? shareText((Number(row.orderTotal) || 0) / book.outsideSales) : "0%"} · ${fmtMoney(row.orderTotal)}`,
    }));
    const peopleRows = (salespeople || []).slice(0, 6).map((row) => ({
        key: row.name,
        name: row.name,
        amount: row.orderTotal,
        detail: `${fmtMoney(row.orderTotal)} · ${fmtQty(row.customers)} clients`,
    }));
    const classTotal = (itemClasses || []).reduce((sum, row) => sum + (Number(row.orderTotal) || 0), 0);
    const classRows = (itemClasses || []).slice(0, 6).map((row) => ({
        key: row.itemClass,
        id: row.itemClass,
        name: row.itemClass,
        amount: row.orderTotal,
        detail: `${classTotal ? shareText(row.orderTotal / classTotal) : ""} · ${fmtMoney(row.orderTotal)}`.replace(/^ · /, ""),
    }));

    function chooseYears(next) {
        onYears?.([...next].sort((a, b) => b - a));
    }

    return (
        <section className="cm-picture" aria-label="Picture of this selection">
            <div className="cm-widgets">
                <div className={`cm-widget ${paceTone(book.pace)}`}>
                    <span>Pace</span>
                    <strong>{book.pace || "—"}</strong>
                    <small>{book.paceChart ? `${book.paceChart.lateLabel} ${fmtMoney(book.paceChart.late)} · ${book.paceChart.earlyLabel} ${fmtMoney(book.paceChart.early)}` : "Needs more than one month"}</small>
                    {book.paceChart ? (
                        <div className="cm-widget-pair" aria-hidden="true">
                            <i style={{ width: `${Math.round((book.paceChart.early / Math.max(book.paceChart.early, book.paceChart.late, 1)) * 100)}%` }} />
                            <i style={{ width: `${Math.round((book.paceChart.late / Math.max(book.paceChart.early, book.paceChart.late, 1)) * 100)}%` }} />
                        </div>
                    ) : null}
                </div>
                <div className={`cm-widget ${yearTone}`}>
                    <span>Against {nearest ? nearest.year : "last year"}</span>
                    <strong>{nearest ? changeText(yearDelta) : (compareLoading ? "…" : "—")}</strong>
                    <small>
                        {nearest
                            ? `${fmtMoney(book.completedSales)} this year · ${fmtMoney(nearest.orderTotal)} then`
                            : compareLoading
                                ? "Loading the earlier year"
                                : earlierYears.length
                                    ? "Pick an earlier year in the chart"
                                    : "No earlier year is saved"}
                    </small>
                </div>
                <div className={`cm-widget ${followTone}`}>
                    <span>Follow-up</span>
                    <strong>{fmtQty(book.quietCustomers)}</strong>
                    <small>{customers ? `${shareText(followShare)} of ${fmtQty(customers)} customers` : "No customers in this selection"}</small>
                    <span className="cm-meter"><i style={{ width: `${Math.round(followShare * 100)}%` }} /></span>
                </div>
                <div className={`cm-widget ${repeatShare >= 0.5 ? "is-good" : ""}`}>
                    <span>Repeat buyers</span>
                    <strong>{book.outsideSales ? shareText(repeatShare) : "—"}</strong>
                    <small>{fmtQty(book.repeatCustomers)} came back · {fmtQty(book.oneTimeCustomers)} ordered once</small>
                    <span className="cm-meter"><i style={{ width: `${Math.round(repeatShare * 100)}%` }} /></span>
                </div>
                <div className="cm-widget">
                    <span>Machines sold</span>
                    <strong>{linesFailed ? "—" : linesReady ? `${fmtQty(machinesSold)} of ${fmtQty(machineCount)}` : "…"}</strong>
                    <small>{linesFailed ? "Machine sales did not load" : linesReady ? `${fmtQty(Number(machines?.metrics?.unsold) || 0)} have no sale` : "Loading machine sales"}</small>
                    {linesReady && !linesFailed ? <span className="cm-meter"><i style={{ width: `${Math.round(machineShare * 100)}%` }} /></span> : null}
                </div>
            </div>

            <article className="cm-panel">
                <header>
                    <h3>Completed sales {fmtMoney(book.completedSales)}</h3>
                    <p>Customer sales and our companies are the two parts of this total. The selling-branch ranking splits the same money by who wrote the invoice. It is not added again.</p>
                </header>
                <ShareBar
                    label="Where the money is billed"
                    fmtMoney={fmtMoney}
                    parts={[
                        { key: "customers", name: "Customer sales", amount: book.outsideSales, tone: "cm-c-sales" },
                        { key: "house", name: "Our companies", amount: book.houseSales, tone: "cm-c-house" },
                    ]}
                />
                <ShareBar
                    label="Customer sales only"
                    fmtMoney={fmtMoney}
                    parts={[
                        { key: "repeat", name: "Repeat buyers", amount: book.repeatSales, tone: "cm-c-repeat" },
                        { key: "once", name: "One-time", amount: book.oneTimeSales, tone: "cm-c-once" },
                    ]}
                />
            </article>

            <div className="cm-picture-grid">
                <article className="cm-panel">
                    <header>
                        <h3>Months in {year}</h3>
                        <p>{book.bestMonth ? `${monthName(book.bestMonth.month)} is the strongest.` : "No month has sales."} Open a month to keep only that month.</p>
                    </header>
                    <div className="cm-month-chart" aria-label={`Sales by month in ${year}`}>
                        {monthRows.map((row) => {
                            const id = String(row.month || "").slice(5, 7);
                            const missing = row.saved === false;
                            const best = !missing && book.bestMonth && row.month === book.bestMonth.month;
                            const height = !missing && maxMonth ? Math.round(((Number(row.orderTotal) || 0) / maxMonth) * 100) : 0;
                            const className = ["cm-month-col", missing ? "is-missing" : "", best ? "is-best" : "", selectedMonths.includes(id) ? "is-on" : ""].filter(Boolean).join(" ");
                            return (
                                <button key={row.month} type="button" className={className} title={missing ? `${monthName(row.month)}: not saved` : `${monthName(row.month)}: ${fmtMoney(row.orderTotal)}`} onClick={() => onSelectMonth?.(id)}>
                                    <div className="cm-month-plot"><span style={{ height: `${height}%` }} /></div>
                                    <b>{monthName(row.month)}</b>
                                </button>
                            );
                        })}
                    </div>
                </article>

                <article className="cm-panel">
                    <header>
                        <h3>Years</h3>
                        <p>Each bar is completed sales for that month. The filters at the top stay on for every year.</p>
                    </header>
                    {earlierYears.length ? (
                        <div className="cm-jumps" role="group" aria-label="Earlier years">
                            {earlierYears.map((item) => (
                                <button
                                    key={item}
                                    type="button"
                                    aria-pressed={selectedYears.includes(item)}
                                    className={selectedYears.includes(item) ? "is-active" : ""}
                                    onClick={() => chooseYears(selectedYears.includes(item) ? selectedYears.filter((value) => value !== item) : [...selectedYears, item])}
                                >
                                    {item}
                                </button>
                            ))}
                        </div>
                    ) : <p className="cm-note">{year} is the first year, so there is no earlier year beside it.</p>}
                    {compareLoading ? <p className="cm-note">Loading {selectedYears.join(", ") || "the earlier year"}…</p> : null}
                    {blockedYears.map((row) => (
                        <p key={row.year} className="cm-note">{row.year} is the sales-order file. It has no item class, so it stays off this chart while an item class is selected.</p>
                    ))}
                    {compareRows.length && selectedYears.length ? (
                        <>
                            <div className="cm-compare" aria-label={`Completed sales in ${yearSeries.map((item) => item.year).join(" and ")}`}>
                                {compareRows.map((row) => {
                                    const key = String(row.month || "").slice(5, 7);
                                    return (
                                        <div key={row.month} className="cm-compare-col" title={yearSeries.map((item) => `${item.year}: ${fmtMoney(yearMaps[yearSeries.indexOf(item)].get(key)?.orderTotal)}`).join(" · ")}>
                                            <div className="cm-compare-plot">
                                                {yearSeries.map((item) => {
                                                    const match = yearMaps[yearSeries.indexOf(item)].get(key);
                                                    const height = maxCompare ? Math.round(((Number(match?.orderTotal) || 0) / maxCompare) * 100) : 0;
                                                    return <span key={item.year} style={{ height: `${height}%`, background: item.color }} />;
                                                })}
                                            </div>
                                            <b>{monthName(row.month)}</b>
                                        </div>
                                    );
                                })}
                            </div>
                            <div className="cm-compare-legend">
                                {yearSeries.map((item) => (
                                    <span key={item.year}><i className="cm-compare-swatch" style={{ background: item.color }} />{item.year} · {fmtMoney(item.year === year ? book.completedSales : item.orderTotal)}</span>
                                ))}
                            </div>
                        </>
                    ) : null}
                </article>

                <article className="cm-panel">
                    <header>
                        <h3>Selling branches in {year}</h3>
                        <p>Ranked by completed sales. A longer bar is a larger share of the same total above. Open a branch to keep only that branch.</p>
                    </header>
                    <RankBars
                        label={`Selling branch ranking for ${year}`}
                        rows={branchRows}
                        empty="No selling branch in this selection."
                        selected={(row) => selectedBranches.includes(row.id)}
                        onSelect={(row) => onSelectBranch?.(row.id)}
                    />
                </article>

                <article className="cm-panel">
                    <header>
                        <h3>Branches by year</h3>
                        <p>The same selling branches, one bar per year. The top bar is {year}.</p>
                    </header>
                    {!earlierYears.length ? <p className="cm-note">No earlier year to rank beside {year}.</p> : null}
                    {earlierYears.length && !selectedYears.length ? <p className="cm-note">Turn on an earlier year in the Years chart to put it beside {year}.</p> : null}
                    {earlierYears.length && compareLoading && !nearest ? <p className="cm-note">Loading branch rankings…</p> : null}
                    {branchIds.length && branchSeries.length > 1 ? (
                        <div className="cm-branch-years" aria-label="Selling branches compared by year">
                            {branchIds.map((id) => {
                                const current = branchLookups[0].get(id);
                                const prior = branchSeries.length === 2 ? branchLookups[1].get(id) : null;
                                const delta = prior ? changeOf(current?.orderTotal, prior.orderTotal) : null;
                                return (
                                    <button key={id} type="button" className={`cm-branch-year${selectedBranches.includes(id) ? " is-on" : ""}`} onClick={() => onSelectBranch?.(id)}>
                                        <span>{branchName(id)}</span>
                                        <span className="cm-branch-year-bars" aria-hidden="true">
                                            {branchSeries.map((item, index) => {
                                                const amount = Number(branchLookups[index].get(id)?.orderTotal) || 0;
                                                const width = maxBranch && amount > 0 ? Math.max(4, Math.round((amount / maxBranch) * 100)) : 0;
                                                return <i key={item.year} style={{ width: `${width}%`, background: item.color }} />;
                                            })}
                                        </span>
                                        <strong>{fmtMoney(current?.orderTotal)} this year{delta != null ? ` · ${changeText(delta)}` : ""}</strong>
                                    </button>
                                );
                            })}
                            <div className="cm-compare-legend">
                                {branchSeries.map((item) => (
                                    <span key={item.year}><i className="cm-compare-swatch" style={{ background: item.color }} />{item.year}</span>
                                ))}
                            </div>
                        </div>
                    ) : null}
                </article>

                <article className="cm-panel">
                    <header>
                        <h3>Largest customers</h3>
                        <p>Share of customer sales. Our companies are not in this ranking. Open a name for that account.</p>
                    </header>
                    <RankBars
                        label="Largest customers"
                        rows={customerRows}
                        empty="No customers in this selection."
                        onSelect={(row) => onOpenCustomer?.(row.id)}
                    />
                </article>

                {peopleRows.length ? (
                    <article className="cm-panel">
                        <header>
                            <h3>Salespeople</h3>
                            <p>Ranked by the salesperson column. Open the list for every name and their clients.</p>
                        </header>
                        <RankBars
                            label="Salesperson ranking"
                            rows={peopleRows}
                            empty="No salesperson on these invoices."
                            onSelect={() => onOpenSalesperson?.()}
                        />
                    </article>
                ) : null}

                {classRows.length ? (
                    <article className="cm-panel">
                        <header>
                            <h3>Item classes</h3>
                            <p>The largest classes in this selection. Open a class to keep only that class.</p>
                        </header>
                        <RankBars
                            label="Item class ranking"
                            rows={classRows}
                            empty="No item class in this selection."
                            onSelect={(row) => onSelectClass?.(row.id)}
                        />
                    </article>
                ) : null}
            </div>
        </section>
    );
}
