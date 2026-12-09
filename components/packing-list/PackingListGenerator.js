"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchWithAuth } from "@/lib/api-client";
import { packingLineKey, packingTotals } from "@/lib/packing-list";
import PoPickList from "./PoPickList";
import PackingListTable from "./PackingListTable";
import SavedPackingLists from "./SavedPackingLists";

const MANUAL_STORAGE_KEY = "po_packing_manual_qty";
const TRUCKING_FEE_STORAGE_KEY = "po_packing_trucking_fee";
const PAGE_SIZE = 50;
const SELECT_PAGE_SIZE = 100;
const LINES_CHUNK = 50;
const MAX_SELECTED = 200;

function localDate(d) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function readManual() {
    if (typeof window === "undefined") return {};
    try {
        const parsed = JSON.parse(localStorage.getItem(MANUAL_STORAGE_KEY) || "{}");
        return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
        return {};
    }
}

function writeManual(map) {
    try {
        localStorage.setItem(MANUAL_STORAGE_KEY, JSON.stringify(map));
    } catch {
        /* storage full or blocked: manual qty stays for this visit only */
    }
}

function readTruckingFee() {
    if (typeof window === "undefined") return "";
    try {
        return localStorage.getItem(TRUCKING_FEE_STORAGE_KEY) || "";
    } catch {
        return "";
    }
}

async function readJson(res) {
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.message || "Could not load the packing list. Please try again.");
    return data;
}

function uniqueOrders(list) {
    const seen = new Set();
    const out = [];
    for (const order of list || []) {
        const orderNbr = String(order?.orderNbr || "").trim();
        if (!orderNbr || seen.has(orderNbr)) continue;
        seen.add(orderNbr);
        out.push({ ...order, orderNbr });
    }
    return out;
}

function ordersUrl(query, page, pageSize = PAGE_SIZE) {
    const sp = new URLSearchParams({
        mode: "orders",
        branch: query.branch,
        status: query.status,
        page: String(page),
        pageSize: String(pageSize),
    });
    if (query.startDate) sp.set("startDate", query.startDate);
    if (query.endDate) sp.set("endDate", query.endDate);
    if (query.search) sp.set("search", query.search);
    return `/api/po/packing-list?${sp.toString()}`;
}

export default function PackingListGenerator({ branchOptions = [], allowAllBranches = false, defaultBranch = "" }) {
    const [branchPick, setBranchPick] = useState(defaultBranch || "");
    const [status, setStatus] = useState("active");
    const [startDate, setStartDate] = useState(() => localDate(new Date(new Date().getFullYear(), 0, 1)));
    const [endDate, setEndDate] = useState(() => localDate(new Date()));
    const [search, setSearch] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [reloadTick, setReloadTick] = useState(0);

    const [ordersResult, setOrdersResult] = useState({ key: "", orders: [], page: 1, hasMore: false, totalCount: 0, error: "" });
    const [loadingMore, setLoadingMore] = useState(false);
    const loadingMoreRef = useRef(false);

    const [selected, setSelected] = useState([]);
    const [linesCache, setLinesCache] = useState({});
    const [linesError, setLinesError] = useState({ key: "", message: "" });
    const [linesTick, setLinesTick] = useState(0);
    const [inventoryLastSync, setInventoryLastSync] = useState(null);

    const [manual, setManual] = useState(readManual);
    const [truckingFee, setTruckingFee] = useState(readTruckingFee);
    const [selectAllOn, setSelectAllOn] = useState(false);
    const selectAllRef = useRef(false);
    const selectToken = useRef(0);

    const changeTruckingFee = (value) => {
        setTruckingFee(value);
        try {
            if (String(value).trim() === "") localStorage.removeItem(TRUCKING_FEE_STORAGE_KEY);
            else localStorage.setItem(TRUCKING_FEE_STORAGE_KEY, value);
        } catch {
            /* storage blocked: fee stays for this visit only */
        }
    };

    const branch = useMemo(() => {
        if (allowAllBranches) return branchPick;
        if (branchOptions.some((b) => b.id === branchPick)) return branchPick;
        return branchOptions[0]?.id || "";
    }, [allowAllBranches, branchOptions, branchPick]);

    useEffect(() => {
        const t = setTimeout(() => setDebouncedSearch(search.trim()), 300);
        return () => clearTimeout(t);
    }, [search]);

    const query = useMemo(
        () => ({ branch, status, startDate, endDate, search: debouncedSearch }),
        [branch, status, startDate, endDate, debouncedSearch]
    );
    const ordersKey = `${JSON.stringify(query)}#${reloadTick}`;

    useEffect(() => {
        if (!query.branch) return undefined;
        const controller = new AbortController();
        fetchWithAuth(ordersUrl(query, 1), { signal: controller.signal })
            .then(readJson)
            .then((data) => {
                const orders = uniqueOrders(data.orders);
                setOrdersResult({
                    key: ordersKey,
                    orders,
                    page: 1,
                    hasMore: Boolean(data.hasMore),
                    totalCount: data.totalCount ?? orders.length,
                    error: "",
                });
            })
            .catch((err) => {
                if (controller.signal.aborted) return;
                setOrdersResult({ key: ordersKey, orders: [], page: 1, hasMore: false, totalCount: 0, error: err.message });
            });
        return () => controller.abort();
    }, [query, ordersKey]);

    useEffect(() => {
        selectToken.current += 1;
        selectAllRef.current = false;
        setSelectAllOn(false);
    }, [ordersKey]);

    const ordersCurrent = ordersResult.key === ordersKey;
    const ordersLoading = Boolean(branch) && !ordersCurrent;
    const orders = useMemo(
        () => uniqueOrders(ordersCurrent ? ordersResult.orders : []),
        [ordersCurrent, ordersResult.orders]
    );

    const loadMore = useCallback(async () => {
        if (!ordersCurrent || !ordersResult.hasMore || loadingMoreRef.current) return;
        const nextPage = ordersResult.page + 1;
        loadingMoreRef.current = true;
        setLoadingMore(true);
        try {
            const data = await readJson(await fetchWithAuth(ordersUrl(query, nextPage)));
            const incoming = uniqueOrders(data.orders);
            setOrdersResult((prev) => {
                if (prev.key !== ordersKey) return prev;
                return {
                    ...prev,
                    orders: uniqueOrders([...prev.orders, ...incoming]),
                    page: nextPage,
                    hasMore: Boolean(data.hasMore),
                };
            });
            if (selectAllRef.current && incoming.length) {
                setSelected((prev) => {
                    const next = [];
                    const have = new Set();
                    for (const nbr of [...prev, ...incoming.map((order) => order.orderNbr)]) {
                        if (have.has(nbr) || next.length >= MAX_SELECTED) continue;
                        have.add(nbr);
                        next.push(nbr);
                    }
                    return next;
                });
            }
        } catch (err) {
            setOrdersResult((prev) => (prev.key === ordersKey ? { ...prev, error: err.message } : prev));
        } finally {
            loadingMoreRef.current = false;
            setLoadingMore(false);
        }
    }, [ordersCurrent, ordersResult.hasMore, ordersResult.page, query, ordersKey]);

    const cacheKey = useCallback((orderNbr) => `${branch}|${orderNbr}`, [branch]);
    const missing = useMemo(
        () => selected.filter((nbr) => !linesCache[cacheKey(nbr)]),
        [selected, linesCache, cacheKey]
    );
    const missingKey = `${branch}|${missing.join(",")}#${linesTick}`;

    useEffect(() => {
        if (!branch || !missing.length) return undefined;
        const controller = new AbortController();
        const timer = setTimeout(async () => {
            try {
                for (let i = 0; i < missing.length; i += LINES_CHUNK) {
                    const chunk = missing.slice(i, i + LINES_CHUNK);
                    const sp = new URLSearchParams({ mode: "lines", branch, orderNbrs: chunk.join(",") });
                    const data = await readJson(
                        await fetchWithAuth(`/api/po/packing-list?${sp.toString()}`, { signal: controller.signal })
                    );
                    const byOrder = Object.fromEntries(chunk.map((nbr) => [`${branch}|${nbr}`, []]));
                    for (const line of data.lines || []) {
                        const k = `${branch}|${line.orderNbr}`;
                        if (byOrder[k]) byOrder[k].push(line);
                    }
                    if (controller.signal.aborted) return;
                    if (data.inventoryLastSync) setInventoryLastSync(data.inventoryLastSync);
                    setLinesCache((prev) => ({ ...prev, ...byOrder }));
                    setOrdersResult((prev) => {
                        if (prev.key !== ordersKey) return prev;
                        return {
                            ...prev,
                            orders: uniqueOrders(prev.orders).map((order) => {
                                const rows = byOrder[`${branch}|${order.orderNbr}`];
                                if (!rows) return order;
                                return {
                                    ...order,
                                    lineCount: rows.length,
                                    totalQty: rows.reduce((sum, line) => sum + (Number(line.qty) || 0), 0),
                                };
                            }),
                        };
                    });
                }
            } catch (err) {
                if (controller.signal.aborted) return;
                setLinesError({ key: missingKey, message: err.message });
            }
        }, 250);
        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [branch, missing, missingKey, ordersKey]);

    const linesFailed = linesError.key === missingKey ? linesError.message : "";
    const linesLoading = missing.length > 0 && !linesFailed;
    const lines = useMemo(
        () => selected.flatMap((nbr) => linesCache[cacheKey(nbr)] || []),
        [selected, linesCache, cacheKey]
    );

    const snapshot = useMemo(() => {
        if (linesLoading || linesFailed || !lines.length) return null;
        const t = packingTotals(lines, manual, branch);
        return { cbm: t.cbm, weightKg: t.weightKg };
    }, [lines, manual, branch, linesLoading, linesFailed]);

    const changeBranch = (value) => {
        selectToken.current += 1;
        selectAllRef.current = false;
        setSelectAllOn(false);
        setBranchPick(value);
        setSelected([]);
    };

    const stopSelectAll = () => {
        selectToken.current += 1;
        selectAllRef.current = false;
        setSelectAllOn(false);
    };

    const toggleOrder = (orderNbr) => {
        stopSelectAll();
        setSelected((prev) => {
            if (prev.includes(orderNbr)) return prev.filter((n) => n !== orderNbr);
            if (prev.length >= MAX_SELECTED) return prev;
            return [...prev, orderNbr];
        });
    };

    const setAll = (checked) => {
        const token = ++selectToken.current;
        if (!checked) {
            selectAllRef.current = false;
            setSelectAllOn(false);
            setSelected([]);
            return;
        }
        // Check every row already on screen in this click. The rest of the filter
        // is added as soon as the order numbers come back — the box does not wait.
        selectAllRef.current = true;
        setSelectAllOn(true);
        setSelected(orders.map((o) => o.orderNbr).slice(0, MAX_SELECTED));
        const q = query;
        (async () => {
            const nbrs = [];
            const seen = new Set();
            let page = 1;
            let hasMore = true;
            while (hasMore && nbrs.length < MAX_SELECTED && selectToken.current === token) {
                const data = await readJson(await fetchWithAuth(ordersUrl(q, page, SELECT_PAGE_SIZE)));
                if (selectToken.current !== token) return;
                for (const order of data.orders || []) {
                    if (nbrs.length >= MAX_SELECTED) break;
                    if (seen.has(order.orderNbr)) continue;
                    seen.add(order.orderNbr);
                    nbrs.push(order.orderNbr);
                }
                hasMore = Boolean(data.hasMore);
                page += 1;
                setSelected(nbrs.slice());
            }
        })().catch(() => {
            /* The rows already on screen stay selected. */
        });
    };

    const changeManual = (line, value) => {
        const key = packingLineKey(branch, line.orderNbr, line.lineNbr, line.inventoryId);
        setManual((prev) => {
            const next = { ...prev, [key]: value };
            writeManual(next);
            return next;
        });
    };

    const dropBlankManual = (line) => {
        const key = packingLineKey(branch, line.orderNbr, line.lineNbr, line.inventoryId);
        setManual((prev) => {
            if (prev[key] === undefined || String(prev[key]).trim() !== "") return prev;
            const next = { ...prev };
            delete next[key];
            writeManual(next);
            return next;
        });
    };

    const loadSaved = (list) => {
        const orders = (list.orderNbrs || []).slice(0, MAX_SELECTED);
        const prefixes = orders.map((nbr) => `${branch}|${nbr}|`);
        setSelected(orders);
        setManual((prev) => {
            const kept = Object.fromEntries(
                Object.entries(prev).filter(([k]) => !prefixes.some((p) => k.startsWith(p)))
            );
            const next = { ...kept, ...(list.manualQty || {}) };
            writeManual(next);
            return next;
        });
        changeTruckingFee(list.truckingFee == null ? "" : String(list.truckingFee));
    };

    const clearManual = () => {
        const keys = new Set(lines.map((l) => packingLineKey(branch, l.orderNbr, l.lineNbr, l.inventoryId)));
        setManual((prev) => {
            const next = Object.fromEntries(Object.entries(prev).filter(([k]) => !keys.has(k)));
            writeManual(next);
            return next;
        });
    };

    return (
        <section className="pl-root" aria-label="Packing List Generator">
            <div className="po-toolbar pl-toolbar">
                <div className="po-filter-group">
                    <span className="po-filter-label">Branch:</span>
                    <select
                        className="po-select-box"
                        value={branch}
                        onChange={(e) => changeBranch(e.target.value)}
                        aria-label="Packing list branch"
                    >
                        {allowAllBranches ? <option value="">Select a branch…</option> : null}
                        {branchOptions.map((b) => (
                            <option key={b.id} value={b.id}>
                                {b.name && b.name !== b.id ? `${b.id} — ${b.name}` : b.id}
                            </option>
                        ))}
                    </select>
                </div>
                <div className="po-filter-group">
                    <span className="po-filter-label">Status:</span>
                    <select
                        className="po-select-box"
                        value={status}
                        onChange={(e) => setStatus(e.target.value)}
                        aria-label="Packing list PO status"
                    >
                        <option value="active">Active (Open + On Hold + Pending Approval)</option>
                        <option value="">All Statuses</option>
                        <option value="Open">Open</option>
                        <option value="On Hold">On Hold</option>
                        <option value="Pending Approval">Pending Approval</option>
                        <option value="Completed">Completed</option>
                        <option value="Closed">Closed</option>
                    </select>
                </div>
                <div className="po-filter-group">
                    <span className="po-filter-label">From:</span>
                    <input
                        type="date"
                        className="po-select-box pl-date"
                        value={startDate}
                        max={endDate || undefined}
                        onChange={(e) => setStartDate(e.target.value)}
                        aria-label="Order date from"
                    />
                </div>
                <div className="po-filter-group">
                    <span className="po-filter-label">To:</span>
                    <input
                        type="date"
                        className="po-select-box pl-date"
                        value={endDate}
                        min={startDate || undefined}
                        onChange={(e) => setEndDate(e.target.value)}
                        aria-label="Order date to"
                    />
                </div>
            </div>

            <SavedPackingLists
                branch={branch}
                selected={selected}
                manual={manual}
                truckingFee={truckingFee}
                snapshot={snapshot}
                onLoad={loadSaved}
            />

            {!branch ? (
                <div className="pl-empty pl-empty-wide">Pick a branch to see its purchase orders.</div>
            ) : (
                <div className="pl-layout">
                    <PoPickList
                        orders={orders}
                        totalCount={ordersCurrent ? ordersResult.totalCount : 0}
                        loading={ordersLoading}
                        loadingMore={loadingMore}
                        error={ordersCurrent ? ordersResult.error : ""}
                        hasMore={ordersCurrent && ordersResult.hasMore}
                        selected={selected}
                        maxSelected={MAX_SELECTED}
                        search={search}
                        onSearch={setSearch}
                        onToggle={toggleOrder}
                        onSetAll={setAll}
                        allSelected={selectAllOn}
                        onClearSelection={() => {
                            stopSelectAll();
                            setSelected([]);
                        }}
                        onLoadMore={loadMore}
                        onRetry={() => setReloadTick((n) => n + 1)}
                    />
                    <PackingListTable
                        branch={branch}
                        lines={lines}
                        selectedCount={selected.length}
                        loading={linesLoading}
                        error={linesFailed}
                        onRetry={() => setLinesTick((n) => n + 1)}
                        manual={manual}
                        onManualChange={changeManual}
                        onManualBlur={dropBlankManual}
                        onClearManual={clearManual}
                        truckingFee={truckingFee}
                        onTruckingFeeChange={changeTruckingFee}
                        inventoryLastSync={inventoryLastSync}
                    />
                </div>
            )}
        </section>
    );
}
