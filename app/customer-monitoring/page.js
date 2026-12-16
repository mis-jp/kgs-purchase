"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { fetchWithAuth } from "@/lib/api-client";
import PaginationBar from "@/components/PaginationBar";
import { customerMonitoringYears, isOwnBranchCustomer, orderTypeKind, orderTypeLabel, unpackBoard } from "@/lib/customer-monitoring";
import { buildBookBrief, buildCustomerAnalysis, buildCustomerProfile, buildPeopleReport, customerIsQuiet } from "@/lib/customer-analysis";
import { buildMachineCoverage } from "@/lib/machines";
import { buildSupplyGap, summarizeSupplies } from "@/lib/supply-gap";
import CommandAssistant from "@/components/customer-monitoring/CommandAssistant";
import PickerModal from "@/components/customer-monitoring/PickerModal";
import AnalysisBoard from "@/components/customer-monitoring/AnalysisBoard";
import BookBrief from "@/components/customer-monitoring/BookBrief";
import GapBoard from "@/components/customer-monitoring/GapBoard";
import { CloseIcon } from "@/components/customer-monitoring/FamilyMark";
import MachineBoard from "@/components/customer-monitoring/MachineBoard";
import PeopleBoard from "@/components/customer-monitoring/PeopleBoard";
import SalespersonBoard from "@/components/customer-monitoring/SalespersonBoard";
import SelectionInsights, { YearCompare } from "@/components/customer-monitoring/SelectionInsights";
import SummaryBoard from "@/components/customer-monitoring/SummaryBoard";
import { downloadCsv } from "@/lib/download-csv";
import "@/styles/dashboard.css";
import "@/styles/customer-monitoring.css";

const PAGE_SIZE = 25;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const TABS = [
    { id: "summary", label: "Summary", hint: "Cards, status, and charts for this selection. Open a card or a bar to go to that list." },
    { id: "customers", label: "Customers", hint: "Who bought in this selection, who came back, and who has gone quiet." },
    { id: "orders", label: "Orders", hint: "Invoices from the Customer Product Report, newest first. Open a row for the product, price, discount, and item class." },
    { id: "salesperson", label: "Salesperson", hint: "Salesperson and created by, ranked, with the clients under each name." },
    { id: "machines", label: "Machines", hint: "The equipment list compared with the machines customers actually bought." },
    { id: "analysis", label: "Analysis", hint: "One page at a time: overview, rankings, people, months, machines, or supplies." },
];
const ANALYSIS_PAGES = [
    { id: "overview", label: "Overview" },
    { id: "rankings", label: "Rankings" },
    { id: "people", label: "People" },
    { id: "months", label: "Months" },
    { id: "machines", label: "Machines" },
    { id: "supplies", label: "Supplies" },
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
    if (!id || id === "UNASSIGNED") return "No selling branch";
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

function SelectionMenu({ label, title, hint, open, onToggle, query, onQuery, onSelectAll, onClear, hideActions, empty, children }) {
    return (
        <PickerModal
            value={label}
            title={title || label}
            hint={hint}
            open={open}
            multiple={!hideActions}
            query={query}
            onQuery={onQuery}
            onSelectAll={onSelectAll}
            onClear={onClear}
            empty={empty}
            onOpenChange={(next) => {
                if (next !== open) onToggle();
            }}
        >
            {children}
        </PickerModal>
    );
}

export default function CustomerMonitoringPage() {
    const years = customerMonitoringYears();
    const [year, setYear] = useState(years[0]);
    const [selected, setSelected] = useState([]);
    const [selectedMonths, setSelectedMonths] = useState([]);
    const [tab, setTab] = useState("summary");
    const [analysisPage, setAnalysisPage] = useState("overview");
    const [segment, setSegment] = useState("all");
    const [accountStatus, setAccountStatus] = useState("");
    const [quietDays, setQuietDays] = useState(45);
    const [supplyKind, setSupplyKind] = useState("all");
    const [machineFamily, setMachineFamily] = useState("");
    const [monthActivity, setMonthActivity] = useState("");
    const [branchSpan, setBranchSpan] = useState("");
    const [equipment, setEquipment] = useState("");
    const [machineMode, setMachineMode] = useState("machines");
    const [figure, setFigure] = useState("");
    const [yearCompare, setYearCompare] = useState({ key: "", value: [] });
    const [pickedCompareYears, setPickedCompareYears] = useState(null);
    const [moreFilters, setMoreFilters] = useState(false);
    const [sortKey, setSortKey] = useState("amount");
    const [sortDir, setSortDir] = useState("desc");
    const [query, setQuery] = useState("");
    const [page, setPage] = useState(1);
    const [menuOpen, setMenuOpen] = useState(false);
    const [yearOpen, setYearOpen] = useState(false);
    const [monthOpen, setMonthOpen] = useState(false);
    const [branchQuery, setBranchQuery] = useState("");
    const [monthQuery, setMonthQuery] = useState("");
    const [selectedClasses, setSelectedClasses] = useState([]);
    const [classOpen, setClassOpen] = useState(false);
    const [classQuery, setClassQuery] = useState("");
    const [selectedTypes, setSelectedTypes] = useState([]);
    const [typeOpen, setTypeOpen] = useState(false);
    const [typeQuery, setTypeQuery] = useState("");
    const [filtersReady, setFiltersReady] = useState(false);
    const [loading, setLoading] = useState(true);
    const [peopleClients, setPeopleClients] = useState(null);
    const [error, setError] = useState("");
    const [payload, setPayload] = useState(null);
    const [ordersState, setOrdersState] = useState({ rows: [], total: 0, loading: false });
    const [orderQuery, setOrderQuery] = useState("");
    const [detail, setDetail] = useState(null);
    const [detailLoading, setDetailLoading] = useState(false);
    const [detailError, setDetailError] = useState("");
    const [focusId, setFocusId] = useState("");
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
    const filterKey = `${year}|${selected.join(",")}|${selectedMonths.join(",")}|${selectedClasses.join("|")}|${selectedTypes.join("|")}`;
    const [boardKey, setBoardKey] = useState(filterKey);
    if (filtersReady && boardKey !== filterKey) {
        setBoardKey(filterKey);
        setLoading(true);
    }
    const urlReady = useRef(false);

    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const allowedYears = customerMonitoringYears();
        const nextYear = Number(params.get("year"));
        if (allowedYears.includes(nextYear)) setYear(nextYear);
        const nextTab = params.get("tab");
        if (TABS.some((item) => item.id === nextTab)) setTab(nextTab);
        const nextAnalysis = params.get("analysis");
        if (ANALYSIS_PAGES.some((item) => item.id === nextAnalysis)) setAnalysisPage(nextAnalysis);
        if (params.get("branch")) setSelected(params.get("branch").split(",").map((item) => item.trim()).filter(Boolean));
        if (params.get("months")) setSelectedMonths(params.get("months").split(",").map((item) => item.trim()).filter(Boolean));
        if (params.get("itemClass")) setSelectedClasses(params.get("itemClass").split(",").map((item) => item.trim()).filter(Boolean));
        if (params.get("orderType")) setSelectedTypes(params.get("orderType").split(",").map((item) => item.trim()).filter(Boolean));
        const days = Number(params.get("quietDays"));
        if ([30, 45, 60, 90].includes(days)) setQuietDays(days);
        if (params.get("customer")) {
            const customerId = params.get("customer");
            setFocusId(customerId);
            setDetail({ kind: "customer", row: { customerId } });
        }
        urlReady.current = false;
        setFiltersReady(true);
    }, []);

    useEffect(() => {
        if (!urlReady.current) {
            urlReady.current = true;
            return;
        }
        const params = new URLSearchParams();
        params.set("year", String(year));
        if (tab !== "summary") params.set("tab", tab);
        if (tab === "analysis" && analysisPage !== "overview") params.set("analysis", analysisPage);
        if (selected.length) params.set("branch", selected.join(","));
        if (selectedMonths.length) params.set("months", selectedMonths.join(","));
        if (selectedClasses.length) params.set("itemClass", selectedClasses.join(","));
        if (selectedTypes.length) params.set("orderType", selectedTypes.join(","));
        if (quietDays !== 45) params.set("quietDays", String(quietDays));
        const sharingCustomer = detail?.kind === "customer";
        if (sharingCustomer && (detail?.row?.customerId || focusId)) params.set("customer", detail?.row?.customerId || focusId);
        const next = `${window.location.pathname}?${params.toString()}`;
        if (`${window.location.pathname}${window.location.search}` !== next) {
            window.history.replaceState(null, "", next);
        }
    }, [year, tab, analysisPage, selected, selectedMonths, selectedClasses, selectedTypes, quietDays, focusId, detail]);

    useEffect(() => {
        if (!filtersReady) return undefined;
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
                setPayload(unpackBoard(data));
                setError("");
                setLoading(false);
            })
            .catch((err) => {
                if (controller.signal.aborted || err?.name === "AbortError") return;
                setError(friendlyLoadError(err.message, "Could not load the Customer Product Report."));
                setLoading(false);
            });
        return () => controller.abort();
    }, [filtersReady, filterKey, year, selected, selectedMonths]);

    const otherYears = years.filter((item) => item !== year);
    const previousYear = otherYears.find((item) => item < year) || null;
    const activeCompareYears = (pickedCompareYears ?? (previousYear ? [previousYear] : []))
        .filter((item) => otherYears.includes(item));
    const compareKey = `${filterKey}|${activeCompareYears.join(",")}`;

    useEffect(() => {
        setPickedCompareYears((current) => (current ? current.filter((item) => item !== year) : current));
    }, [year]);

    useEffect(() => {
        if (!filtersReady || loading) return undefined;
        if ((!figure && tab !== "analysis" && tab !== "summary") || !activeCompareYears.length || yearCompare.key === compareKey) return undefined;
        const controller = new AbortController();
        const params = new URLSearchParams({ year: String(year), view: "compare", against: activeCompareYears.join(",") });
        if (selected.length) params.set("branch", selected.join(","));
        if (selectedMonths.length) params.set("months", selectedMonths.join(","));
        if (selectedClasses.length) params.set("itemClass", selectedClasses.join(","));
        if (selectedTypes.length) params.set("orderType", selectedTypes.join(","));
        fetchWithAuth(`/api/customer-monitoring?${params}`, { signal: controller.signal })
            .then(async (res) => {
                const data = await res.json().catch(() => ({}));
                if (controller.signal.aborted) return;
                const compares = res.ok ? (data.compares || (data.compare ? [data.compare] : [])) : [];
                setYearCompare({ key: compareKey, value: compares });
            })
            .catch((err) => {
                if (controller.signal.aborted || err?.name === "AbortError") return;
                setYearCompare({ key: compareKey, value: [] });
            });
        return () => controller.abort();
    }, [filtersReady, loading, figure, tab, compareKey, yearCompare.key]);

    useEffect(() => {
        const timer = setTimeout(() => setOrderQuery(query.trim()), 250);
        return () => clearTimeout(timer);
    }, [query]);

    useEffect(() => {
        if (!filtersReady || tab !== "orders") return undefined;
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
    }, [filtersReady, tab, year, selected, selectedMonths, selectedClasses, selectedTypes, page, orderQuery]);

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

    const linesYearRef = useRef("");
    const suppliesYearRef = useRef("");

    useEffect(() => {
        if (!filtersReady) {
            linesYearRef.current = "";
            setLinesReady(false);
            return undefined;
        }
        if (linesYearRef.current !== String(year)) {
            setMachineLines([]);
            setLinesReady(false);
        }
        if (loading || linesYearRef.current === String(year)) return undefined;
        const controller = new AbortController();
        const requested = String(year);
        setLinesFailed(false);
        fetchWithAuth(`/api/customer-monitoring/lines?year=${year}`, { signal: controller.signal })
            .then(async (res) => {
                const data = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(data.message || "Could not load machine sales.");
                if (controller.signal.aborted) return;
                setMachineLines(data.lines || []);
                linesYearRef.current = requested;
                setLinesFailed(false);
                setLinesReady(true);
            })
            .catch((err) => {
                if (controller.signal.aborted || err?.name === "AbortError") return;
                setMachineLines([]);
                linesYearRef.current = requested;
                setLinesFailed(true);
                setLinesReady(true);
            });
        return () => controller.abort();
    }, [filtersReady, loading, year]);

    useEffect(() => {
        if (!filtersReady) {
            suppliesYearRef.current = "";
            setSuppliesReady(false);
            return undefined;
        }
        if (suppliesYearRef.current !== String(year)) {
            setSupplyRows([]);
            setSuppliesReady(false);
        }
        if (loading || suppliesYearRef.current === String(year)) return undefined;
        const controller = new AbortController();
        const requested = String(year);
        setSupplyWarning("");
        fetchWithAuth(`/api/customer-monitoring/supplies?year=${year}`, { signal: controller.signal })
            .then(async (res) => {
                const data = await res.json().catch(() => ({}));
                if (controller.signal.aborted) return;
                setSupplyRows(data.purchases || []);
                setSupplyWarning(data.message || "");
                suppliesYearRef.current = requested;
                setSuppliesReady(true);
            })
            .catch((err) => {
                if (controller.signal.aborted || err?.name === "AbortError") return;
                setSupplyRows([]);
                setSupplyWarning(err.message || "Could not load ink, parts, and media.");
                suppliesYearRef.current = requested;
                setSuppliesReady(true);
            });
        return () => controller.abort();
    }, [filtersReady, loading, year]);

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
        return rows.filter((row) => `${row.customerId} ${row.customerName || ""} ${row.salespeople || ""} ${row.createdBy || ""}`.toLowerCase().includes(needle));
    }, [customers, segment, query, accountStatus, quietDays, monthActivity, latestMonth, branchSpan]);

    const scopedLines = useMemo(() => {
        const pickedMonths = new Set(selectedMonths);
        const pickedBranches = new Set(selected);
        const pickedClasses = new Set(selectedClasses.map((item) => item.toLowerCase()));
        const pickedTypes = new Set(selectedTypes.map((value) => orderTypeKind(value)));
        return machineLines.filter((line) => {
            if (pickedMonths.size && !pickedMonths.has(String(line.date).slice(5, 7))) return false;
            if (pickedBranches.size && !pickedBranches.has(String(line.branchId || "").toUpperCase())) return false;
            if (pickedClasses.size && !pickedClasses.has(String(line.reportClass || line.itemClass || "").toLowerCase())) return false;
            if (pickedTypes.size && !pickedTypes.has(orderTypeKind(line.orderType))) return false;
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
    const sortedCustomers = useMemo(() => {
        const rows = [...listedCustomers];
        const dir = sortDir === "asc" ? 1 : -1;
        rows.sort((a, b) => {
            if (sortKey === "name") return dir * String(a.customerName || a.customerId).localeCompare(String(b.customerName || b.customerId));
            if (sortKey === "days") return dir * ((Number(a.daysSinceLastOrder) || 0) - (Number(b.daysSinceLastOrder) || 0));
            if (sortKey === "orders") return dir * ((Number(a.orders) || 0) - (Number(b.orders) || 0));
            if (sortKey === "branches") return dir * ((a.branches || []).length - (b.branches || []).length);
            if (sortKey === "date") return dir * String(a.lastOrderDate || "").localeCompare(String(b.lastOrderDate || ""));
            if (sortKey === "salesperson") return dir * String(a.salespeople || "").localeCompare(String(b.salespeople || ""));
            if (sortKey === "createdBy") return dir * String(a.createdBy || "").localeCompare(String(b.createdBy || ""));
            return dir * ((Number(a.orderTotal) || 0) - (Number(b.orderTotal) || 0));
        });
        return rows;
    }, [listedCustomers, sortKey, sortDir]);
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
        const pickedTypes = new Set(selectedTypes.map((value) => orderTypeKind(value)));
        return supplyRows.filter((line) => {
            const month = String(line.month || line.lastDate || "").slice(0, 7);
            if (pickedMonths.size && !pickedMonths.has(month)) return false;
            if (pickedBranches.size && !pickedBranches.has(String(line.branchId || "").toUpperCase())) return false;
            if (pickedClasses.size && !pickedClasses.has(String(line.reportClass || line.itemClass || "").toLowerCase())) return false;
            if (pickedTypes.size && !pickedTypes.has(orderTypeKind(line.orderType))) return false;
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
        }, machines, { quietDays });
    }, [payload, machines, quietDays]);

    const book = useMemo(() => {
        if (!payload?.metrics) return null;
        return buildBookBrief({
            customers: payload.customers || [],
            houseAccounts: payload.houseAccounts || [],
            months: payload.months || [],
            branches: payload.branchTotals || [],
            year,
            asOf: payload.window?.endDate || "",
            coverage: (selected.length || selectedClasses.length || selectedTypes.length) ? null : (payload.coverage || []),
            monthKeys: selectedMonths,
            quietDays,
        }, machineSalesReady ? machines : null);
    }, [payload, machines, machineSalesReady, year, selectedMonths, selected, selectedClasses, selectedTypes, quietDays]);

    const people = useMemo(() => buildPeopleReport({
        salespeople: payload?.salespeople || [],
        creators: payload?.creators || [],
        salespersonClients: peopleClients?.salespersonClients || payload?.salespersonClients || [],
        creatorClients: peopleClients?.creatorClients || payload?.creatorClients || [],
        coverage: payload?.peopleCoverage || null,
    }), [payload, peopleClients]);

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
    const selectionLabel = selectionLabelFor(selected, branchChoices.length, "All selling branches", selected.length === 1 ? showBranch(selected[0]) : "");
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
    const needPeople = tab === "salesperson" || figure === "people" || (tab === "analysis" && analysisPage === "people");

    useEffect(() => {
        setPeopleClients(null);
    }, [filterKey]);

    useEffect(() => {
        if (!filtersReady || !ready || !needPeople) return undefined;
        const controller = new AbortController();
        const params = new URLSearchParams({ year: String(year), view: "people" });
        if (selected.length) params.set("branch", selected.join(","));
        if (selectedMonths.length) params.set("months", selectedMonths.join(","));
        if (selectedClasses.length) params.set("itemClass", selectedClasses.join(","));
        if (selectedTypes.length) params.set("orderType", selectedTypes.join(","));
        fetchWithAuth(`/api/customer-monitoring?${params}`, { signal: controller.signal })
            .then(async (res) => {
                const data = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(data.message || "Could not load salesperson clients.");
                if (controller.signal.aborted) return;
                setPeopleClients({
                    salespersonClients: data.salespersonClients || [],
                    creatorClients: data.creatorClients || [],
                });
            })
            .catch((err) => {
                if (controller.signal.aborted || err?.name === "AbortError") return;
                setPeopleClients({ salespersonClients: [], creatorClients: [] });
            });
        return () => controller.abort();
    }, [filtersReady, ready, needPeople, filterKey, year, selected, selectedMonths, selectedClasses, selectedTypes]);
    const pageRows = sortedCustomers.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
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
    const wantCustomerGap = detail?.kind === "customer";
    const supplySummary = useMemo(() => {
        if (!linesReady || !suppliesReady) return null;
        return summarizeSupplies({ coverage: machines, purchases: scopedSupplies });
    }, [linesReady, suppliesReady, machines, scopedSupplies]);
    const supplyGap = useMemo(() => {
        if (!wantCustomerGap || !linesReady || !suppliesReady || !shownCustomers.length) return null;
        return buildSupplyGap({ customers: shownCustomers, coverage: machines, purchases: scopedSupplies });
    }, [wantCustomerGap, linesReady, suppliesReady, shownCustomers, machines, scopedSupplies]);

    useEffect(() => {
        if (!ready || !focusId) return;
        const match = customers.find((row) => String(row.customerId).toLowerCase() === String(focusId).toLowerCase());
        if (match && match.customerId !== focusId) setFocusId(match.customerId);
    }, [ready, customers, focusId]);

    const profileWanted = detail?.kind === "customer";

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
    const statusLine = !ready && !error
        ? `Loading customers for ${year}…`
        : ready && payload?.restricted
            ? payload.message
            : ready && (metrics.orders || yearOrders)
                ? `${year} · ${sourceText} · ${fmtQty(metrics.orders)} invoices in this selection${yearOrders !== metrics.orders ? ` · ${fmtQty(yearOrders)} on file for the year` : ""}${payload?.syncedAt ? ` · saved ${savedWhen(payload.syncedAt)}` : ""}.`
                : ready
                    ? `No ${recordSource === "SO" ? "completed sales orders" : "Customer Product Report rows"} are saved for ${year}.`
                    : (error || `Could not load the Customer Product Report for ${year}.`);

    function chooseTab(next, options = {}) {
        setTab(next);
        setPage(1);
        if (options.scroll) {
            requestAnimationFrame(() => {
                document.getElementById("cm-work")?.scrollIntoView({ block: "start", behavior: "smooth" });
            });
        }
    }

    function openSupplies(kind) {
        setSupplyKind(kind);
        setAnalysisPage("supplies");
        chooseTab("analysis", { scroll: true });
    }

    useEffect(() => {
        if (!detail && !figure && !moreFilters) return undefined;
        function onKey(event) {
            if (event.key !== "Escape") return;
            if (detail) setDetail(null);
            else if (figure) setFigure("");
            else setMoreFilters(false);
        }
        document.addEventListener("keydown", onKey);
        return () => document.removeEventListener("keydown", onKey);
    }, [detail, figure, moreFilters]);

    function useYearForTotals(nextYear) {
        if (nextYear === year) {
            setYearOpen(false);
            return;
        }
        if (tab === "analysis") {
            setPickedCompareYears((current) => {
                const base = (current ?? (previousYear ? [previousYear] : []))
                    .filter((item) => item !== nextYear && years.includes(item));
                if (!base.includes(year)) base.push(year);
                return base.sort((a, b) => b - a);
            });
        } else {
            setPickedCompareYears(null);
        }
        setYear(nextYear);
        setSelected([]);
        setSelectedMonths([]);
        setSelectedClasses([]);
        setSelectedTypes([]);
        setAccountStatus("");
        setPage(1);
        setYearOpen(false);
    }

    function toggleCompareYear(item) {
        if (item === year) return;
        setPickedCompareYears(
            activeCompareYears.includes(item)
                ? activeCompareYears.filter((value) => value !== item)
                : [...activeCompareYears, item]
        );
    }

    function openSearchHit(hit) {
        if (!hit?.customerId) return;
        const yearsOfHit = (hit.years || []).map((row) => Number(row.year)).filter((value) => years.includes(value));
        const nextYear = yearsOfHit.includes(year)
            ? year
            : (years.includes(Number(hit.latestYear)) ? Number(hit.latestYear) : (yearsOfHit[yearsOfHit.length - 1] || year));
        setSearchOpen(false);
        setQuery("");
        setSelected([]);
        setSelectedMonths([]);
        setSelectedClasses([]);
        setSelectedTypes([]);
        setAccountStatus("");
        setPage(1);
        if (nextYear !== year) setYear(nextYear);
        if (hit.ownCompany) {
            setDetail(null);
            setFocusId("");
            setTab("summary");
            return;
        }
        setFocusId(hit.customerId);
        setProfileError("");
        setDetail({ kind: "customer", row: { customerId: hit.customerId, customerName: hit.customerName || hit.customerId } });
        setDetailError("");
    }

    function openCustomer(rowOrId) {
        const row = typeof rowOrId === "string"
            ? (customers.find((item) => item.customerId === rowOrId) || { customerId: rowOrId })
            : rowOrId;
        if (!row?.customerId) return;
        const knownName = names[row.customerId]?.customerName || row.customerName || "";
        if (isOwnBranchCustomer({ customerId: row.customerId, customerName: knownName })) return;
        setFocusId(row.customerId);
        setProfileError("");
        if (tab === "analysis") setQuery("");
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

    const summaryRow = detail?.kind === "customer"
        ? (customers.find((row) => row.customerId === detail.row.customerId) || detail.row)
        : null;
    const summaryProfile = profile?.customerId && profile.customerId === summaryRow?.customerId ? profile : null;
    function customerHref(row) {
        const params = new URLSearchParams();
        params.set("year", String(year));
        if (selected.length) params.set("branch", selected.join(","));
        if (selectedMonths.length) params.set("months", selectedMonths.join(","));
        if (selectedClasses.length) params.set("itemClass", selectedClasses.join(","));
        if (selectedTypes.length) params.set("orderType", selectedTypes.join(","));
        if (quietDays !== 45) params.set("quietDays", String(quietDays));
        const rank = shownCustomers.findIndex((item) => item.customerId === row.customerId) + 1;
        if (rank > 0) params.set("rank", String(rank));
        params.set("bookCustomers", String(outsideBook.customers || 0));
        params.set("bookTotal", String(Math.round((outsideBook.orderTotal || 0) * 100) / 100));
        params.set("bookAverage", String(Math.round((outsideBook.averageOrder || 0) * 100) / 100));
        return `/customer-monitoring/customers/${encodeURIComponent(row.customerId)}?${params.toString()}`;
    }
    const extraFilterCount = [monthActivity, branchSpan, equipment, accountStatus].filter(Boolean).length;
    const searchBoxRef = useRef(null);
    const [searchHits, setSearchHits] = useState([]);
    const [searchOpen, setSearchOpen] = useState(false);
    const [searchLoading, setSearchLoading] = useState(false);
    const yearMenuLabel = tab === "analysis" && activeCompareYears.length
        ? (activeCompareYears.length > 3 ? `${year} vs ${activeCompareYears.length} years` : `${year} vs ${[...activeCompareYears].sort((a, b) => b - a).join(", ")}`)
        : String(year);

    useEffect(() => {
        const needle = query.trim();
        if (needle.length < 2) {
            setSearchHits([]);
            setSearchOpen(false);
            setSearchLoading(false);
            return undefined;
        }
        const controller = new AbortController();
        const timer = setTimeout(() => {
            setSearchLoading(true);
            setSearchOpen(true);
            const params = new URLSearchParams({ year: String(year), view: "search", q: needle });
            fetchWithAuth(`/api/customer-monitoring?${params}`, { signal: controller.signal })
                .then(async (res) => {
                    const data = await res.json().catch(() => ({}));
                    if (controller.signal.aborted) return;
                    if (!res.ok) throw new Error(data.message || "Could not search customers.");
                    setSearchHits(Array.isArray(data.customers) ? data.customers : []);
                    setSearchLoading(false);
                })
                .catch((err) => {
                    if (controller.signal.aborted || err?.name === "AbortError") return;
                    setSearchHits([]);
                    setSearchLoading(false);
                });
        }, 200);
        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [query, year]);

    useEffect(() => {
        function onPointer(event) {
            if (!searchBoxRef.current?.contains(event.target)) setSearchOpen(false);
        }
        document.addEventListener("pointerdown", onPointer);
        return () => document.removeEventListener("pointerdown", onPointer);
    }, []);
    const searchPlaceholder = tab === "orders"
        ? "Search invoice, customer, product, salesperson, or created by"
        : tab === "machines"
            ? "Search machine or customer"
            : tab === "salesperson"
                ? "Search salesperson, created by, or client"
                : "Search customer, salesperson, or created by";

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
                        <div className="cm-search-wrap" ref={searchBoxRef}>
                        <label className="cm-search">
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                                <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
                                <path d="M16 16.5L20 20.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                            </svg>
                            <input
                                type="search"
                                value={query}
                                aria-label="Search customers in every year"
                                aria-expanded={searchOpen}
                                aria-controls="cm-global-search"
                                placeholder={searchPlaceholder}
                                onFocus={() => {
                                    if (query.trim().length >= 2) setSearchOpen(true);
                                }}
                                onChange={(event) => {
                                    const value = event.target.value;
                                    setQuery(value);
                                    setPage(1);
                                    if (value.trim().length >= 2) setSearchOpen(true);
                                }}
                            />
                        </label>
                            {searchOpen && query.trim().length >= 2 ? (
                                <div className="cm-search-results" id="cm-global-search" role="listbox">
                                    <p>Every year and selling branch in the saved Customer Product Report.</p>
                                    {searchLoading && !searchHits.length ? <p>Searching…</p> : null}
                                    {searchHits.map((hit) => {
                                        const span = (hit.years || []).map((row) => row.year);
                                        const first = span[0];
                                        const last = span[span.length - 1];
                                        const latest = (hit.years || []).find((row) => row.year === hit.latestYear) || hit.years?.[hit.years.length - 1];
                                        const yearLabel = first && last && first !== last ? `${first}–${last}` : (last ? String(last) : "");
                                        return (
                                            <button
                                                key={hit.customerId}
                                                type="button"
                                                role="option"
                                                onMouseDown={(event) => event.preventDefault()}
                                                onClick={() => openSearchHit(hit)}
                                            >
                                                <strong>{hit.customerName || hit.customerId}{hit.ownCompany ? " · Our company" : ""}</strong>
                                                <span>
                                                    {yearLabel ? `${yearLabel} · ` : ""}
                                                    {latest ? `${latest.year} ${fmtMoney(latest.orderTotal)} · ${fmtQty(latest.orders)} invoices` : fmtMoney(hit.orderTotal)}
                                                </span>
                                            </button>
                                        );
                                    })}
                                    {!searchLoading && !searchHits.length ? <p>No customer matches “{query.trim()}”.</p> : null}
                                </div>
                            ) : null}
                        </div>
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
                    <div className="cm-filter-row cm-scope" aria-label="Year, branch, month, item class, and document" data-tour="toolbar">
                        <div className="cm-filter">
                            <span>Year</span>
                        <SelectionMenu
                            label={yearMenuLabel}
                            title="Year"
                            hint={tab === "analysis"
                                ? "Check every year to put it on the comparison. The highlighted year is the one the totals on this page use."
                                : "Every total on this page uses this year. On Analysis you can check more years to compare."}
                            open={yearOpen}
                            hideActions={tab !== "analysis"}
                            onSelectAll={() => setPickedCompareYears(otherYears)}
                            onClear={() => setPickedCompareYears([])}
                            onToggle={() => {
                                setYearOpen((open) => !open);
                                setMonthOpen(false);
                                setMenuOpen(false);
                                setClassOpen(false);
                                setTypeOpen(false);
                            }}
                        >
                            {tab === "analysis" ? years.map((item) => {
                                const isPage = item === year;
                                const compared = isPage || activeCompareYears.includes(item);
                                return (
                                    <label key={item} className={compared ? "is-on" : ""}>
                                        <input
                                            type="checkbox"
                                            checked={compared}
                                            disabled={isPage}
                                            onChange={() => toggleCompareYear(item)}
                                        />
                                        <span>{item}</span>
                                        {isPage ? <em>This page</em> : (
                                            <button
                                                type="button"
                                                className="cm-year-use"
                                                onMouseDown={(event) => event.preventDefault()}
                                                onClick={(event) => {
                                                    event.preventDefault();
                                                    event.stopPropagation();
                                                    useYearForTotals(item);
                                                }}
                                            >
                                                Use for totals
                                            </button>
                                        )}
                                    </label>
                                );
                            }) : years.map((item) => (
                                <button
                                    key={item}
                                    type="button"
                                    role="option"
                                    aria-selected={item === year}
                                    className={item === year ? "is-current" : ""}
                                    onClick={() => useYearForTotals(item)}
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
                            <span>Selling branch</span>
                        <SelectionMenu
                            label={selectionLabel}
                            title="Selling branch"
                            hint="The branch on the invoice. Clear this to include every selling branch."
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
                            empty={!ready ? "Loading selling branches…" : visibleBranches.length === 0 ? (branchQuery.trim() ? "No selling branches match." : "No selling branches in this year.") : ""}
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
                            title="Month"
                            hint="A dim dot means that month is not saved, so its sales stay out of the totals."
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
                            title="Item class"
                            hint="Clear this to include every item class."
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
                            title="Document"
                            hint="Sales orders and credit memos. Clear this to include both."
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

                <details className="cm-guide" data-tour="cm-guide">
                    <summary>How to read this page</summary>
                    <ol>
                        <li><strong>Year, selling branch, month, item class, and document</strong> stay at the top and change every total. A selling branch is the branch on the invoice. Clear filters puts the whole saved year back.</li>
                        <li><strong>Summary</strong> is the cards, then the picture: status, how the money splits, months, years, and rankings. Open a card or a bar to go to that list. Customers, Orders, Salesperson, and Machines are the lists.</li>
                        <li><strong>Analysis</strong> keeps the year, selling branch, month, item class, and document filters, and compares any other saved years you select. Customer sales plus our companies equals completed sales. Selling branches split that same total. Our companies are the accounts we bill. A selling branch is the branch on the invoice. Open a customer for a short summary, then open the full page for every order and line.</li>
                        <li><strong>Sync</strong> fills months that are not saved, and refreshes the current month. A saved month from earlier in the year is left as it is.</li>
                    </ol>
                </details>

                {tab === "summary" ? (
                <>
                <div className="cm-stat-groups" data-tour="kpi-cards">
                <section className="cm-stat-group" aria-label="Sales">
                    <h2>Sales</h2>
                    <div className="db-stats">
                    <button type="button" className={`db-stat-card cm-stat${tab === "orders" ? " is-on" : ""}`} onClick={() => chooseTab("orders", { scroll: true })}>
                        <span className="db-stat-label">Invoices</span>
                        <span className="db-stat-value">{statValue(metrics.orders, fmtQty)}</span>
                        <span className="db-stat-sub">{year} · {selectionLabel}</span>
                    </button>
                    <button type="button" className={`db-stat-card cm-stat${tab === "analysis" && analysisPage === "overview" && supplyKind === "all" ? " is-on" : ""}`} onClick={() => { setSupplyKind("all"); setAnalysisPage("overview"); chooseTab("analysis", { scroll: true }); }}>
                        <span className="db-stat-label">Customer sales</span>
                        <span className="db-stat-value">{ready && book ? fmtMoney(book.outsideSales) : statValue(metrics.orderTotal, fmtMoney)}</span>
                        <span className="db-stat-sub">{ready && book ? `Average ${fmtMoney(book.averageOrder)} · ${book.paceDetail || book.pace}` : "Invoices to customers. Our companies are separate."}</span>
                    </button>
                    <button type="button" className="db-stat-card cm-stat" onClick={() => chooseTab("orders", { scroll: true })}>
                        <span className="db-stat-label">Units</span>
                        <span className="db-stat-value">{ready ? fmtQty(outsideUnits) : statValue(0, fmtQty)}</span>
                        <span className="db-stat-sub">Quantity on customer orders. Our companies are not included.</span>
                    </button>
                    <button type="button" className={`db-stat-card cm-stat${tab === "analysis" && analysisPage === "rankings" ? " is-on" : ""}`} onClick={() => { setSupplyKind("all"); setAnalysisPage("rankings"); chooseTab("analysis", { scroll: true }); }}>
                        <span className="db-stat-label">Our companies</span>
                        <span className="db-stat-value">{ready && book ? fmtMoney(book.houseSales) : statValue(0, fmtMoney)}</span>
                        <span className="db-stat-sub">Invoices billed to our own companies. Not a selling branch.</span>
                    </button>
                    <button type="button" className={`db-stat-card cm-stat${tab === "salesperson" ? " is-on" : ""}`} onClick={() => chooseTab("salesperson", { scroll: true })}>
                        <span className="db-stat-label">Salespeople</span>
                        <span className="db-stat-value">{ready && people?.available ? fmtQty(people.salespeople.length) : statValue(0, fmtQty)}</span>
                        <span className="db-stat-sub">{ready && people?.available ? `${fmtQty(people.creators.length)} created-by names · opens the table` : "Salesperson and created by, with their clients"}</span>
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
                        <span className="db-stat-label">Leading selling branch</span>
                        <span className="db-stat-value is-name">{ready && book?.leadingBranch ? showBranch(book.leadingBranch.branchId) : statValue("", () => "—")}</span>
                        <span className="db-stat-sub">{ready && book?.leadingBranch ? `${Math.round(book.leadingBranch.share * 100)}% of completed sales · ${fmtMoney(book.leadingBranch.orderTotal)}` : "The branch on the invoice. Includes customers and our companies."}</span>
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
                    <div className="cm-more-row">
                        <button type="button" className="cm-export" onClick={() => setFigure("credits")} disabled={!ready}>Credits, discount, and last year</button>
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
                        <span className="db-stat-label">Several selling branches</span>
                        <span className="db-stat-value">{ready ? fmtQty(severalBranches) : statValue(0, fmtQty)}</span>
                        <span className="db-stat-sub">Customers invoiced by more than one selling branch</span>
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
                {ready && book ? (
                    <SummaryBoard
                        year={year}
                        book={book}
                        months={payload?.months || []}
                        itemClasses={payload?.itemClasses || []}
                        salespeople={payload?.salespeople || []}
                        machines={machines}
                        linesReady={linesReady}
                        linesFailed={linesFailed}
                        compares={yearCompare.key === compareKey ? yearCompare.value : []}
                        compareLoading={activeCompareYears.length > 0 && yearCompare.key !== compareKey}
                        earlierYears={otherYears}
                        selectedYears={activeCompareYears}
                        onYears={setPickedCompareYears}
                        fmtMoney={fmtMoney}
                        fmtQty={fmtQty}
                        branchName={showBranch}
                        selectedBranches={selected}
                        selectedMonths={selectedMonths}
                        onSelectBranch={(branchId) => {
                            setSelected([branchId]);
                            setPage(1);
                        }}
                        onSelectMonth={(monthId) => {
                            if (!/^\d{2}$/.test(monthId)) return;
                            setSelectedMonths([monthId]);
                            setPage(1);
                        }}
                        onOpenCustomer={openCustomer}
                        onOpenSalesperson={() => chooseTab("salesperson", { scroll: true })}
                        onSelectClass={(itemClass) => {
                            setSelectedClasses([itemClass]);
                            setPage(1);
                        }}
                    />
                ) : null}
                </>
                ) : tab === "machines" ? null : (
                <div className="cm-totals" data-tour="kpi-cards" aria-label="Selection totals">
                    <button type="button" onClick={() => chooseTab("orders", { scroll: true })}>
                        Invoices <b>{statValue(metrics.orders, fmtQty)}</b>
                    </button>
                    <button type="button" onClick={() => { setAnalysisPage("overview"); chooseTab("analysis", { scroll: true }); }}>
                        Customer sales <b>{ready && book ? fmtMoney(book.outsideSales) : statValue(metrics.orderTotal, fmtMoney)}</b>
                    </button>
                    <button type="button" onClick={() => { setSegment("all"); chooseTab("customers", { scroll: true }); }}>
                        Customers <b>{statValue(metrics.customers, fmtQty)}</b>
                    </button>
                    <button type="button" onClick={() => { setMachineMode("unsold"); chooseTab("machines", { scroll: true }); }}>
                        Machines not sold <b>{linesFailed ? "—" : linesReady ? fmtQty(machines?.metrics?.unsold) : "…"}</b>
                    </button>
                </div>
                )}

                {tab === "customers" || (tab === "analysis" && (analysisPage === "overview" || analysisPage === "rankings")) ? (
                <div className="cm-filter-board is-single" aria-label="List filters">
                    {tab === "customers" ? (
                    <section>
                        <div className="cm-filter-row">
                            <div className="cm-filter">
                                <span>Customers</span>
                                <PickerModal
                                    value={{ all: "All customers", followup: "Follow-up", stopped: "Stopped returning", repeat: "Repeat buyers", once: "One-time" }[segment] || "All customers"}
                                    title="Customers"
                                    hint="This narrows the customer list. It does not change the summary totals."
                                    multiple={false}
                                >
                                    {(close) => ["all", "followup", "stopped", "repeat", "once"].map((id) => {
                                        const label = { all: "All customers", followup: "Follow-up", stopped: "Stopped returning", repeat: "Repeat buyers", once: "One-time" }[id];
                                        return (
                                            <button
                                                key={id}
                                                type="button"
                                                role="option"
                                                aria-selected={segment === id}
                                                className={segment === id ? "is-current" : ""}
                                                onClick={() => {
                                                    setSegment(id);
                                                    setPage(1);
                                                    chooseTab("customers", { scroll: tab !== "customers" });
                                                    close();
                                                }}
                                            >
                                                <span>{label}</span>
                                            </button>
                                        );
                                    })}
                                </PickerModal>
                            </div>
                            <div className="cm-filter">
                                <span>Follow-up after</span>
                                <PickerModal
                                    value={`${quietDays} days`}
                                    title="Follow-up after"
                                    hint="A customer whose last completed order is at least this many days before the end of the year is marked Follow-up. For the current year, that end is today. Sales totals stay the same."
                                    multiple={false}
                                >
                                    {(close) => [30, 45, 60, 90].map((days) => (
                                        <button
                                            key={days}
                                            type="button"
                                            role="option"
                                            aria-selected={quietDays === days}
                                            className={quietDays === days ? "is-current" : ""}
                                            onClick={() => {
                                                setQuietDays(days);
                                                close();
                                            }}
                                        >
                                            <span>{days} days</span>
                                        </button>
                                    ))}
                                </PickerModal>
                            </div>
                            <div className="cm-filter cm-filter-action">
                                <span>More</span>
                                <button type="button" className="cm-export" onClick={() => setMoreFilters(true)}>
                                    {extraFilterCount ? `Filters (${extraFilterCount})` : "Month, selling branch, equipment"}
                                </button>
                            </div>
                        </div>
                    </section>
                    ) : null}
                    {tab === "analysis" ? (
                    <section>
                        <div className="cm-filter-row">
                            <div className="cm-filter">
                                <span>Follow-up after</span>
                                <PickerModal
                                    value={`${quietDays} days`}
                                    title="Follow-up after"
                                    hint="A customer whose last completed order is at least this many days before the end of the year is marked Follow-up. For the current year, that end is today. Sales totals stay the same."
                                    multiple={false}
                                >
                                    {(close) => [30, 45, 60, 90].map((days) => (
                                        <button
                                            key={days}
                                            type="button"
                                            role="option"
                                            aria-selected={quietDays === days}
                                            className={quietDays === days ? "is-current" : ""}
                                            onClick={() => {
                                                setQuietDays(days);
                                                close();
                                            }}
                                        >
                                            <span>{days} days</span>
                                        </button>
                                    ))}
                                </PickerModal>
                            </div>
                        </div>
                    </section>
                    ) : null}
                </div>
                ) : null}

                <div id="cm-work" data-tour="main-table">
                {error ? <p className="cm-error">{error}</p> : null}

                {!ready && !error ? <p className="cm-empty">Loading {year}. Customers and totals appear when the saved year is ready.</p> : null}

                {ready && !metrics.orders && tab !== "machines" ? (
                    <div className="cm-empty-state">
                        <h2>{yearOrders ? "Nothing in this branch or month" : `No sales saved for ${year}`}</h2>
                        <p>
                            {yearOrders
                                ? "Clear the branch or month to see the rest of the saved year."
                                : "Customers, orders, machines, and analysis all read the saved Customer Product Report for this year."}
                        </p>
                    </div>
                ) : null}

                {showWork && tab === "analysis" ? (
                    <>
                        <div className="cm-year-compare">
                            <YearCompare
                                year={year}
                                earlierYears={otherYears}
                                selectedYears={activeCompareYears}
                                onChange={setPickedCompareYears}
                                compares={yearCompare.key === compareKey ? yearCompare.value : []}
                                compareLoading={activeCompareYears.length > 0 && yearCompare.key !== compareKey}
                                months={payload?.months || []}
                                fmtMoney={fmtMoney}
                                fmtQty={fmtQty}
                            />
                        </div>
                        <nav className="cm-jumps" aria-label="Analysis pages">
                            {ANALYSIS_PAGES.map((item) => (
                                <button
                                    key={item.id}
                                    type="button"
                                    className={analysisPage === item.id ? "is-active" : ""}
                                    aria-current={analysisPage === item.id ? "page" : undefined}
                                    onClick={() => setAnalysisPage(item.id)}
                                >
                                    {item.label}
                                </button>
                            ))}
                        </nav>
                        {analysisPage === "overview" ? (
                            <>
                            <BookBrief
                                part="story"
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
                            <div className="cm-more-row">
                                <button type="button" className="cm-export" onClick={() => setFigure("people")} disabled={!ready}>Item classes, salesperson, created by, and years</button>
                            </div>
                            </>
                        ) : null}
                        {analysisPage === "rankings" ? (
                            <BookBrief
                                part="lists"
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
                        ) : null}
                        {analysisPage === "people" ? (
                            <PeopleBoard
                                report={people}
                                fmtMoney={fmtMoney}
                                fmtQty={fmtQty}
                                onOpenCustomer={openCustomer}
                            />
                        ) : null}
                        {analysisPage === "months" ? (
                        <AnalysisBoard
                            section="months"
                            analysis={analysis}
                            months={payload?.months || []}
                            chartsOnly
                            quietDays={quietDays}
                            loadingMachines={!machineSalesReady}
                            fmtMoney={fmtMoney}
                            fmtQty={fmtQty}
                            branchName={showBranch}
                            onSelectMonth={(monthId) => {
                                setSelectedMonths([monthId]);
                                setPage(1);
                            }}
                        />
                        ) : null}
                        {analysisPage === "machines" ? (
                        <AnalysisBoard
                            section="machines"
                            analysis={analysis}
                            months={payload?.months || []}
                            chartsOnly
                            quietDays={quietDays}
                            loadingMachines={!machineSalesReady}
                            fmtMoney={fmtMoney}
                            fmtQty={fmtQty}
                            branchName={showBranch}
                        />
                        ) : null}
                        {analysisPage === "supplies" ? (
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
                        ) : null}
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
                    <div>
                        <div className="cm-section-head">
                            <button
                                type="button"
                                className="cm-export"
                                onClick={() => downloadCsv(
                                    `customers-${year}.csv`,
                                    ["Customer", "Customer id", "Selling branch", "Salesperson", "Created by", "Last order", "Days", "Orders", "Amount"],
                                    sortedCustomers.map((row) => [
                                        row.customerName || row.customerId,
                                        row.customerId,
                                        (row.branches || []).join(" "),
                                        row.salespeople || "",
                                        row.createdBy || "",
                                        row.lastOrderDate || "",
                                        row.daysSinceLastOrder ?? "",
                                        row.orders,
                                        row.orderTotal,
                                    ])
                                )}
                            >
                                Download this list
                            </button>
                            <p className="cm-note">
                                {branchSpan === "many" ? "Orders on more than one selling branch. " : ""}
                                {branchSpan === "one" ? "Orders on one selling branch. " : ""}
                                {equipment && !linesReady ? "Machine sales are still loading, so the equipment filter is not applied yet. " : ""}
                                {equipment && linesFailed ? "Machine sales did not load, so the equipment filter is not applied. " : ""}
                                {equipment === "machine" && machineSalesReady ? "Bought a machine on the saved lines. " : ""}
                                {equipment === "none" && machineSalesReady ? "No machine on the saved lines. " : ""}
                                {monthActivity === "bought" && latestMonthLabel ? `Last order is in ${latestMonthLabel}. ` : ""}
                                {monthActivity === "quiet" && latestMonthLabel ? `Last order is before ${latestMonthLabel}. ` : ""}
                                {segment === "followup"
                                    ? `Follow-up means more than ${quietDays} days.`
                                    : segment === "stopped"
                                        ? `Repeat buyers with no completed order in ${quietDays} days.`
                                        : segment === "repeat"
                                            ? "Customers with two or more completed orders."
                                            : segment === "once"
                                                ? "Customers with one completed order in this selection."
                                                : "Open a row for a short summary. Full details are on that customer's page."}
                            </p>
                        </div>
                        <div className="db-table-wrap">
                            <table className="db-table db-table--fit cm-customer-table">
                                <thead>
                                    <tr>
                                        {[
                                            ["name", "Customer"],
                                            ["branches", "Selling branch"],
                                            ["salesperson", "Salesperson"],
                                            ["createdBy", "Created by"],
                                            ["date", "Last order"],
                                            ["days", "Days"],
                                            ["orders", "Orders"],
                                            ["amount", "Amount"],
                                        ].map(([key, label]) => (
                                            <th key={key} className={key === "name" ? "" : "cm-num"}>
                                                <button
                                                    type="button"
                                                    className={`cm-sort${sortKey === key ? " is-on" : ""}`}
                                                    onClick={() => {
                                                        setPage(1);
                                                        if (sortKey === key) setSortDir((dir) => (dir === "asc" ? "desc" : "asc"));
                                                        else {
                                                            setSortKey(key);
                                                            setSortDir(key === "name" ? "asc" : "desc");
                                                        }
                                                    }}
                                                >
                                                    {label}{sortKey === key ? (sortDir === "asc" ? " ↑" : " ↓") : ""}
                                                </button>
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {pageRows.length === 0 ? (
                                        <tr><td colSpan={8}>{query.trim() ? `No customer matches “${query.trim()}”.` : "No customers in this group."}</td></tr>
                                    ) : null}
                                    {pageRows.map((row) => (
                                        <tr
                                            key={row.customerId}
                                            className="cm-row"
                                            tabIndex={0}
                                            onClick={() => openCustomer(row)}
                                            onKeyDown={(event) => {
                                                if (event.key !== "Enter" && event.key !== " ") return;
                                                event.preventDefault();
                                                openCustomer(row);
                                            }}
                                        >
                                            <td>
                                                <div className="cm-person">
                                                    <strong>{row.customerName || "No name saved"}</strong>
                                                    {row.customerStatus || (row.customerId && row.customerName && row.customerId.toLowerCase() !== row.customerName.toLowerCase()) ? (
                                                        <span>{[row.customerId.toLowerCase() !== String(row.customerName || "").toLowerCase() ? row.customerId : "", row.customerStatus].filter(Boolean).join(" · ")}</span>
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
                                            <td>{row.salespeople || "—"}</td>
                                            <td>{row.createdBy || "—"}</td>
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

                {showWork && tab === "salesperson" ? (
                    <>
                    {peopleClients == null ? <p className="cm-note">Loading each salesperson’s clients…</p> : null}
                    <SalespersonBoard
                        report={people}
                        year={year}
                        query={query}
                        fmtMoney={fmtMoney}
                        fmtQty={fmtQty}
                        onOpenCustomer={openCustomer}
                    />
                    </>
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
                                        <th>Selling branch</th>
                                        <th>Salesperson</th>
                                        <th>Created by</th>
                                        <th className="cm-num">Qty</th>
                                        <th className="cm-num">Amount</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {ordersState.rows.length === 0 ? (
                                        <tr><td colSpan={8}>{ordersState.loading ? "Loading invoices…" : orderQuery ? `No invoices match “${orderQuery}”.` : "No invoices in this year, branch, month, and item class."}</td></tr>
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
                                            <td>{row.salesperson || "—"}</td>
                                            <td>{row.createdBy || "—"}</td>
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

                {figure ? (
                    <div className="cm-modal-root" onClick={() => setFigure("")}>
                        <div className="cm-modal" role="dialog" aria-modal="true" aria-label="More figures" onClick={(event) => event.stopPropagation()}>
                            <header>
                                <div>
                                    <strong>More figures</strong>
                                    <p>Credits, discount, salesperson, created by, item classes, and other years for this selection. The filters stay on.</p>
                                </div>
                                <button type="button" className="cm-modal-close" onClick={() => setFigure("")} aria-label="Close figures"><CloseIcon /></button>
                            </header>
                            <SelectionInsights
                                topic={figure}
                                onTopic={setFigure}
                                metrics={metrics}
                                itemClasses={payload?.itemClasses || []}
                                salespeople={payload?.salespeople || []}
                                creators={payload?.creators || []}
                                discount={payload?.discount}
                                compares={yearCompare.key === compareKey ? yearCompare.value : []}
                                compareLoading={activeCompareYears.length > 0 && yearCompare.key !== compareKey}
                                months={payload?.months || []}
                                year={year}
                                earlierYears={otherYears}
                                selectedYears={activeCompareYears}
                                onChange={setPickedCompareYears}
                                fmtMoney={fmtMoney}
                                fmtQty={fmtQty}
                                onShowCredits={() => {
                                    setSelectedTypes(["CM"]);
                                    setPage(1);
                                    setFigure("");
                                    chooseTab("orders", { scroll: true });
                                }}
                            />
                        </div>
                    </div>
                ) : null}

                {moreFilters ? (
                    <div className="cm-modal-root" onClick={() => setMoreFilters(false)}>
                        <div className="cm-modal cm-filter-modal" role="dialog" aria-modal="true" aria-label="More customer filters" onClick={(event) => event.stopPropagation()}>
                            <header>
                                <div>
                                    <strong>More filters</strong>
                                    <p>These narrow the customer list. They do not change the summary totals.</p>
                                </div>
                                <button type="button" className="cm-modal-close" onClick={() => setMoreFilters(false)} aria-label="Close filters"><CloseIcon /></button>
                            </header>
                            <div className="cm-filter-row is-stack">
                                {latestMonthLabel ? (
                                    <div className="cm-filter">
                                        <span>In {latestMonthLabel}</span>
                                        <PickerModal
                                            value={monthActivity === "bought" ? `Last order in ${latestMonthLabel}` : monthActivity === "quiet" ? `No order in ${latestMonthLabel}` : "Any last order"}
                                            title={`In ${latestMonthLabel}`}
                                            hint="Uses the last order date on each customer."
                                            multiple={false}
                                        >
                                            {(close) => [
                                                ["", "Any last order"],
                                                ["bought", `Last order in ${latestMonthLabel}`],
                                                ["quiet", `No order in ${latestMonthLabel}`],
                                            ].map(([id, label]) => (
                                                <button key={id || "any"} type="button" role="option" aria-selected={monthActivity === id} className={monthActivity === id ? "is-current" : ""} onClick={() => { setMonthActivity(id); setPage(1); close(); }}>
                                                    <span>{label}</span>
                                                </button>
                                            ))}
                                        </PickerModal>
                                    </div>
                                ) : null}
                                <div className="cm-filter">
                                        <span>Selling branch</span>
                                        <PickerModal
                                        value={branchSpan === "one" ? "One selling branch" : branchSpan === "many" ? "More than one selling branch" : "Any number of selling branches"}
                                        title="Selling branch"
                                        hint="The branch on the invoice. This is who sold it, not who bought it."
                                        multiple={false}
                                    >
                                        {(close) => [
                                            ["", "Any number of selling branches"],
                                            ["one", "One selling branch"],
                                            ["many", "More than one selling branch"],
                                        ].map(([id, label]) => (
                                            <button key={id || "any"} type="button" role="option" aria-selected={branchSpan === id} className={branchSpan === id ? "is-current" : ""} onClick={() => { setBranchSpan(id); setPage(1); close(); }}>
                                                <span>{label}</span>
                                            </button>
                                        ))}
                                    </PickerModal>
                                </div>
                                <div className="cm-filter">
                                    <span>Equipment</span>
                                    <PickerModal
                                        value={equipment === "machine" ? "Bought a machine" : equipment === "none" ? "No machine on the saved lines" : "Machines or supplies"}
                                        title="Equipment"
                                        hint="Machine means a catalog machine shows up on the saved lines."
                                        multiple={false}
                                    >
                                        {(close) => [
                                            ["", "Machines or supplies"],
                                            ["machine", "Bought a machine"],
                                            ["none", "No machine on the saved lines"],
                                        ].map(([id, label]) => (
                                            <button key={id || "any"} type="button" role="option" aria-selected={equipment === id} className={equipment === id ? "is-current" : ""} onClick={() => { setEquipment(id); setPage(1); close(); }}>
                                                <span>{label}</span>
                                            </button>
                                        ))}
                                    </PickerModal>
                                </div>
                                {accountStatuses.length > 1 ? (
                                    <div className="cm-filter">
                                        <span>Status</span>
                                        <PickerModal
                                            value={accountStatus || "All statuses"}
                                            title="Status"
                                            hint="Taken from the customer record saved with this year."
                                            multiple={false}
                                        >
                                            {(close) => (
                                                <>
                                                    <button type="button" role="option" aria-selected={!accountStatus} className={!accountStatus ? "is-current" : ""} onClick={() => { setAccountStatus(""); setPage(1); close(); }}>
                                                        <span>All statuses</span>
                                                    </button>
                                                    {accountStatuses.map((status) => (
                                                        <button key={status} type="button" role="option" aria-selected={accountStatus === status} className={accountStatus === status ? "is-current" : ""} onClick={() => { setAccountStatus(status); setPage(1); close(); }}>
                                                            <span>{status}</span>
                                                        </button>
                                                    ))}
                                                </>
                                            )}
                                        </PickerModal>
                                    </div>
                                ) : null}
                            </div>
                            <div className="cm-more-row">
                                <button type="button" className="cm-export" onClick={() => setMoreFilters(false)}>Done</button>
                            </div>
                        </div>
                    </div>
                ) : null}

                {detail ? (
                    <div className="cm-modal-root" onClick={() => setDetail(null)}>
                    <div className={`cm-modal${detail.kind === "customer" ? " cm-summary-modal" : ""}`} role="dialog" aria-modal="true" aria-label={detail.kind === "customer" ? "Customer summary" : "Invoice"} onClick={(event) => event.stopPropagation()}>
                        <header>
                            <div>
                                <strong>{detail.kind === "order" ? detail.row.orderNbr : (detail.row.customerName || detail.row.customerId)}</strong>
                                <p>{detail.kind === "order" ? `${orderTypeLabel(detail.order?.orderType || detail.row.orderType)} · ${sourceText}` : `${sourceText}${(detail.row.orderTypes || []).length ? ` · ${(detail.row.orderTypes || []).map(orderTypeLabel).join(", ")}` : ""}`}</p>
                            </div>
                            <button type="button" className="cm-modal-close" onClick={() => setDetail(null)} aria-label="Close details"><CloseIcon /></button>
                        </header>
                        {detailLoading ? <p className="cm-note">Loading…</p> : null}
                        {detailError ? <p className="cm-error">{detailError}</p> : null}
                        {detail.kind === "customer" && summaryRow ? (
                            <div className="cm-detail-body cm-summary">
                                <dl className="cm-facts">
                                    <div><dt>Sales</dt><dd>{fmtMoney(summaryRow.orderTotal)}</dd></div>
                                    <div><dt>Orders</dt><dd>{fmtQty(summaryRow.orders)}</dd></div>
                                    <div><dt>Last order</dt><dd>{fmtDate(summaryRow.lastOrderDate)}</dd></div>
                                    <div><dt>Days since</dt><dd>{summaryRow.daysSinceLastOrder ?? "—"}</dd></div>
                                    <div><dt>Selling branches</dt><dd>{(summaryRow.branches || []).map(showBranch).join(", ") || "—"}</dd></div>
                                    <div><dt>Salesperson</dt><dd>{summaryRow.salespeople || "—"}</dd></div>
                                    <div><dt>Created by</dt><dd>{summaryRow.createdBy || "—"}</dd></div>
                                    <div><dt>Documents</dt><dd>{(summaryRow.orderTypes || []).map(orderTypeLabel).join(", ") || "—"}</dd></div>
                                </dl>
                                <p className="cm-summary-lead">
                                    {summaryProfile?.paragraphs?.[0]
                                        || (profileLoading ? "Reading this customer's invoices…" : profileError || "Open the full page for every order, month, and item line.")}
                                </p>
                                <div className="cm-person-tags">
                                    <em className={`cm-badge ${Number(summaryRow.orders) >= 2 ? "is-repeat" : "is-once"}`}>{Number(summaryRow.orders) >= 2 ? "Repeat" : "One-time"}</em>
                                    {customerIsQuiet(summaryRow, quietDays) ? <em className="cm-badge">Follow-up</em> : null}
                                    {machineSalesReady ? (
                                        <em className={`cm-badge ${machineBuyerIds.has(summaryRow.customerId) ? "is-machine" : "is-supply"}`}>
                                            {machineBuyerIds.has(summaryRow.customerId) ? "Machine" : "Supplies only"}
                                        </em>
                                    ) : null}
                                </div>
                                {summaryProfile?.lines?.length ? (
                                    <ul className="cm-line-list">
                                        {summaryProfile.lines.slice(0, 3).map((line, index) => (
                                            <li key={`${line.inventoryId}-${index}`}>
                                                <div>
                                                    <strong>{line.description || line.inventoryId || "Item"}</strong>
                                                    <span>{line.itemClass || line.inventoryId || "—"}{line.isMachine ? " · Machine" : ""}</span>
                                                </div>
                                                <b>{fmtMoney(line.amount)}</b>
                                            </li>
                                        ))}
                                    </ul>
                                ) : null}
                                <div className="cm-summary-actions">
                                    <Link className="cm-go" href={customerHref(summaryRow)}>Open full details</Link>
                                    <button type="button" className="cm-export" onClick={() => setDetail(null)}>Close</button>
                                </div>
                            </div>
                        ) : null}
                        {detail.kind === "order" && detail.order ? (
                            <div className="cm-detail-body">
                                <dl className="cm-facts">
                                    <div><dt>Customer</dt><dd>{detail.order.customerName || names[detail.order.customerId]?.customerName || detail.order.customerId}</dd></div>
                                    <div><dt>Document</dt><dd>{orderTypeLabel(detail.order.orderType)} · {detail.order.status || "—"}</dd></div>
                                    <div><dt>Date</dt><dd>{fmtDate(detail.order.date)}</dd></div>
                                    <div><dt>Selling branch</dt><dd>{detail.order.branchName || showBranch(detail.order.branchId)}</dd></div>
                                    <div><dt>Total</dt><dd>{fmtMoney(detail.order.orderTotal)} · qty {fmtQty(detail.order.orderedQty)}</dd></div>
                                    <div><dt>Salesperson</dt><dd>{detail.order.salesperson || "—"}</dd></div>
                                    <div><dt>Created by</dt><dd>{detail.order.createdBy || "—"}</dd></div>
                                </dl>
                                <h3>Lines</h3>
                                <table className="db-table cm-line-table">
                                    <thead>
                                        <tr>
                                            <th>Product</th>
                                            <th>Item class</th>
                                            <th>Selling branch</th>
                                            <th>Salesperson</th>
                                            <th>Created by</th>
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
                                                <td>{line.salesperson || "—"}</td>
                                                <td>{line.createdBy || "—"}</td>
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
                    </div>
                    </div>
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
                        if (action.analysisPage) setAnalysisPage(action.analysisPage);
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
