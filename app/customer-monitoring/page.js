"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { fetchWithAuth } from "@/lib/api-client";
import PaginationBar from "@/components/PaginationBar";
import { customerMonitoringYears, isOwnBranchCustomer, orderTypeLabel } from "@/lib/customer-monitoring";
import { buildBookBrief, buildCustomerAnalysis, buildCustomerProfile, customerIsQuiet } from "@/lib/customer-analysis";
import { buildMachineCoverage } from "@/lib/machines";
import { buildSupplyGap, summarizeSupplies } from "@/lib/supply-gap";
import CommandAssistant from "@/components/customer-monitoring/CommandAssistant";
import AnalysisBoard from "@/components/customer-monitoring/AnalysisBoard";
import BookBrief from "@/components/customer-monitoring/BookBrief";
import CustomerProfile from "@/components/customer-monitoring/CustomerProfile";
import GapBoard from "@/components/customer-monitoring/GapBoard";
import MachineBoard from "@/components/customer-monitoring/MachineBoard";
import "@/styles/dashboard.css";
import "@/styles/customer-monitoring.css";

const PAGE_SIZE = 25;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const TABS = [
    { id: "customers", label: "Customers", hint: "Who bought in this selection, who came back, and who has gone quiet." },
    { id: "orders", label: "Orders", hint: "Invoices from the Customer Product Report, newest first. Open a row for the product, price, discount, and item class." },
    { id: "machines", label: "Machines", hint: "The equipment list compared with the machines customers actually bought." },
    { id: "analysis", label: "Analysis", hint: "The whole selection first: outside sales, our own branches, which series carry the orders, and who has gone quiet. Then one customer at a time." },
];

function fmtMoney(n) {
    const value = Number(n) || 0;
    return `₱${value.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtQty(n) {
    return (Number(n) || 0).toLocaleString("en-PH", { maximumFractionDigits: 0 });
}

function fmtDate(value) {
    const text = String(value || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return "—";
    return text.replaceAll("-", "/");
}

function savedWhen(value) {
    return String(value || "").replace("T", " ").slice(0, 16);
}

function friendlyLoadError(message, fallback) {
    const text = String(message || "");
    if (/ETIMEDOUT|ECONNREFUSED|ECONNRESET|ENOTFOUND|connect /i.test(text)) {
        return "The database took too long to answer. Try again in a moment.";
    }
    return text || fallback;
}

function branchName(id) {
    if (!id || id === "UNASSIGNED") return "No branch";
    return id;
}

function selectionLabelFor(selected, total, allLabel, single) {
    if (selected.length === 0 || (total > 0 && selected.length === total)) return allLabel;
    if (selected.length === 1) return single;
    return `${selected.length} selected`;
}

function toggleSelection(current, id) {
    if (current.length === 0) return [id];
    if (current.includes(id)) return current.filter((item) => item !== id);
    return [...current, id];
}

function SelectionMenu({ label, open, onToggle, query, onQuery, onSelectAll, onClear, hideActions, empty, children }) {
    const searchRef = useRef(null);
    const onToggleRef = useRef(onToggle);
    onToggleRef.current = onToggle;

    useEffect(() => {
        if (!open) return undefined;
        const frame = requestAnimationFrame(() => searchRef.current?.focus());
        function onKey(event) {
            if (event.key !== "Escape") return;
            if (searchRef.current && document.activeElement === searchRef.current && searchRef.current.value) return;
            onToggleRef.current();
        }
        document.addEventListener("keydown", onKey);
        return () => {
            cancelAnimationFrame(frame);
            document.removeEventListener("keydown", onKey);
        };
    }, [open]);

    return (
        <div className={`cm-picker${open ? " is-open" : ""}`}>
            <button type="button" className={`cm-branch-btn${open ? " is-open" : ""}`} aria-expanded={open} aria-haspopup="listbox" onClick={onToggle}>
                <span className="cm-branch-label">{label}</span>
                <svg className="cm-chevron" viewBox="0 0 20 20" aria-hidden="true">
                    <path d="M5.5 7.75L10 12.25 14.5 7.75" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
            </button>
            {open ? (
                <div className="cm-menu" role="listbox">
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
                    {hideActions ? null : (
                        <div className="cm-menu-actions">
                            <button type="button" onClick={onSelectAll}>Select all</button>
                            <button type="button" className="is-muted" onClick={onClear}>Clear</button>
                        </div>
                    )}
                    <div className="cm-menu-list">
                        {children}
                        {empty ? <p className="cm-menu-empty">{empty}</p> : null}
                    </div>
                </div>
            ) : null}
        </div>
    );
}

export default function CustomerMonitoringPage() {
    const years = customerMonitoringYears();
    const [year, setYear] = useState(years[0]);
    const [selected, setSelected] = useState([]);
    const [selectedMonths, setSelectedMonths] = useState([]);
    const [tab, setTab] = useState("customers");
    const [segment, setSegment] = useState("all");
    const [accountStatus, setAccountStatus] = useState("");
    const [quietDays, setQuietDays] = useState(45);
    const [supplyKind, setSupplyKind] = useState("all");
    const [machineFamily, setMachineFamily] = useState("");
    const [monthActivity, setMonthActivity] = useState("");
    const [branchSpan, setBranchSpan] = useState("");
    const [equipment, setEquipment] = useState("");
    const scrollSupplies = useRef(false);
    const [machineMode, setMachineMode] = useState("machines");
    const [query, setQuery] = useState("");
    const [page, setPage] = useState(1);
    const [menuOpen, setMenuOpen] = useState(false);
    const [yearOpen, setYearOpen] = useState(false);
    const [monthOpen, setMonthOpen] = useState(false);
    const pickerRef = useRef(null);
    const [branchQuery, setBranchQuery] = useState("");
    const [monthQuery, setMonthQuery] = useState("");
    const [selectedClasses, setSelectedClasses] = useState([]);
    const [classOpen, setClassOpen] = useState(false);
    const [classQuery, setClassQuery] = useState("");
    const [selectedTypes, setSelectedTypes] = useState([]);
    const [typeOpen, setTypeOpen] = useState(false);
    const [typeQuery, setTypeQuery] = useState("");
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [payload, setPayload] = useState(null);
    const [reloadKey, setReloadKey] = useState(0);
    const [ordersState, setOrdersState] = useState({ rows: [], total: 0, loading: false });
    const [orderQuery, setOrderQuery] = useState("");
    const [syncing, setSyncing] = useState(false);
    const [syncLabel, setSyncLabel] = useState("");
    const [detail, setDetail] = useState(null);
    const [detailLoading, setDetailLoading] = useState(false);
    const [detailError, setDetailError] = useState("");
    const [focusId, setFocusId] = useState("");
    const [profileQuery, setProfileQuery] = useState("");
    const [profilePayload, setProfilePayload] = useState(null);
    const [profileLoading, setProfileLoading] = useState(false);
    const [profileError, setProfileError] = useState("");
    const [catalog, setCatalog] = useState([]);
    const [machineLines, setMachineLines] = useState([]);
    const [linesReady, setLinesReady] = useState(false);
    const [linesFailed, setLinesFailed] = useState(false);
    const [supplyRows, setSupplyRows] = useState([]);
    const [suppliesReady, setSuppliesReady] = useState(false);
    const [supplyWarning, setSupplyWarning] = useState("");
    const filterKey = `${year}|${selected.join(",")}|${selectedMonths.join(",")}|${selectedClasses.join("|")}|${selectedTypes.join("|")}|${reloadKey}`;

    useEffect(() => {
        const controller = new AbortController();
        const params = new URLSearchParams({ year: String(year), view: "board" });
        if (selected.length) params.set("branch", selected.join(","));
        if (selectedMonths.length) params.set("months", selectedMonths.join(","));
        if (selectedClasses.length) params.set("itemClass", selectedClasses.join(","));
        if (selectedTypes.length) params.set("orderType", selectedTypes.join(","));
        setLoading(true);
        fetchWithAuth(`/api/customer-monitoring?${params}`, { signal: controller.signal })
            .then(async (res) => {
                const data = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(data.message || "Could not load the Customer Product Report.");
                if (controller.signal.aborted) return;
                setPayload(data);
                setError("");
                setLoading(false);
            })
            .catch((err) => {
                if (controller.signal.aborted || err?.name === "AbortError") return;
                setError(friendlyLoadError(err.message, "Could not load the Customer Product Report."));
                setLoading(false);
            });
        return () => controller.abort();
    }, [filterKey, year, selected, selectedMonths]);

    useEffect(() => {
        const timer = setTimeout(() => setOrderQuery(query.trim()), 250);
        return () => clearTimeout(timer);
    }, [query]);

    useEffect(() => {
        if (tab !== "orders") return undefined;
        const controller = new AbortController();
        const params = new URLSearchParams({
            year: String(year),
            view: "orders",
            page: String(page),
            pageSize: String(PAGE_SIZE),
        });
        if (selected.length) params.set("branch", selected.join(","));
        if (selectedMonths.length) params.set("months", selectedMonths.join(","));
        if (selectedClasses.length) params.set("itemClass", selectedClasses.join(","));
        if (selectedTypes.length) params.set("orderType", selectedTypes.join(","));
        if (orderQuery) params.set("q", orderQuery);
        setOrdersState({ rows: [], total: 0, loading: true });
        fetchWithAuth(`/api/customer-monitoring?${params}`, { signal: controller.signal })
            .then(async (res) => {
                const data = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(data.message || "Could not load orders.");
                if (controller.signal.aborted) return;
                setOrdersState({ rows: data.orders || [], total: Number(data.totalCount) || 0, loading: false });
            })
            .catch((err) => {
                if (controller.signal.aborted || err?.name === "AbortError") return;
                setOrdersState({ rows: [], total: 0, loading: false });
                setError(err.message || "Could not load orders.");
            });
        return () => controller.abort();
    }, [tab, year, selected, selectedMonths, selectedClasses, selectedTypes, page, orderQuery, reloadKey]);

    useEffect(() => {
        if (!menuOpen && !yearOpen && !monthOpen && !classOpen && !typeOpen) return undefined;
        function onPointerDown(event) {
            if (!pickerRef.current?.contains(event.target)) {
                setMenuOpen(false);
                setYearOpen(false);
                setMonthOpen(false);
                setClassOpen(false);
                setTypeOpen(false);
            }
        }
        document.addEventListener("mousedown", onPointerDown);
        return () => document.removeEventListener("mousedown", onPointerDown);
    }, [menuOpen, yearOpen, monthOpen, classOpen, typeOpen]);

    useEffect(() => {
        let cancel = false;
        fetchWithAuth("/api/customer-monitoring/machines")
            .then(async (res) => {
                const data = await res.json().catch(() => ({}));
                if (!cancel && res.ok) setCatalog(data.machines || []);
            })
            .catch(() => {});
        return () => {
            cancel = true;
        };
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        setLinesReady(false);
        setLinesFailed(false);
        fetchWithAuth(`/api/customer-monitoring/lines?year=${year}`, { signal: controller.signal })
            .then(async (res) => {
                const data = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(data.message || "Could not load machine sales.");
                if (controller.signal.aborted) return;
                setMachineLines(data.lines || []);
                setLinesFailed(false);
                setLinesReady(true);
            })
            .catch((err) => {
                if (controller.signal.aborted || err?.name === "AbortError") return;
                setMachineLines([]);
                setLinesFailed(true);
                setLinesReady(true);
            });
        return () => controller.abort();
    }, [year, reloadKey]);

    useEffect(() => {
        const controller = new AbortController();
        setSuppliesReady(false);
        setSupplyWarning("");
        fetchWithAuth(`/api/customer-monitoring/supplies?year=${year}`, { signal: controller.signal })
            .then(async (res) => {
                const data = await res.json().catch(() => ({}));
                if (controller.signal.aborted) return;
                setSupplyRows(data.purchases || []);
                setSupplyWarning(data.message || "");
                setSuppliesReady(true);
            })
            .catch((err) => {
                if (controller.signal.aborted || err?.name === "AbortError") return;
                setSupplyRows([]);
                setSupplyWarning(err.message || "Could not load ink, parts, and media.");
                setSuppliesReady(true);
            });
        return () => controller.abort();
    }, [year, reloadKey]);

    const customers = useMemo(() => payload?.customers || [], [payload]);
    const accountStatuses = useMemo(() => {
        return [...new Set(customers.map((row) => String(row.customerStatus || "").trim()).filter(Boolean))].sort();
    }, [customers]);
    const names = useMemo(() => {
        const map = {};
        for (const row of [...(payload?.houseAccounts || []), ...customers]) {
            map[row.customerId] = { customerName: row.customerName || "", customerStatus: row.customerStatus || "" };
        }
        return map;
    }, [customers, payload]);

    const latestMonth = useMemo(() => {
        const rows = (payload?.months || []).filter((row) => Number(row.orders) > 0);
        return rows.length ? String(rows[rows.length - 1].month) : "";
    }, [payload]);
    const latestMonthLabel = latestMonth ? (MONTHS[Number(latestMonth.slice(5, 7)) - 1] || "") : "";
    const missedLatestMonth = latestMonth
        ? customers.filter((row) => String(row.lastOrderDate || "").slice(0, 7) !== latestMonth).length
        : 0;

    const filteredCustomers = useMemo(() => {
        const needle = query.trim().toLowerCase();
        let rows = customers;
        if (monthActivity && latestMonth) {
            rows = rows.filter((row) => {
                const ordered = String(row.lastOrderDate || "").slice(0, 7) === latestMonth;
                return monthActivity === "bought" ? ordered : !ordered;
            });
        }
        if (branchSpan === "one") rows = rows.filter((row) => (row.branches || []).length <= 1);
        if (branchSpan === "many") rows = rows.filter((row) => (row.branches || []).length > 1);
        if (accountStatus) rows = rows.filter((row) => row.customerStatus === accountStatus);
        if (segment === "followup") {
            rows = rows.filter((row) => customerIsQuiet(row, quietDays)).sort((a, b) => (b.daysSinceLastOrder || 0) - (a.daysSinceLastOrder || 0));
        } else if (segment === "repeat") {
            rows = rows.filter((row) => row.orders >= 2);
        } else if (segment === "once") {
            rows = rows.filter((row) => row.orders === 1);
        } else if (segment === "stopped") {
            rows = rows.filter((row) => customerIsQuiet(row, quietDays) && row.orders >= 2)
                .sort((a, b) => (Number(b.orderTotal) || 0) - (Number(a.orderTotal) || 0));
        }
        if (!needle) return rows;
        return rows.filter((row) => `${row.customerId} ${row.customerName || ""}`.toLowerCase().includes(needle));
    }, [customers, segment, query, accountStatus, quietDays, monthActivity, latestMonth, branchSpan]);

    const scopedLines = useMemo(() => {
        const pickedMonths = new Set(selectedMonths);
        const pickedBranches = new Set(selected);
        const pickedClasses = new Set(selectedClasses.map((item) => item.toLowerCase()));
        const pickedTypes = new Set(selectedTypes);
        return machineLines.filter((line) => {
            if (pickedMonths.size && !pickedMonths.has(String(line.date).slice(5, 7))) return false;
            if (pickedBranches.size && !pickedBranches.has(String(line.branchId || "").toUpperCase())) return false;
            if (pickedClasses.size && !pickedClasses.has(String(line.reportClass || line.itemClass || "").toLowerCase())) return false;
            if (pickedTypes.size && line.orderType && !pickedTypes.has(String(line.orderType).toUpperCase())) return false;
            return true;
        });
    }, [machineLines, selectedMonths, selected, selectedClasses, selectedTypes]);

    const machines = useMemo(
        () => buildMachineCoverage(catalog, scopedLines, { branchIds: selected }),
        [catalog, scopedLines, selected]
    );
    const machineBuyerIds = useMemo(
        () => new Set((machines?.customers || []).map((row) => row.customerId)),
        [machines]
    );
    const listedCustomers = useMemo(() => {
        if (!equipment || !linesReady || linesFailed) return filteredCustomers;
        return filteredCustomers.filter((row) => {
            const owns = machineBuyerIds.has(row.customerId);
            return equipment === "machine" ? owns : !owns;
        });
    }, [filteredCustomers, equipment, linesReady, linesFailed, machineBuyerIds]);
    const outsideUnits = useMemo(
        () => customers.reduce((sum, row) => sum + (Number(row.orderedQty) || 0), 0),
        [customers]
    );
    const severalBranches = useMemo(
        () => customers.filter((row) => (row.branches || []).length > 1).length,
        [customers]
    );
    const machineSalesReady = linesReady && !linesFailed;
    const noMachine = machineSalesReady ? customers.filter((row) => !machineBuyerIds.has(row.customerId)).length : null;

    const scopedSupplies = useMemo(() => {
        const pickedMonths = new Set(selectedMonths.map((id) => `${year}-${id}`));
        const pickedBranches = new Set(selected);
        const pickedClasses = new Set(selectedClasses.map((item) => item.toLowerCase()));
        const pickedTypes = new Set(selectedTypes);
        return supplyRows.filter((line) => {
            const month = String(line.month || line.lastDate || "").slice(0, 7);
            if (pickedMonths.size && !pickedMonths.has(month)) return false;
            if (pickedBranches.size && !pickedBranches.has(String(line.branchId || "").toUpperCase())) return false;
            if (pickedClasses.size && !pickedClasses.has(String(line.reportClass || line.itemClass || "").toLowerCase())) return false;
            if (pickedTypes.size && line.orderType && !pickedTypes.has(String(line.orderType).toUpperCase())) return false;
            return true;
        });
    }, [supplyRows, selectedMonths, selected, selectedClasses, selectedTypes, year]);

    const analysis = useMemo(() => {
        if (!payload?.metrics) return null;
        return buildCustomerAnalysis({
            customers: payload.customers || [],
            metrics: payload.metrics,
            months: payload.months || [],
            branches: payload.branchTotals || [],
        }, machines);
    }, [payload, machines]);

    const book = useMemo(() => {
        if (!payload?.metrics) return null;
        return buildBookBrief({
            customers: payload.customers || [],
            houseAccounts: payload.houseAccounts || [],
            months: payload.months || [],
            branches: payload.branchTotals || [],
            year,
            asOf: payload.window?.endDate || "",
            coverage: payload.coverage || [],
            monthKeys: selectedMonths,
            quietDays,
        }, machineSalesReady ? machines : null);
    }, [payload, machines, machineSalesReady, year, selectedMonths, quietDays]);

    const monthChoices = MONTHS.map((label, index) => ({ id: String(index + 1).padStart(2, "0"), label }));
    const monthLabel = selectionLabelFor(
        selectedMonths,
        monthChoices.length,
        "All months",
        selectedMonths.length === 1 ? MONTHS[Number(selectedMonths[0]) - 1] : ""
    );
    const now = new Date();
    const appliedMonths = (payload?.filters?.months || []).map((value) => String(value).slice(-2));
    const selectionMatches = Boolean(payload)
        && Number(payload.filters?.year) === year
        && [...(payload.filters?.branch || [])].sort().join(",") === [...selected].sort().join(",")
        && [...appliedMonths].sort().join(",") === [...selectedMonths].sort().join(",")
        && [...(payload.filters?.itemClass || [])].sort().join("|") === [...selectedClasses].sort().join("|")
        && [...(payload.filters?.orderType || [])].sort().join("|") === [...selectedTypes].sort().join("|");
    const branchChoices = selectionMatches ? (payload?.branches || []) : [];
    const branchLabels = {};
    for (const row of payload?.branches || []) {
        if (row.branchName) branchLabels[String(row.branchId || "").toUpperCase()] = row.branchName;
    }
    function showBranch(id) {
        return branchLabels[String(id || "").toUpperCase()] || branchName(id);
    }
    const classChoices = selectionMatches ? (payload?.itemClasses || []) : [];
    const visibleClasses = classChoices.filter((row) => String(row.itemClass || "").toLowerCase().includes(classQuery.trim().toLowerCase()));
    const classLabel = selectionLabelFor(selectedClasses, classChoices.length, "All item classes", selectedClasses.length === 1 ? selectedClasses[0] : "");
    const typeChoices = selectionMatches ? (payload?.orderTypes || []) : [];
    const visibleTypes = typeChoices.filter((row) => orderTypeLabel(row.orderType).toLowerCase().includes(typeQuery.trim().toLowerCase()));
    const typeLabel = selectionLabelFor(selectedTypes, typeChoices.length, "All documents", selectedTypes.length === 1 ? orderTypeLabel(selectedTypes[0]) : "");
    const recordSource = payload?.recordSource === "SO" ? "SO" : payload?.recordSource === "CM" ? "CM" : "";
    const sourceText = recordSource === "SO" ? "SO · completed sales orders" : "CM · Customer Product Report";
    const visibleBranches = branchChoices.filter((row) => showBranch(row.branchId).toLowerCase().includes(branchQuery.trim().toLowerCase()));
    const selectionLabel = selectionLabelFor(selected, branchChoices.length, "All branches", selected.length === 1 ? showBranch(selected[0]) : "");
    const monthTotals = new Map((selectionMatches ? payload?.yearMonths || [] : []).map((row) => [String(row.month).slice(5, 7), row]));
    const visibleMonths = monthChoices
        .map((item) => ({
            ...item,
            future: year === now.getFullYear() && Number(item.id) > now.getMonth() + 1,
            loaded: selectionMatches && (payload?.coverage || []).some((row) => String(row.month).endsWith(`-${item.id}`)),
            orders: Number(monthTotals.get(item.id)?.orders) || 0,
        }))
        .filter((item) => item.label.toLowerCase().includes(monthQuery.trim().toLowerCase()));
    const yearOrders = selectionMatches
        ? (payload?.yearMonths || []).reduce((sum, row) => sum + (Number(row.orders) || 0), 0)
        : 0;
    const metrics = selectionMatches ? (payload?.metrics || {}) : {};
    const ready = selectionMatches && !loading;
    const currentTab = TABS.find((item) => item.id === tab) || TABS[0];
    const pageRows = listedCustomers.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    const showWork = ready && (tab === "machines" || metrics.orders > 0);
    const shownCustomers = ready ? customers : [];
    const outsideBook = useMemo(() => {
        const orderTotal = shownCustomers.reduce((sum, row) => sum + (Number(row.orderTotal) || 0), 0);
        const orderCount = shownCustomers.reduce((sum, row) => sum + (Number(row.orders) || 0), 0);
        return {
            customers: shownCustomers.length,
            orderTotal,
            averageOrder: orderCount ? orderTotal / orderCount : 0,
        };
    }, [shownCustomers]);
    const wantCustomerGap = tab === "analysis" || detail?.kind === "customer";
    const supplySummary = useMemo(() => {
        if (!linesReady || !suppliesReady) return null;
        return summarizeSupplies({ coverage: machines, purchases: scopedSupplies });
    }, [linesReady, suppliesReady, machines, scopedSupplies]);
    const supplyGap = useMemo(() => {
        if (!wantCustomerGap || !linesReady || !suppliesReady || !shownCustomers.length) return null;
        return buildSupplyGap({ customers: shownCustomers, coverage: machines, purchases: scopedSupplies });
    }, [wantCustomerGap, linesReady, suppliesReady, shownCustomers, machines, scopedSupplies]);

    useEffect(() => {
        if (!ready) return;
        if (focusId && customers.some((row) => row.customerId === focusId)) return;
        setFocusId(customers[0]?.customerId || "");
    }, [ready, customers, focusId]);

    const profileWanted = tab === "analysis" || detail?.kind === "customer";

    useEffect(() => {
        if (!ready || !focusId || !profileWanted) return undefined;
        const controller = new AbortController();
        const params = new URLSearchParams({ year: String(year), view: "customer", id: focusId });
        if (selected.length) params.set("branch", selected.join(","));
        if (selectedMonths.length) params.set("months", selectedMonths.join(","));
        if (selectedClasses.length) params.set("itemClass", selectedClasses.join(","));
        if (selectedTypes.length) params.set("orderType", selectedTypes.join(","));
        setProfileLoading(true);
        setProfileError("");
        fetchWithAuth(`/api/customer-monitoring?${params}`, { signal: controller.signal })
            .then(async (res) => {
                const data = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(data.message || "Could not load this customer.");
                if (controller.signal.aborted) return;
                setProfilePayload(data);
                setProfileLoading(false);
            })
            .catch((err) => {
                if (controller.signal.aborted || err?.name === "AbortError") return;
                setProfilePayload(null);
                setProfileError(err.message || "Could not load this customer.");
                setProfileLoading(false);
            });
        return () => controller.abort();
    }, [ready, focusId, filterKey, year, selected, selectedMonths, profileWanted]);

    const profile = useMemo(() => {
        const loaded = profilePayload?.customer?.customerId === focusId ? profilePayload : null;
        const row = shownCustomers.find((item) => item.customerId === focusId) || loaded?.customer;
        if (!row) return null;
        const rank = shownCustomers.findIndex((item) => item.customerId === focusId) + 1;
        const gapClient = supplyGap
            ? (supplyGap.clients.find((item) => item.customerId === focusId) || null)
            : undefined;
        return buildCustomerProfile({
            customer: loaded
                ? { ...row, ...loaded.customer, recordSource: loaded.recordSource || recordSource }
                : { ...row, recordSource },
            record: loaded ? loaded.record : null,
            months: loaded ? (loaded.months || []) : null,
            branches: loaded ? (loaded.branches || []) : [],
            lines: loaded ? (loaded.lines || []) : null,
            lineMonths: loaded ? (loaded.lineMonths || []) : null,
            year,
            quietDays,
            book: { ...outsideBook, rank },
            gap: loaded ? gapClient : undefined,
        });
    }, [shownCustomers, focusId, profilePayload, supplyGap, outsideBook, year, quietDays, recordSource]);
    const profileMatches = query.trim()
        ? shownCustomers
            .filter((row) => `${row.customerId} ${row.customerName || ""}`.toLowerCase().includes(query.trim().toLowerCase()))
            .slice(0, 8)
        : [];
    const statusLine = syncing
        ? `Syncing ${syncLabel} from Acumatica…`
        : !ready && !error
            ? `Loading customers for ${year}…`
            : ready && payload?.restricted
                ? payload.message
                : ready && yearOrders
                    ? `${year} · ${sourceText} · ${fmtQty(yearOrders)} documents on file${payload?.syncedAt ? ` · saved ${savedWhen(payload.syncedAt)}` : ""}.`
                    : ready
                        ? `No ${recordSource === "SO" ? "completed sales orders" : "Customer Product Report rows"} are saved for ${year}.`
                        : (error || `Could not load the Customer Product Report for ${year}.`);

    const focusIndex = shownCustomers.findIndex((row) => row.customerId === focusId);
    const focusLoaded = profilePayload?.customer?.customerId === focusId ? profilePayload : null;

    function jumpTo(id) {
        document.getElementById(id)?.scrollIntoView({ block: "start", behavior: "smooth" });
    }

    function stepCustomer(delta) {
        const next = shownCustomers[focusIndex + delta];
        if (!next?.customerId) return;
        setFocusId(next.customerId);
        setProfileQuery("");
        setQuery("");
    }

    function chooseTab(next, options = {}) {
        setTab(next);
        setPage(1);
        if (next === "analysis") setProfileQuery(query);
        if (options.scroll) {
            requestAnimationFrame(() => {
                document.getElementById("cm-work")?.scrollIntoView({ block: "start", behavior: "smooth" });
            });
        }
    }

    function openSupplies(kind) {
        setSupplyKind(kind);
        scrollSupplies.current = true;
        chooseTab("analysis");
    }

    useEffect(() => {
        if (!scrollSupplies.current || tab !== "analysis") return undefined;
        scrollSupplies.current = false;
        const frame = requestAnimationFrame(() => {
            document.getElementById("cm-supplies")?.scrollIntoView({ block: "start" });
        });
        return () => cancelAnimationFrame(frame);
    }, [tab, supplyKind]);

    async function syncYear() {
        const lastMonth = year === now.getFullYear() ? now.getMonth() + 1 : 12;
        setSyncing(true);
        setError("");
        try {
            for (let month = lastMonth; month >= 1; month -= 1) {
                setSyncLabel(MONTHS[month - 1]);
                const res = await fetchWithAuth(`/api/customer-monitoring/sync?year=${year}&month=${month}`, { method: "POST" });
                const data = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(data.message || `Could not sync ${MONTHS[month - 1]}.`);
            }
        } catch (err) {
            setError(err.message || "Could not sync this year.");
        } finally {
            setSyncing(false);
            setSyncLabel("");
            setReloadKey((value) => value + 1);
        }
    }

    function openCustomer(rowOrId) {
        const row = typeof rowOrId === "string"
            ? (customers.find((item) => item.customerId === rowOrId) || { customerId: rowOrId })
            : rowOrId;
        if (!row?.customerId) return;
        const knownName = names[row.customerId]?.customerName || row.customerName || "";
        if (isOwnBranchCustomer({ customerId: row.customerId, customerName: knownName })) return;
        setFocusId(row.customerId);
        setProfileQuery("");
        setProfileError("");
        if (tab === "analysis") {
            setQuery("");
            setDetail(null);
            requestAnimationFrame(() => {
                document.getElementById("cm-customer")?.scrollIntoView({ block: "start", behavior: "smooth" });
            });
            return;
        }
        setDetail({ kind: "customer", row });
        setDetailError("");
    }

    async function openOrder(row) {
        setDetail({ kind: "order", row });
        setDetailError("");
        setDetailLoading(true);
        try {
            const res = await fetchWithAuth(`/api/customer-monitoring/order?nbr=${encodeURIComponent(row.orderNbr)}`);
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.message || "Could not load this invoice.");
            setDetail({ kind: "order", row, order: data.order });
        } catch (err) {
            setDetailError(err.message || "Could not load this invoice.");
        } finally {
            setDetailLoading(false);
        }
    }

    function statValue(value, format) {
        if (!selectionMatches || loading) return loading || !error ? "…" : "—";
        return format(value);
    }

    const openCustomerId = detail?.kind === "customer" ? detail.row.customerId : "";
    const openCustomerData = openCustomerId && profilePayload?.customer?.customerId === openCustomerId ? profilePayload : null;
    const openCustomerProfile = profile?.customerId === openCustomerId ? profile : null;
    const searchPlaceholder = tab === "orders"
        ? "Search invoice, customer, or product"
        : tab === "machines"
            ? "Search machine or customer"
            : "Search customer name or id";

    return (
        <div className="db-root">
            <main className="db-main cm-page">
                <header className="cm-header">
                    <div className="cm-header-top">
                        <div className="cm-title" data-tour="page-title">
                            <p className="cm-kicker">Customer monitoring</p>
                            <h1>Customers, orders, and machines</h1>
                            <p>{statusLine}</p>
                        </div>
                        <div className="cm-search-wrap">
                        <label className="cm-search">
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                                <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
                                <path d="M16 16.5L20 20.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                            </svg>
                            <input
                                type="search"
                                value={query}
                                aria-label="Search"
                                placeholder={searchPlaceholder}
                                onChange={(event) => {
                                    const value = event.target.value;
                                    setQuery(value);
                                    setPage(1);
                                    if (tab === "analysis") setProfileQuery(value);
                                }}
                            />
                        </label>
                            {tab === "analysis" && query.trim() ? (
                                <div className="cm-search-results">
                                    {profileMatches.length ? profileMatches.map((row) => (
                                        <button
                                            key={row.customerId}
                                            type="button"
                                            onClick={() => openCustomer(row)}
                                        >
                                            <strong>{row.customerName || row.customerId}</strong>
                                            <span>{row.customerName && row.customerName !== row.customerId ? `${row.customerId} · ` : ""}{fmtMoney(row.orderTotal)}</span>
                                        </button>
                                    )) : <p>No customer matches “{query.trim()}”.</p>}
                                </div>
                            ) : null}
                        </div>
                        <button className="cm-sync" type="button" onClick={syncYear} disabled={syncing || (!payload && loading)}>
                            {syncing ? `Syncing ${syncLabel}…` : "Sync year"}
                        </button>
                    </div>
                    <nav className="cm-track cm-subnav" role="tablist" aria-label="Customer monitoring" data-tour="cm-tabs">
                        {TABS.map((item) => (
                            <button
                                key={item.id}
                                type="button"
                                role="tab"
                                aria-selected={tab === item.id}
                                className={tab === item.id ? "is-active" : ""}
                                onClick={() => chooseTab(item.id, { scroll: true })}
                            >
                                {item.label}
                            </button>
                        ))}
                    </nav>
                    <div className="cm-filter-row cm-scope" aria-label="Year, branch, month, item class, and document" ref={pickerRef} data-tour="toolbar">
                        <div className="cm-filter">
                            <span>Year</span>
                        <SelectionMenu
                            label={String(year)}
                            open={yearOpen}
                            hideActions
                            onToggle={() => {
                                setYearOpen((open) => !open);
                                setMonthOpen(false);
                                setMenuOpen(false);
                                setClassOpen(false);
                                setTypeOpen(false);
                            }}
                        >
                            {years.map((item) => (
                                <button
                                    key={item}
                                    type="button"
                                    role="option"
                                    aria-selected={item === year}
                                    className={item === year ? "is-current" : ""}
                                    onClick={() => {
                                        setYear(item);
                                        setSelected([]);
                                        setSelectedMonths([]);
                                        setSelectedClasses([]);
                                        setSelectedTypes([]);
                                        setAccountStatus("");
                                        setPage(1);
                                        setYearOpen(false);
                                    }}
                                >
                                    <span>{item}</span>
                                    {item === year ? (
                                        <svg className="cm-check" viewBox="0 0 16 16" aria-hidden="true">
                                            <path d="M3.2 8.2l3 3 6.6-6.8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                                        </svg>
                                    ) : null}
                                </button>
                            ))}
                        </SelectionMenu>
                        </div>
                        <div className="cm-filter">
                            <span>Branch</span>
                        <SelectionMenu
                            label={selectionLabel}
                            open={menuOpen}
                            query={branchQuery}
                            onQuery={setBranchQuery}
                            onToggle={() => {
                                setMenuOpen((open) => !open);
                                setYearOpen(false);
                                setMonthOpen(false);
                                setClassOpen(false);
                                setTypeOpen(false);
                            }}
                            onSelectAll={() => {
                                setSelected(visibleBranches.map((row) => row.branchId));
                                setPage(1);
                            }}
                            onClear={() => { setSelected([]); setPage(1); }}
                            empty={!ready ? "Loading branches…" : visibleBranches.length === 0 ? (branchQuery.trim() ? "No branches match." : "No branches in this year.") : ""}
                        >
                            {visibleBranches.map((row) => (
                                <label key={row.branchId} className={selected.includes(row.branchId) ? "is-on" : ""}>
                                    <input type="checkbox" checked={selected.includes(row.branchId)} onChange={() => { setPage(1); setSelected((current) => toggleSelection(current, row.branchId)); }} />
                                    <span>{showBranch(row.branchId)}</span>
                                    <span className="cm-menu-meta"><em>{fmtQty(row.orders)}</em></span>
                                </label>
                            ))}
                        </SelectionMenu>
                        </div>
                        <div className="cm-filter">
                            <span>Month</span>
                        <SelectionMenu
                            label={monthLabel}
                            open={monthOpen}
                            query={monthQuery}
                            onQuery={setMonthQuery}
                            onToggle={() => {
                                setMonthOpen((open) => !open);
                                setYearOpen(false);
                                setMenuOpen(false);
                                setClassOpen(false);
                                setTypeOpen(false);
                            }}
                            onSelectAll={() => {
                                setSelectedMonths(visibleMonths.filter((item) => !item.future).map((item) => item.id));
                                setPage(1);
                            }}
                            onClear={() => { setSelectedMonths([]); setPage(1); }}
                            empty={visibleMonths.length === 0 ? "No months match." : ""}
                        >
                            {visibleMonths.map((item) => (
                                <label key={item.id} className={`${selectedMonths.includes(item.id) ? "is-on" : ""}${item.future ? " is-off" : ""}`}>
                                    <input
                                        type="checkbox"
                                        checked={selectedMonths.includes(item.id)}
                                        disabled={item.future}
                                        onChange={() => {
                                            if (item.future) return;
                                            setPage(1);
                                            setSelectedMonths((current) => toggleSelection(current, item.id));
                                        }}
                                    />
                                    <span>{item.label}</span>
                                    <span className="cm-menu-meta">
                                        <em className={item.orders ? "" : "is-zero"}>{item.orders ? fmtQty(item.orders) : "—"}</em>
                                        <i className={`cm-dot${item.loaded ? " is-saved" : ""}`} title={item.loaded ? "Saved" : "Not saved yet"} />
                                    </span>
                                </label>
                            ))}
                        </SelectionMenu>
                        </div>
                        <div className="cm-filter">
                            <span>Item class</span>
                        <SelectionMenu
                            label={classLabel}
                            open={classOpen}
                            query={classQuery}
                            onQuery={setClassQuery}
                            onToggle={() => {
                                setClassOpen((open) => !open);
                                setYearOpen(false);
                                setMenuOpen(false);
                                setMonthOpen(false);
                                setTypeOpen(false);
                            }}
                            onSelectAll={() => {
                                setSelectedClasses(visibleClasses.map((row) => row.itemClass));
                                setPage(1);
                            }}
                            onClear={() => { setSelectedClasses([]); setPage(1); }}
                            empty={!ready ? "Loading item classes…" : visibleClasses.length === 0 ? (classQuery.trim() ? "No item classes match." : "No item classes in this year.") : ""}
                        >
                            {visibleClasses.map((row) => (
                                <label key={row.itemClass} className={selectedClasses.includes(row.itemClass) ? "is-on" : ""}>
                                    <input type="checkbox" checked={selectedClasses.includes(row.itemClass)} onChange={() => { setPage(1); setSelectedClasses((current) => toggleSelection(current, row.itemClass)); }} />
                                    <span>{row.itemClass}</span>
                                    <span className="cm-menu-meta"><em>{fmtQty(row.lines)}</em></span>
                                </label>
                            ))}
                        </SelectionMenu>
                        </div>
                        <div className="cm-filter">
                            <span>Document</span>
                        <SelectionMenu
                            label={typeLabel}
                            open={typeOpen}
                            query={typeQuery}
                            onQuery={setTypeQuery}
                            onToggle={() => {
                                setTypeOpen((open) => !open);
                                setYearOpen(false);
                                setMenuOpen(false);
                                setMonthOpen(false);
                                setClassOpen(false);
                            }}
                            onSelectAll={() => {
                                setSelectedTypes(visibleTypes.map((row) => row.orderType));
                                setPage(1);
                            }}
                            onClear={() => { setSelectedTypes([]); setPage(1); }}
                            empty={!ready ? "Loading documents…" : visibleTypes.length === 0 ? (typeQuery.trim() ? "No documents match." : "No documents in this year.") : ""}
                        >
                            {visibleTypes.map((row) => (
                                <label key={row.orderType} className={selectedTypes.includes(row.orderType) ? "is-on" : ""}>
                                    <input type="checkbox" checked={selectedTypes.includes(row.orderType)} onChange={() => { setPage(1); setSelectedTypes((current) => toggleSelection(current, row.orderType)); }} />
                                    <span>{orderTypeLabel(row.orderType)}</span>
                                    <span className="cm-menu-meta"><em>{fmtQty(row.orders)}</em></span>
                                </label>
                            ))}
                        </SelectionMenu>
                        </div>
                        {selected.length || selectedMonths.length || selectedClasses.length || selectedTypes.length || segment !== "all" || accountStatus || query.trim() || quietDays !== 45 || machineMode !== "machines" || machineFamily || monthActivity || branchSpan || equipment || supplyKind !== "all" ? (
                            <button
                                type="button"
                                className="cm-clear-filters"
                                onClick={() => {
                                    setSelected([]);
                                    setSelectedMonths([]);
                                    setSelectedClasses([]);
                                    setSelectedTypes([]);
                                    setSegment("all");
                                    setAccountStatus("");
                                    setQuery("");
                                    setProfileQuery("");
                                    setQuietDays(45);
                                    setMachineMode("machines");
                                    setMachineFamily("");
                                    setMonthActivity("");
                                    setBranchSpan("");
                                    setEquipment("");
                                    setSupplyKind("all");
                                    setPage(1);
                                }}
                            >
                                Clear filters
                            </button>
                        ) : null}
                    </div>
                </header>

                {ready && book?.missingMonths?.length ? (
                    <p className="cm-warn">Not saved yet: {book.missingMonths.join(", ")}. Those months are missing from every total on this page.</p>
                ) : null}

                <div className="cm-stat-groups" data-tour="kpi-cards">
                <section className="cm-stat-group" aria-label="Sales">
                    <h2>Sales</h2>
                    <div className="db-stats">
                    <button type="button" className={`db-stat-card cm-stat${tab === "orders" ? " is-on" : ""}`} onClick={() => chooseTab("orders", { scroll: true })}>
                        <span className="db-stat-label">Invoices</span>
                        <span className="db-stat-value">{statValue(metrics.orders, fmtQty)}</span>
                        <span className="db-stat-sub">{year} · {selectionLabel}</span>
                    </button>
                    <button type="button" className={`db-stat-card cm-stat${tab === "analysis" && supplyKind === "all" ? " is-on" : ""}`} onClick={() => { setSupplyKind("all"); chooseTab("analysis", { scroll: true }); }}>
                        <span className="db-stat-label">Outside sales</span>
                        <span className="db-stat-value">{ready && book ? fmtMoney(book.outsideSales) : statValue(metrics.orderTotal, fmtMoney)}</span>
                        <span className="db-stat-sub">{ready && book ? `Average ${fmtMoney(book.averageOrder)} · ${book.pace}` : "Invoices in this selection"}</span>
                    </button>
                    <button type="button" className="db-stat-card cm-stat" onClick={() => chooseTab("orders", { scroll: true })}>
                        <span className="db-stat-label">Units</span>
                        <span className="db-stat-value">{ready ? fmtQty(outsideUnits) : statValue(0, fmtQty)}</span>
                        <span className="db-stat-sub">Quantity on outside customers&apos; orders</span>
                    </button>
                    <button type="button" className="db-stat-card cm-stat" onClick={() => { setSupplyKind("all"); chooseTab("analysis", { scroll: true }); }}>
                        <span className="db-stat-label">Our branches</span>
                        <span className="db-stat-value">{ready && book ? fmtMoney(book.houseSales) : statValue(0, fmtMoney)}</span>
                        <span className="db-stat-sub">Kept out of the customer ranking</span>
                    </button>
                    <button
                        type="button"
                        className="db-stat-card cm-stat"
                        onClick={() => {
                            if (!book?.leadingBranch?.branchId) return;
                            setSelected([book.leadingBranch.branchId]);
                            setPage(1);
                        }}
                    >
                        <span className="db-stat-label">Leading branch</span>
                        <span className="db-stat-value is-name">{ready && book?.leadingBranch ? showBranch(book.leadingBranch.branchId) : statValue("", () => "—")}</span>
                        <span className="db-stat-sub">{ready && book?.leadingBranch ? `${Math.round(book.leadingBranch.share * 100)}% · ${fmtMoney(book.leadingBranch.orderTotal)}` : "Opens that branch series"}</span>
                    </button>
                    <button
                        type="button"
                        className="db-stat-card cm-stat"
                        onClick={() => {
                            const id = String(book?.bestMonth?.month || "").slice(5, 7);
                            if (!/^\d{2}$/.test(id)) return;
                            setSelectedMonths([id]);
                            setPage(1);
                        }}
                    >
                        <span className="db-stat-label">Strongest month</span>
                        <span className="db-stat-value is-name">{ready && book?.bestMonth ? (MONTHS[Number(String(book.bestMonth.month).slice(5, 7)) - 1] || "—") : statValue("", () => "—")}</span>
                        <span className="db-stat-sub">{ready && book?.bestMonth ? fmtMoney(book.bestMonth.orderTotal) : "Opens that month"}</span>
                    </button>
                    </div>
                </section>
                <section className="cm-stat-group" aria-label="Customers">
                    <h2>Customers</h2>
                    <div className="db-stats">
                    <button type="button" className={`db-stat-card cm-stat${tab === "customers" && segment === "all" && !branchSpan && !equipment && !monthActivity && !accountStatus ? " is-on" : ""}`} onClick={() => { setSegment("all"); setBranchSpan(""); setEquipment(""); setMonthActivity(""); setAccountStatus(""); chooseTab("customers", { scroll: true }); }}>
                        <span className="db-stat-label">Customers</span>
                        <span className="db-stat-value">{statValue(metrics.customers, fmtQty)}</span>
                        <span className="db-stat-sub">{ready && book ? `${fmtQty(book.repeatCustomers)} repeat · ${fmtQty(book.oneTimeCustomers)} one-time` : monthLabel}</span>
                    </button>
                    <button type="button" className={`db-stat-card cm-stat${tab === "customers" && segment === "followup" ? " is-on" : ""}`} onClick={() => { setSegment("followup"); chooseTab("customers", { scroll: true }); }}>
                        <span className="db-stat-label">Follow-up</span>
                        <span className="db-stat-value">{ready && book ? fmtQty(book.quietCustomers) : statValue(metrics.quietCustomers, fmtQty)}</span>
                        <span className="db-stat-sub">{ready && book ? `${fmtMoney(book.quietSales)} · past ${quietDays} days` : `No invoice in ${quietDays} days`}</span>
                    </button>
                    <button type="button" className={`db-stat-card cm-stat${tab === "customers" && segment === "stopped" ? " is-on" : ""}`} onClick={() => { setSegment("stopped"); chooseTab("customers", { scroll: true }); }}>
                        <span className="db-stat-label">Stopped returning</span>
                        <span className="db-stat-value">{ready && book ? fmtQty(book.repeatQuiet) : statValue(0, fmtQty)}</span>
                        <span className="db-stat-sub">{ready && book ? `${fmtMoney(book.repeatQuietSales)} from repeat buyers` : "Repeat buyers past the follow-up line"}</span>
                    </button>
                    <button type="button" className={`db-stat-card cm-stat${tab === "customers" && monthActivity === "quiet" ? " is-on" : ""}`} onClick={() => { setMonthActivity("quiet"); setPage(1); chooseTab("customers", { scroll: true }); }}>
                        <span className="db-stat-label">{latestMonthLabel ? `No order in ${latestMonthLabel}` : "No order in the latest month"}</span>
                        <span className="db-stat-value">{ready && latestMonth ? fmtQty(missedLatestMonth) : statValue(0, fmtQty)}</span>
                        <span className="db-stat-sub">{latestMonthLabel ? `Last completed order is before ${latestMonthLabel}` : "Waiting for a saved month"}</span>
                    </button>
                    <button type="button" className={`db-stat-card cm-stat${tab === "customers" && branchSpan === "many" ? " is-on" : ""}`} onClick={() => { setBranchSpan("many"); setPage(1); chooseTab("customers", { scroll: true }); }}>
                        <span className="db-stat-label">Several branches</span>
                        <span className="db-stat-value">{ready ? fmtQty(severalBranches) : statValue(0, fmtQty)}</span>
                        <span className="db-stat-sub">Outside customers on more than one order series</span>
                    </button>
                    </div>
                </section>
                <section className="cm-stat-group" aria-label="Equipment and supplies">
                    <h2>Equipment and supplies</h2>
                    <div className="db-stats">
                    <button type="button" className={`db-stat-card cm-stat${tab === "machines" && machineMode === "unsold" ? " is-on" : ""}`} onClick={() => { setMachineMode("unsold"); chooseTab("machines", { scroll: true }); }}>
                        <span className="db-stat-label">Machines not sold</span>
                        <span className="db-stat-value">{linesFailed ? "—" : linesReady ? fmtQty(machines?.metrics?.unsold) : "…"}</span>
                        <span className="db-stat-sub">{linesFailed ? "Machine sales did not load" : linesReady ? `${fmtQty(machines?.metrics?.sold)} of ${fmtQty(machines?.metrics?.machines)} sold` : "Loading machine sales"}</span>
                    </button>
                    <button type="button" className={`db-stat-card cm-stat${tab === "customers" && equipment === "none" ? " is-on" : ""}`} onClick={() => { setEquipment("none"); setPage(1); chooseTab("customers", { scroll: true }); }}>
                        <span className="db-stat-label">No machine</span>
                        <span className="db-stat-value">{linesFailed ? "—" : noMachine == null ? "…" : fmtQty(noMachine)}</span>
                        <span className="db-stat-sub">{linesFailed ? "Machine sales did not load" : linesReady ? "Ordered, with no machine on the saved lines" : "Loading machine sales"}</span>
                    </button>
                    <button type="button" className={`db-stat-card cm-stat${tab === "analysis" && supplyKind === "consumables" ? " is-on" : ""}`} onClick={() => openSupplies("consumables")}>
                        <span className="db-stat-label">Consumables</span>
                        <span className="db-stat-value">{supplySummary ? fmtMoney(supplySummary.consumables.amount) : "…"}</span>
                        <span className="db-stat-sub">{supplySummary ? `Ink ${fmtMoney(supplySummary.ink.amount)} · film and paper ${fmtMoney(supplySummary.media.amount)}${linesFailed ? "" : ` · ${fmtQty(supplySummary.consumables.missing)} owners missing some`}` : "Loading ink, film, and paper"}</span>
                    </button>
                    <button type="button" className={`db-stat-card cm-stat${tab === "analysis" && supplyKind === "parts" ? " is-on" : ""}`} onClick={() => openSupplies("parts")}>
                        <span className="db-stat-label">Parts</span>
                        <span className="db-stat-value">{supplySummary ? fmtMoney(supplySummary.parts.amount) : "…"}</span>
                        <span className="db-stat-sub">{supplySummary ? (linesFailed ? "Owner check needs machine sales" : `${fmtQty(supplySummary.parts.missing)} machine owners have no parts on the saved lines`) : "Loading print heads, nozzles, and tubes"}</span>
                    </button>
                    <button type="button" className={`db-stat-card cm-stat${tab === "analysis" && supplySummary?.leading && supplyKind === supplySummary.leading.kind && supplyKind !== "parts" && supplyKind !== "consumables" ? " is-on" : ""}`} onClick={() => supplySummary?.leading && openSupplies(supplySummary.leading.kind)}>
                        <span className="db-stat-label">Leading supply</span>
                        <span className="db-stat-value is-name">{supplySummary?.leading ? supplySummary.leading.label : (linesReady && suppliesReady ? "—" : "…")}</span>
                        <span className="db-stat-sub">{supplySummary?.leading ? (linesFailed ? fmtMoney(supplySummary.leading.amount) : `${fmtMoney(supplySummary.leading.amount)} · ${fmtQty(supplySummary.missingAny)} owners missing a supply`) : "Ink, film, paper, or parts"}</span>
                    </button>
                    </div>
                </section>
                </div>

                <div className={`cm-filter-board${tab === "customers" ? "" : " is-single"}`} aria-label="List filters">
                    {tab === "customers" ? (
                    <section>
                        <h2>Customer list</h2>
                        <div className="cm-filter-row">
                            <div className="cm-filter">
                                <span>Customers</span>
                                <select
                                    value={segment}
                                    aria-label="Customer group"
                                    onChange={(event) => {
                                        setSegment(event.target.value);
                                        setPage(1);
                                        chooseTab("customers", { scroll: tab !== "customers" });
                                    }}
                                >
                                    <option value="all">All customers</option>
                                    <option value="followup">Follow-up</option>
                                    <option value="stopped">Stopped returning</option>
                                    <option value="repeat">Repeat buyers</option>
                                    <option value="once">One-time</option>
                                </select>
                            </div>
                            <div className="cm-filter">
                                <span>Follow-up after</span>
                                <select
                                    value={quietDays}
                                    aria-label="Follow-up after"
                                    onChange={(event) => setQuietDays(Number(event.target.value) || 45)}
                                >
                                    <option value={30}>30 days</option>
                                    <option value={45}>45 days</option>
                                    <option value={60}>60 days</option>
                                    <option value={90}>90 days</option>
                                </select>
                            </div>
                            {latestMonthLabel ? (
                                <div className="cm-filter">
                                    <span>In {latestMonthLabel}</span>
                                    <select
                                        value={monthActivity}
                                        aria-label={`Orders in ${latestMonthLabel}`}
                                        onChange={(event) => {
                                            setMonthActivity(event.target.value);
                                            setPage(1);
                                            chooseTab("customers", { scroll: tab !== "customers" });
                                        }}
                                    >
                                        <option value="">Any last order</option>
                                        <option value="bought">Last order in {latestMonthLabel}</option>
                                        <option value="quiet">No order in {latestMonthLabel}</option>
                                    </select>
                                </div>
                            ) : null}
                            <div className="cm-filter">
                                <span>Branch series</span>
                                <select
                                    value={branchSpan}
                                    aria-label="How many branch series"
                                    onChange={(event) => {
                                        setBranchSpan(event.target.value);
                                        setPage(1);
                                        chooseTab("customers", { scroll: tab !== "customers" });
                                    }}
                                >
                                    <option value="">Any number of series</option>
                                    <option value="one">One branch series</option>
                                    <option value="many">More than one series</option>
                                </select>
                            </div>
                            <div className="cm-filter">
                                <span>Equipment</span>
                                <select
                                    value={equipment}
                                    aria-label="Machine purchase"
                                    onChange={(event) => {
                                        setEquipment(event.target.value);
                                        setPage(1);
                                        chooseTab("customers", { scroll: tab !== "customers" });
                                    }}
                                >
                                    <option value="">Machines or supplies</option>
                                    <option value="machine">Bought a machine</option>
                                    <option value="none">No machine on the saved lines</option>
                                </select>
                            </div>
                            {accountStatuses.length > 1 ? (
                                <div className="cm-filter">
                                    <span>Status</span>
                                    <select
                                        value={accountStatus}
                                        aria-label="Account status"
                                        onChange={(event) => {
                                            setAccountStatus(event.target.value);
                                            setPage(1);
                                            chooseTab("customers", { scroll: tab !== "customers" });
                                        }}
                                    >
                                        <option value="">All statuses</option>
                                        {accountStatuses.map((status) => (
                                            <option key={status} value={status}>{status}</option>
                                        ))}
                                    </select>
                                </div>
                            ) : null}
                        </div>
                    </section>
                    ) : null}
                    {tab === "analysis" ? (
                    <section>
                        <h2>This reading</h2>
                        <div className="cm-filter-row">
                            <div className="cm-filter">
                                <span>Follow-up after</span>
                                <select
                                    value={quietDays}
                                    aria-label="Follow-up after"
                                    onChange={(event) => setQuietDays(Number(event.target.value) || 45)}
                                >
                                    <option value={30}>30 days</option>
                                    <option value={45}>45 days</option>
                                    <option value={60}>60 days</option>
                                    <option value={90}>90 days</option>
                                </select>
                            </div>
                            <div className="cm-filter">
                                <span>Supplies</span>
                                <select
                                    value={supplyKind}
                                    aria-label="Parts and consumables"
                                    onChange={(event) => openSupplies(event.target.value)}
                                >
                                    <option value="all">Parts and consumables</option>
                                    <option value="consumables">Consumables</option>
                                    <option value="ink">Ink</option>
                                    <option value="media">Film, paper, and powder</option>
                                    <option value="parts">Parts</option>
                                </select>
                            </div>
                        </div>
                        <p className="cm-note">Follow-up days change who counts as quiet. Supplies chooses the gap list. Year, branch, month, and item class set the whole selection.</p>
                    </section>
                    ) : null}
                    {tab === "orders" ? (
                    <section>
                        <h2>This list</h2>
                        <p className="cm-note">Invoices from the Customer Product Report for {year}, {selectionLabel.toLowerCase()}, {monthLabel.toLowerCase()}{selectedClasses.length ? `, ${classLabel.toLowerCase()}` : ""}. Search matches the invoice, customer, product, or item class. Open a row for its lines.</p>
                    </section>
                    ) : null}
                    {tab === "machines" ? (
                    <section>
                        <h2>This list</h2>
                        <p className="cm-note">Catalog, by client, not sold, and supplies only are on the list. Family narrows it. Year, branch, month, and item class still apply.</p>
                    </section>
                    ) : null}
                </div>

                <div id="cm-work">
                <p className="cm-intro">{currentTab.hint}</p>
                <details className="cm-guide" data-tour="cm-guide">
                    <summary>How to read this page</summary>
                    <ol>
                        <li><strong>Year, branch, month, and item class</strong> stay at the top and change every total. A branch is the selling branch on the Customer Product Report, such as Tacloban. Clear filters puts the whole saved year back.</li>
                        <li><strong>The cards</strong> are grouped as sales, customers, and equipment. Click one to open that list. The highlighted card is the list you are on.</li>
                        <li><strong>Filters under the cards</strong> match the tab you are on. Customer filters shape the customer list. On Analysis, follow-up days and the supply choice change that reading. Year, branch, month, and item class change every total.</li>
                        <li><strong>Orders</strong> are invoices from the Customer Product Report, newest first. Open a row for the product, price, discount, and item class.</li>
                        <li><strong>Machines</strong> compares the equipment list with the machines customers bought on the saved lines.</li>
                        <li><strong>Analysis</strong> reads the whole selection, then one customer. The links under the guide jump to the overview, that customer, the months, or the supply gap. Search at the top switches the customer and does not change the totals. Previous and next walk the ranking.</li>
                        <li><strong>Sync</strong> checks the Customer Product Report in Acumatica, one month at a time, and saves only the months that have new rows.</li>
                    </ol>
                </details>
                {error ? <p className="cm-error">{error}</p> : null}

                {!ready && !error ? <p className="cm-empty">Loading {year}. Customers and totals appear when the saved year is ready.</p> : null}

                {ready && !metrics.orders && tab !== "machines" ? (
                    <div className="cm-empty-state">
                        <h2>{yearOrders ? "Nothing in this branch or month" : `No sales saved for ${year}`}</h2>
                        <p>
                            {yearOrders
                                ? "Clear the branch or month to see the rest of the saved year."
                                : "Sync checks the Customer Product Report in Acumatica, one month at a time. Customers, orders, machines, and analysis all read the saved report."}
                        </p>
                    </div>
                ) : null}

                {showWork && tab === "analysis" ? (
                    <>
                        <nav className="cm-jumps" aria-label="Analysis sections">
                            <button type="button" onClick={() => jumpTo("cm-overview")}>Overview</button>
                            <button type="button" onClick={() => jumpTo("cm-customer")}>One customer</button>
                            <button type="button" onClick={() => jumpTo("cm-months")}>Months and machines</button>
                            <button type="button" onClick={() => jumpTo("cm-supplies")}>What they did not buy</button>
                        </nav>
                        <BookBrief
                            brief={book}
                            fmtMoney={fmtMoney}
                            fmtQty={fmtQty}
                            branchName={showBranch}
                            onOpenCustomer={openCustomer}
                            onSelectBranch={(branchId) => {
                                setSelected([branchId]);
                                setPage(1);
                                setMenuOpen(false);
                            }}
                        />
                        <article className="cm-panel cm-profile-pick cm-jump-target" id="cm-customer">
                            <header>
                                <h3>{profile?.customerName || "One customer"}</h3>
                                <p>Saved orders, the account record, and item lines where those lines were saved. Search at the top switches the customer. It does not change the totals.</p>
                            </header>
                            <div className="cm-profile-nav">
                                <button type="button" onClick={() => stepCustomer(-1)} disabled={focusIndex <= 0}>Previous</button>
                                <span>{focusIndex >= 0 ? `${focusIndex + 1} of ${fmtQty(shownCustomers.length)}` : "—"} · largest sales first</span>
                                <button type="button" onClick={() => stepCustomer(1)} disabled={focusIndex < 0 || focusIndex >= shownCustomers.length - 1}>Next</button>
                            </div>
                            <CustomerProfile
                                profile={profile}
                                loading={Boolean(focusId) && profileLoading && !profile}
                                error={profileError}
                                orders={focusLoaded ? (focusLoaded.orders || []) : null}
                                orderCount={focusLoaded?.orderCount || 0}
                                onOpenOrder={openOrder}
                                fmtMoney={fmtMoney}
                                fmtQty={fmtQty}
                                fmtDate={fmtDate}
                                branchName={showBranch}
                            />
                        </article>
                        <AnalysisBoard
                            analysis={analysis}
                            months={payload?.months || []}
                            chartsOnly
                            quietDays={quietDays}
                            loadingMachines={!machineSalesReady}
                            fmtMoney={fmtMoney}
                            fmtQty={fmtQty}
                            branchName={showBranch}
                        />
                        <GapBoard
                            customers={[...(payload?.houseAccounts || []), ...shownCustomers]}
                            coverage={machines}
                            purchases={scopedSupplies}
                            year={year}
                            months={payload?.months || []}
                            loading={!linesReady || !suppliesReady}
                            warning={supplyWarning || (linesFailed ? "Machine sales did not load, so this list cannot tell who owns a machine." : "")}
                            fmtMoney={fmtMoney}
                            fmtQty={fmtQty}
                            onOpenCustomer={openCustomer}
                            supplyKind={supplyKind}
                        />
                    </>
                ) : null}

                {tab === "machines" && (ready || catalog.length > 0) ? (
                    <MachineBoard
                        coverage={machines}
                        loading={!linesReady}
                        salesKnown={machineSalesReady}
                        names={ready ? names : {}}
                        orderCustomers={shownCustomers}
                        query={query}
                        mode={machineMode}
                        family={machineFamily}
                        onFamily={setMachineFamily}
                        onMode={setMachineMode}
                        fmtMoney={fmtMoney}
                        fmtQty={fmtQty}
                        fmtDate={fmtDate}
                        error={linesFailed ? "Machine sales did not load, so sold and not sold are left blank." : ""}
                        onOpenCustomer={openCustomer}
                    />
                ) : null}

                {showWork && tab === "customers" ? (
                    <div data-tour="main-table">
                        <div className="cm-section-head">
                            <p className="cm-note">
                                {branchSpan === "many" ? "Orders on more than one branch series. " : ""}
                                {branchSpan === "one" ? "Orders on one branch series. " : ""}
                                {equipment && !linesReady ? "Machine sales are still loading, so the equipment filter is not applied yet. " : ""}
                                {equipment && linesFailed ? "Machine sales did not load, so the equipment filter is not applied. " : ""}
                                {equipment === "machine" && machineSalesReady ? "Bought a machine on the saved lines. " : ""}
                                {equipment === "none" && machineSalesReady ? "No machine on the saved lines. " : ""}
                                {monthActivity === "bought" && latestMonthLabel ? `Last order is in ${latestMonthLabel}. ` : ""}
                                {monthActivity === "quiet" && latestMonthLabel ? `Last order is before ${latestMonthLabel}. ` : ""}
                                {segment === "followup"
                                    ? `Longest time since the last completed order first. Follow-up means more than ${quietDays} days.`
                                    : segment === "stopped"
                                        ? `Repeat buyers with no completed order in ${quietDays} days, largest earlier sales first.`
                                        : segment === "repeat"
                                            ? "Customers with two or more completed orders, largest sales first."
                                            : segment === "once"
                                                ? "Customers with one completed order in this selection."
                                                : "Largest sales first. Open a row for that customer's analysis and orders."}
                            </p>
                        </div>
                        <div className="db-table-wrap">
                            <table className="db-table db-table--fit cm-customer-table">
                                <thead>
                                    <tr>
                                        <th>Customer</th>
                                        <th>Branches</th>
                                        <th>Last order</th>
                                        <th className="cm-num">Days</th>
                                        <th className="cm-num">Orders</th>
                                        <th className="cm-num">Amount</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {pageRows.length === 0 ? (
                                        <tr><td colSpan={6}>{query.trim() ? `No customer matches “${query.trim()}”.` : "No customers in this group."}</td></tr>
                                    ) : null}
                                    {pageRows.map((row) => (
                                        <tr key={row.customerId} className="cm-row" onClick={() => openCustomer(row)}>
                                            <td>
                                                <div className="cm-person">
                                                    <strong>{row.customerName || "No name saved"}</strong>
                                                    {row.customerStatus || (row.customerId && row.customerId !== row.customerName) ? (
                                                        <span>{[row.customerId !== row.customerName ? row.customerId : "", row.customerStatus].filter(Boolean).join(" · ")}</span>
                                                    ) : null}
                                                    <span className="cm-person-tags">
                                                        <em className={`cm-badge ${row.orders >= 2 ? "is-repeat" : "is-once"}`}>{row.orders >= 2 ? "Repeat" : "One-time"}</em>
                                                        {(row.orderTypes || []).map((type) => <em key={type} className="cm-badge">{orderTypeLabel(type)}</em>)}
                                                        {customerIsQuiet(row, quietDays) ? <em className="cm-badge">Follow-up</em> : null}
                                                        {machineSalesReady ? (
                                                            <em className={`cm-badge ${machineBuyerIds.has(row.customerId) ? "is-machine" : "is-supply"}`}>
                                                                {machineBuyerIds.has(row.customerId) ? "Machine" : "Supplies only"}
                                                            </em>
                                                        ) : null}
                                                    </span>
                                                </div>
                                            </td>
                                            <td>{(row.branches || []).map(showBranch).join(", ") || "—"}</td>
                                            <td>{fmtDate(row.lastOrderDate)}</td>
                                            <td className="cm-num">
                                                <div className="cm-days">
                                                    <span>{row.daysSinceLastOrder ?? "—"}</span>
                                                </div>
                                            </td>
                                            <td className="cm-num">{fmtQty(row.orders)}</td>
                                            <td className="cm-num">{fmtMoney(row.orderTotal)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        <PaginationBar page={page} onPageChange={setPage} pageSize={PAGE_SIZE} totalCount={listedCustomers.length} itemLabel="customers" disabled={loading} />
                    </div>
                ) : null}

                {showWork && tab === "orders" ? (
                    <>
                        <p className="cm-note">{ordersState.loading ? "Loading this page of invoices…" : `${fmtQty(ordersState.total)} invoices, newest first. Open a row for the products.`}</p>
                        <div className="db-table-wrap">
                            <table className="db-table db-table--fit cm-order-table">
                                <thead>
                                    <tr>
                                        <th>Date</th>
                                        <th>Order</th>
                                        <th>Customer</th>
                                        <th>Branch</th>
                                        <th className="cm-num">Qty</th>
                                        <th className="cm-num">Amount</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {ordersState.rows.length === 0 ? (
                                        <tr><td colSpan={6}>{ordersState.loading ? "Loading invoices…" : orderQuery ? `No invoices match “${orderQuery}”.` : "No invoices in this year, branch, month, and item class."}</td></tr>
                                    ) : null}
                                    {ordersState.rows.map((row) => (
                                        <tr key={`${row.orderType}-${row.orderNbr}`} className="cm-row" onClick={() => openOrder(row)}>
                                            <td>{fmtDate(row.date)}</td>
                                            <td>{row.orderType ? `${row.orderType} ` : ""}{row.orderNbr}</td>
                                            <td>
                                                <div className="cm-person">
                                                    <strong>{row.customerName || row.customerId || "—"}</strong>
                                                    {row.customerName && row.customerName !== row.customerId ? <span>{row.customerId}</span> : null}
                                                </div>
                                            </td>
                                            <td>{(row.branchIds || []).map(showBranch).join(", ") || "—"}</td>
                                            <td className="cm-num">{fmtQty(row.qty)}</td>
                                            <td className="cm-num">{fmtMoney(row.amount)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        <PaginationBar page={page} onPageChange={setPage} pageSize={PAGE_SIZE} totalCount={ordersState.total} itemLabel="orders" disabled={ordersState.loading} />
                    </>
                ) : null}

                {detail ? (
                    <aside className="cm-detail" role="dialog" aria-label="Record detail">
                        <header>
                            <div>
                                <strong>{detail.kind === "order" ? detail.row.orderNbr : (detail.row.customerName || detail.row.customerId)}</strong>
                                <p>{detail.kind === "order" ? `${orderTypeLabel(detail.order?.orderType || detail.row.orderType)} · ${sourceText}` : `${sourceText}${(detail.row.orderTypes || []).length ? ` · ${(detail.row.orderTypes || []).map(orderTypeLabel).join(", ")}` : ""}`}</p>
                            </div>
                            <button type="button" onClick={() => setDetail(null)} aria-label="Close details">×</button>
                        </header>
                        {detailLoading ? <p className="cm-note">Loading…</p> : null}
                        {detailError ? <p className="cm-error">{detailError}</p> : null}
                        {detail.kind === "customer" ? (
                            <div className="cm-detail-body">
                                <CustomerProfile
                                    profile={openCustomerProfile}
                                    loading={profileLoading && !openCustomerData}
                                    error={!openCustomerData ? profileError : ""}
                                    orders={openCustomerData ? (openCustomerData.orders || []) : null}
                                    orderCount={openCustomerData?.orderCount || 0}
                                    onOpenOrder={openOrder}
                                    fmtMoney={fmtMoney}
                                    fmtQty={fmtQty}
                                    fmtDate={fmtDate}
                                    branchName={showBranch}
                                />
                            </div>
                        ) : null}
                        {detail.kind === "order" && detail.order ? (
                            <div className="cm-detail-body">
                                <dl className="cm-facts">
                                    <div><dt>Customer</dt><dd>{detail.order.customerName || names[detail.order.customerId]?.customerName || detail.order.customerId}</dd></div>
                                    <div><dt>Document</dt><dd>{orderTypeLabel(detail.order.orderType)} · {detail.order.status || "—"}</dd></div>
                                    <div><dt>Date</dt><dd>{fmtDate(detail.order.date)}</dd></div>
                                    <div><dt>Branch</dt><dd>{detail.order.branchName || showBranch(detail.order.branchId)}</dd></div>
                                    <div><dt>Total</dt><dd>{fmtMoney(detail.order.orderTotal)} · qty {fmtQty(detail.order.orderedQty)}</dd></div>
                                    {detail.order.salesperson ? <div><dt>Salesperson</dt><dd>{detail.order.salesperson}</dd></div> : null}
                                    {detail.order.createdBy ? <div><dt>Created by</dt><dd>{detail.order.createdBy}</dd></div> : null}
                                </dl>
                                <h3>Lines</h3>
                                <table className="db-table cm-line-table">
                                    <thead>
                                        <tr>
                                            <th>Product</th>
                                            <th>Item class</th>
                                            <th>Branch</th>
                                            <th className="cm-num">Price</th>
                                            <th className="cm-num">Qty</th>
                                            <th className="cm-num">Discount</th>
                                            <th className="cm-num">Amount</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {(detail.order.lines || []).map((line, index) => (
                                            <tr key={`${line.description}-${index}`}>
                                                <td>{line.description || line.inventoryId || "—"}</td>
                                                <td>{line.itemClass || line.inventoryId || "—"}</td>
                                                <td>{line.branchName || showBranch(line.branchId)}</td>
                                                <td className="cm-num">{fmtMoney(line.unitPrice)}</td>
                                                <td className="cm-num">{fmtQty(line.qty)}</td>
                                                <td className="cm-num">{Number(line.discountPercent) ? `${Number(line.discountPercent)}%` : "—"}</td>
                                                <td className="cm-num">{fmtMoney(line.amount)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        ) : null}
                    </aside>
                ) : null}

                </div>

                <CommandAssistant
                    context={{
                        year,
                        customers: shownCustomers,
                        metrics: ready ? (payload?.metrics || {}) : {},
                        branches: ready ? (payload?.branchTotals || []) : [],
                        months: ready ? (payload?.months || []) : [],
                        analysis: ready ? analysis : null,
                        machines,
                        quietDays,
                    }}
                    onApply={(action) => {
                        if (action.tab) setTab(action.tab);
                        if (action.segment) setSegment(action.segment);
                        if (action.machineMode) setMachineMode(action.machineMode);
                        if (action.query != null) setQuery(action.query);
                        setPage(1);
                    }}
                    onOpenCustomer={openCustomer}
                />
            </main>
        </div>
    );
}
