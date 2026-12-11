"use client";

const BRANCH_TONES = ["cm-c-sales", "cm-c-house", "cm-c-repeat", "cm-c-once", "cm-c-quiet", "cm-c-sold"];

export function branchTone(index) {
    return BRANCH_TONES[index % BRANCH_TONES.length];
}

function shareText(share) {
    if (!(share > 0)) return "0%";
    if (share < 0.01) return "under 1%";
    return `${Math.round(share * 100)}%`;
}

function compactAmount(value) {
    const amount = Number(value) || 0;
    const sign = amount < 0 ? "-" : "";
    const abs = Math.abs(amount);
    if (abs >= 1000000) {
        const millions = abs / 1000000;
        const digits = millions >= 10 ? Math.round(millions) : Math.round(millions * 10) / 10;
        return `${sign}₱${digits}M`;
    }
    if (abs >= 1000) {
        const thousands = abs / 1000;
        const digits = thousands >= 10 ? Math.round(thousands) : Math.round(thousands * 10) / 10;
        return `${sign}₱${digits}k`;
    }
    return `${sign}₱${Math.round(abs)}`;
}

export function ChartLegend({ items }) {
    if (!items?.length) return null;
    return (
        <ul className="cm-chart-legend">
            {items.map((item) => (
                <li key={item.name}>
                    <i className={`cm-swatch ${item.tone}`} aria-hidden="true" />
                    {item.name}
                </li>
            ))}
        </ul>
    );
}

export function DonutChart({ label, slices }) {
    const rows = (slices || []).filter((slice) => Number.isFinite(Number(slice.value)));
    const drawn = rows.filter((slice) => Number(slice.value) > 0);
    const total = drawn.reduce((sum, slice) => sum + Number(slice.value), 0);
    if (!drawn.length || total <= 0) return null;
    const interactive = rows.some((slice) => slice.onSelect);
    const summary = `${label}. ${rows.map((slice) => {
        const share = total ? Number(slice.value) / total : 0;
        return `${slice.name} ${shareText(share)} ${slice.text || ""}`.trim();
    }).join(", ")}.`;
    let cursor = 25;

    return (
        <div className="cm-donut" role={interactive ? undefined : "img"} aria-label={interactive ? undefined : summary}>
            <svg viewBox="0 0 42 42" aria-hidden="true" focusable="false">
                {drawn.length === 1 ? (
                    <circle cx="21" cy="21" r="15.9155" fill="none" strokeWidth="5" className={`cm-slice ${drawn[0].tone}`} />
                ) : drawn.map((slice) => {
                    const pct = (Number(slice.value) / total) * 100;
                    const offset = cursor;
                    cursor -= pct;
                    return (
                        <circle
                            key={slice.key}
                            cx="21"
                            cy="21"
                            r="15.9155"
                            fill="none"
                            strokeWidth="5"
                            className={`cm-slice ${slice.tone}`}
                            strokeDasharray={`${pct} ${100 - pct}`}
                            strokeDashoffset={offset}
                        />
                    );
                })}
            </svg>
            <ul className="cm-donut-legend">
                {rows.map((slice) => {
                    const share = total ? Math.max(0, Number(slice.value)) / total : 0;
                    const body = (
                        <>
                            <i className={`cm-swatch ${slice.tone}`} aria-hidden="true" />
                            <span>
                                <strong>{slice.name}</strong>
                                <small>{shareText(share)} · {slice.text}</small>
                            </span>
                        </>
                    );
                    return (
                        <li key={slice.key}>
                            {slice.onSelect ? (
                                <button type="button" onClick={slice.onSelect}>{body}</button>
                            ) : <div>{body}</div>}
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}

export function HBarChart({
    label,
    rows,
    labelOf,
    amountOf,
    detailOf,
    keyOf,
    onSelect,
    clickable,
    selected,
    tone = "cm-c-sales",
    empty = "Nothing in this selection.",
}) {
    if (!rows?.length) return <p className="cm-note">{empty}</p>;
    const max = rows.reduce((highest, row) => Math.max(highest, Number(amountOf(row)) || 0), 0);
    return (
        <div className="cm-rank" aria-label={label}>
            {rows.map((row, index) => {
                const amount = Number(amountOf(row)) || 0;
                const width = !max || amount <= 0 ? 0 : Math.max(4, Math.round((amount / max) * 100));
                const canClick = Boolean(onSelect) && (!clickable || clickable(row));
                const className = `cm-rank-row${selected?.(row) ? " is-on" : ""}`;
                const body = (
                    <>
                        <span>{labelOf(row)}</span>
                        <span className="cm-bar" aria-hidden="true"><span className={tone} style={{ width: `${width}%` }} /></span>
                        <strong>{detailOf(row)}</strong>
                    </>
                );
                if (!canClick) return <div key={keyOf ? keyOf(row) : index} className={className}>{body}</div>;
                return (
                    <button key={keyOf ? keyOf(row) : index} type="button" className={className} onClick={() => onSelect(row)}>
                        {body}
                    </button>
                );
            })}
        </div>
    );
}

export function PairChart({ label, left, right, formatValue }) {
    const leftN = Number(left?.value) || 0;
    const rightN = Number(right?.value) || 0;
    const max = Math.max(Math.abs(leftN), Math.abs(rightN), 0);
    if (!left || !right || max <= 0) return null;
    const height = (value) => Math.round((Math.abs(value) / max) * 100);
    const summary = `${label}. ${left.name} ${formatValue(leftN)}. ${right.name} ${formatValue(rightN)}.`;
    return (
        <div className="cm-pair" role="img" aria-label={summary}>
            {[{ item: left, value: leftN }, { item: right, value: rightN }].map(({ item, value }) => (
                <div key={item.name} className="cm-pair-col">
                    <b>{formatValue(value)}</b>
                    <div className="cm-pair-plot">
                        <span className={item.tone} style={{ height: `${height(value)}%` }} />
                    </div>
                    <span>{item.name}</span>
                </div>
            ))}
        </div>
    );
}

export function StackChart({ label, rows, labelOf, detailOf, segments, scale = "amount" }) {
    const prepared = (rows || []).map((row) => {
        const parts = segments.map((segment) => ({
            ...segment,
            value: Math.max(0, Number(segment.valueOf(row)) || 0),
        }));
        const sum = parts.reduce((total, part) => total + part.value, 0);
        return { row, parts, sum };
    }).filter((item) => item.sum > 0);
    if (!prepared.length) return null;
    const max = scale === "share" ? 0 : prepared.reduce((highest, item) => Math.max(highest, item.sum), 0);
    const summary = `${label}. ${prepared.map((item) => `${labelOf(item.row)} ${detailOf(item.row)}`).join(". ")}.`;
    const legend = segments.filter((segment) => segment.name).map((segment) => ({ name: segment.name, tone: segment.tone }));
    return (
        <div role="img" aria-label={summary}>
            <ChartLegend items={legend} />
            <div className="cm-stack">
                {prepared.map((item, index) => {
                    const width = scale === "share" || !max ? 100 : Math.max(4, Math.round((item.sum / max) * 100));
                    return (
                        <div key={labelOf(item.row) || index} className="cm-stack-row">
                            <span>{labelOf(item.row)}</span>
                            <span className="cm-stack-track" aria-hidden="true">
                                <span className="cm-stack-bar" style={{ width: `${width}%` }}>
                                    {item.parts.filter((part) => part.value > 0).map((part) => (
                                        <i key={part.key} className={part.tone} style={{ width: `${(part.value / item.sum) * 100}%` }} />
                                    ))}
                                </span>
                            </span>
                            <strong>{detailOf(item.row)}</strong>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}

export function GroupChart({ label, rows, labelOf, detailOf, series }) {
    if (!rows?.length) return null;
    const max = rows.reduce((highest, row) => series.reduce((inner, item) => Math.max(inner, Number(item.valueOf(row)) || 0), highest), 0);
    if (max <= 0) return null;
    const summary = `${label}. ${rows.map((row) => `${labelOf(row)} ${detailOf(row)}`).join(". ")}.`;
    return (
        <div role="img" aria-label={summary}>
            <ChartLegend items={series.map((item) => ({ name: item.name, tone: item.tone }))} />
            <div className="cm-group">
                {rows.map((row, index) => (
                    <div key={labelOf(row) || index} className="cm-group-row">
                        <strong>{labelOf(row)}</strong>
                        <div className="cm-group-bars" aria-hidden="true">
                            {series.map((item) => {
                                const amount = Number(item.valueOf(row)) || 0;
                                const width = amount > 0 ? Math.max(4, Math.round((amount / max) * 100)) : 0;
                                return (
                                    <span key={item.key} className="cm-bar">
                                        <span className={item.tone} style={{ width: `${width}%` }} />
                                    </span>
                                );
                            })}
                        </div>
                        <span>{detailOf(row)}</span>
                    </div>
                ))}
            </div>
        </div>
    );
}

export function LineCompare({ label, points, series, formatValue }) {
    const rows = points || [];
    const lines = series || [];
    if (!rows.length || !lines.length) return null;
    const max = rows.reduce((highest, point) => {
        const local = (point.values || []).reduce((peak, value) => Math.max(peak, Number(value) || 0), 0);
        return Math.max(highest, local);
    }, 0);
    if (max <= 0) return null;
    const width = 640;
    const height = 220;
    const padL = 64;
    const padR = 12;
    const padT = 18;
    const padB = 28;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const xAt = (index) => padL + (rows.length === 1 ? plotW / 2 : (index / (rows.length - 1)) * plotW);
    const yAt = (value) => padT + (1 - (Number(value) || 0) / max) * plotH;
    const pathOf = (seriesIndex) => rows.map((point, index) => {
        const value = point.values?.[seriesIndex];
        return `${index ? "L" : "M"} ${xAt(index).toFixed(1)} ${yAt(value).toFixed(1)}`;
    }).join(" ");
    const ticks = [max, max / 2, 0];
    const summary = `${label}. ${rows.map((point) => `${point.name}: ${lines.map((item, index) => `${item.name} ${formatValue(point.values?.[index])}`).join(", ")}`).join(". ")}.`;

    return (
        <div className="cm-line">
            <ul className="cm-chart-legend">
                {lines.map((item) => (
                    <li key={item.name}>
                        <i className="cm-swatch" style={{ background: item.color }} aria-hidden="true" />
                        {item.name}
                    </li>
                ))}
            </ul>
            <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={summary}>
                {ticks.map((tick) => {
                    const y = yAt(tick);
                    return (
                        <g key={tick}>
                            <line className="cm-line-grid" x1={padL} y1={y} x2={width - padR} y2={y} />
                            <text className="cm-line-tick" x={padL - 8} y={y + 4} textAnchor="end">
                                <title>{formatValue(tick)}</title>
                                {compactAmount(tick)}
                            </text>
                        </g>
                    );
                })}
                {[...lines.keys()].reverse().map((seriesIndex) => (
                    <path key={lines[seriesIndex].name} className="cm-line-series" d={pathOf(seriesIndex)} style={{ stroke: lines[seriesIndex].color }} />
                ))}
                {rows.map((point, index) => (
                    <g key={point.key}>
                        {[...lines.keys()].reverse().map((seriesIndex) => (
                            <circle key={lines[seriesIndex].name} className="cm-line-dot" cx={xAt(index)} cy={yAt(point.values?.[seriesIndex])} r="3.5" style={{ fill: lines[seriesIndex].color }}>
                                <title>{`${point.name}, ${lines[seriesIndex].name}: ${formatValue(point.values?.[seriesIndex])}`}</title>
                            </circle>
                        ))}
                        <text className="cm-line-tick" x={xAt(index)} y={height - 8} textAnchor="middle">{point.name}</text>
                    </g>
                ))}
            </svg>
        </div>
    );
}
