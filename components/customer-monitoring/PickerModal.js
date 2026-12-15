"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CloseIcon } from "@/components/customer-monitoring/FamilyMark";

export default function PickerModal({
    value,
    title,
    hint = "",
    open: openProp,
    onOpenChange,
    query,
    onQuery,
    onSelectAll,
    onClear,
    empty,
    multiple = true,
    children,
}) {
    const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
    const controlled = openProp !== undefined;
    const open = controlled ? openProp : uncontrolledOpen;
    const searchRef = useRef(null);
    const onOpenChangeRef = useRef(onOpenChange);

    function setOpen(next) {
        if (!controlled) setUncontrolledOpen(next);
        onOpenChange?.(next);
    }

    useEffect(() => {
        onOpenChangeRef.current = onOpenChange;
    });

    useEffect(() => {
        if (!open) return undefined;
        const frame = requestAnimationFrame(() => searchRef.current?.focus());
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        function onKey(event) {
            if (event.key !== "Escape") return;
            event.stopPropagation();
            if (!controlled) setUncontrolledOpen(false);
            onOpenChangeRef.current?.(false);
        }
        document.addEventListener("keydown", onKey);
        return () => {
            cancelAnimationFrame(frame);
            document.body.style.overflow = previousOverflow;
            document.removeEventListener("keydown", onKey);
        };
    }, [open, controlled]);

    const close = () => setOpen(false);

    const dialog = open ? (
                <div className="cm-modal-root cm-picker-root" onClick={close}>
                    <div
                        className="cm-modal cm-picker-modal"
                        role="dialog"
                        aria-modal="true"
                        aria-label={title || value}
                        onMouseDown={(event) => event.stopPropagation()}
                        onClick={(event) => event.stopPropagation()}
                    >
                        <header>
                            <div>
                                <strong>{title || value}</strong>
                                {hint ? <p>{hint}</p> : <p>{value}</p>}
                            </div>
                            <button type="button" className="cm-modal-close" onClick={close} aria-label="Close"><CloseIcon /></button>
                        </header>
                        {onQuery ? (
                            <label className="cm-menu-search">
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
                                    <path d="M16 16.5L20 20.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                                </svg>
                                <input
                                    ref={searchRef}
                                    type="search"
                                    value={query}
                                    placeholder="Search"
                                    onChange={(event) => onQuery(event.target.value)}
                                />
                            </label>
                        ) : null}
                        {multiple ? (
                            <div className="cm-menu-actions">
                                <button type="button" onClick={onSelectAll}>Select all</button>
                                <button type="button" className="is-muted" onClick={onClear}>Clear</button>
                            </div>
                        ) : null}
                        <div className="cm-menu-list" role="listbox">
                            {typeof children === "function" ? children(close) : children}
                            {empty ? <p className="cm-menu-empty">{empty}</p> : null}
                        </div>
                        {multiple ? (
                            <div className="cm-more-row">
                                <button type="button" className="cm-export" onClick={close}>Done</button>
                            </div>
                        ) : null}
                    </div>
                </div>
    ) : null;

    return (
        <div className={`cm-picker${open ? " is-open" : ""}`}>
            <button
                type="button"
                className={`cm-branch-btn${open ? " is-open" : ""}`}
                aria-expanded={open}
                aria-haspopup="dialog"
                onClick={() => setOpen(!open)}
            >
                <span className="cm-branch-label">{value}</span>
                <svg className="cm-chevron" viewBox="0 0 20 20" aria-hidden="true">
                    <path d="M5.5 7.75L10 12.25 14.5 7.75" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
            </button>
            {dialog && typeof document !== "undefined" ? createPortal(dialog, document.body) : null}
        </div>
    );
}
