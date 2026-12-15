"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CheckIcon, ChevronIcon, CloseIcon, FamilyMark, GapIcon, OpenCustomerIcon } from "@/components/customer-monitoring/FamilyMark";

const PAGE = 12;

export function MachineFocus({ focused, title, family, fmtMoney, fmtQty, onClose, onOpen }) {
    const dialogRef = useRef(null);
    const queryRef = useRef("");
    const onCloseRef = useRef(onClose);
    const [query, setQuery] = useState("");
    queryRef.current = query;
    onCloseRef.current = onClose;
    const bought = useMemo(
        () => focused.bought.filter((row) => !family || row.family === family),
        [focused, family]
    );
    const missing = useMemo(
        () => focused.missingByFamily.filter((group) => !family || group.family === family),
        [focused, family]
    );
    const needle = query.trim().toLowerCase();
    const visible = useMemo(() => {
        if (!needle) return missing.map((group) => ({ group, startOpen: false }));
        const next = [];
        for (const group of missing) {
            if (group.family.toLowerCase().includes(needle)) {
                next.push({ group, startOpen: true });
                continue;
            }
            const machines = group.machines.filter((row) => (
                `${row.name || ""} ${row.inventoryId || ""}`.toLowerCase().includes(needle)
            ));
            if (machines.length) next.push({ group: { ...group, machines }, startOpen: true });
        }
        return next;
    }, [missing, needle]);
    const missingCount = visible.reduce((sum, item) => sum + item.group.machines.length, 0);
    const showId = focused.customerId && focused.customerId !== title;

    useEffect(() => {
        const previous = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        dialogRef.current?.focus();
        function onKey(event) {
            if (event.key !== "Escape") return;
            if (queryRef.current) {
                setQuery("");
                return;
            }
            onCloseRef.current();
        }
        document.addEventListener("keydown", onKey);
        return () => {
            document.body.style.overflow = previous;
            document.removeEventListener("keydown", onKey);
        };
    }, []);

    return (
        <div className="cm-modal-root" onClick={onClose}>
            <div
                ref={dialogRef}
                className="cm-modal cm-machine-focus"
                role="dialog"
                aria-modal="true"
                aria-label="Machines this client bought"
                tabIndex={-1}
                onClick={(event) => event.stopPropagation()}
            >
                <header>
                    <div>
                        <strong>{title}</strong>
                        {showId ? <p>{focused.customerId}</p> : null}
                    </div>
                    <div className="cm-modal-actions">
                        <button type="button" className="cm-open-customer" onClick={onOpen}>
                            <OpenCustomerIcon />
                            Open customer
                        </button>
                        <button type="button" className="cm-modal-close" onClick={onClose} aria-label="Close">
                            <CloseIcon />
                        </button>
                    </div>
                </header>
                <div className="cm-focus-head">
                    <span className="cm-focus-kicker is-bought"><CheckIcon /></span>
                    <h3>Bought</h3>
                    <span className="cm-focus-count">{fmtQty(bought.length)}</span>
                </div>
                {bought.length === 0 ? (
                    <p className="cm-note">No machine from this list was bought.</p>
                ) : (
                    <ul className="cm-bought-list">
                        {bought.map((row) => (
                            <li key={row.inventoryId}>
                                <FamilyMark family={row.family} />
                                <div className="cm-bought-copy">
                                    <b>{row.name || row.inventoryId}</b>
                                    <span className="cm-bought-meta">
                                        <span className={`cm-pill ${row.family === "Not on the machine list" ? "is-idle" : "is-family"}`}>{row.family}</span>
                                        <span className="cm-bought-qty">Qty {fmtQty(row.qty)}</span>
                                    </span>
                                </div>
                                <b className="cm-bought-amount">{fmtMoney(row.amount)}</b>
                            </li>
                        ))}
                    </ul>
                )}
                <div className="cm-focus-head">
                    <span className="cm-focus-kicker is-open"><GapIcon /></span>
                    <h3>Not bought</h3>
                    <span className="cm-focus-count">{fmtQty(missingCount)}</span>
                </div>
                {missing.length === 0 ? (
                    <p className="cm-note">Every machine in this list was bought.</p>
                ) : (
                    <>
                        <label className="cm-focus-search">
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                                <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
                                <path d="M16 16.5L20 20.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                            </svg>
                            <input
                                type="search"
                                value={query}
                                placeholder="Find a family or model"
                                onChange={(event) => setQuery(event.target.value)}
                            />
                        </label>
                        {visible.length === 0 ? (
                            <p className="cm-note">No family or model matches that search.</p>
                        ) : (
                            <div className="cm-family-list">
                                {visible.map(({ group, startOpen }) => (
                                    <FamilyCard key={`${group.family}:${startOpen ? "open" : "shut"}`} group={group} fmtQty={fmtQty} startOpen={startOpen} />
                                ))}
                            </div>
                        )}
                    </>
                )}
            </div>
        </div>
    );
}

function FamilyCard({ group, fmtQty, startOpen }) {
    const [open, setOpen] = useState(startOpen);
    const [limit, setLimit] = useState(PAGE);
    const extra = Math.max(0, group.machines.length - limit);

    return (
        <details className="cm-family-card" open={open}>
            <summary onClick={(event) => {
                event.preventDefault();
                setOpen((value) => !value);
            }}>
                <FamilyMark family={group.family} />
                <span className="cm-family-name">{group.family}</span>
                <span className="cm-family-count">{fmtQty(group.machines.length)}</span>
                <ChevronIcon />
            </summary>
            {open ? (
                <>
                    <ul className="cm-family-models">
                        {group.machines.slice(0, limit).map((row) => (
                            <li key={row.inventoryId}>{row.name || row.inventoryId}</li>
                        ))}
                    </ul>
                    {extra > 0 ? (
                        <button type="button" className="cm-family-more" onClick={() => setLimit((value) => value + PAGE)}>
                            Show {fmtQty(Math.min(PAGE, extra))} more
                        </button>
                    ) : null}
                </>
            ) : null}
        </details>
    );
}
