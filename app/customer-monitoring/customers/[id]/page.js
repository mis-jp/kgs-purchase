"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { fetchWithAuth } from "@/lib/api-client";
import CustomerProfile from "@/components/customer-monitoring/CustomerProfile";
import { CloseIcon } from "@/components/customer-monitoring/FamilyMark";
import { buildCustomerProfile } from "@/lib/customer-analysis";
import { orderTypeLabel } from "@/lib/customer-monitoring";
import "@/styles/dashboard.css";
import "@/styles/customer-monitoring.css";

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

function branchName(id) {
    if (!id || id === "UNASSIGNED") return "No selling branch";
    return id;
}

function CustomerDetailPage() {
    const params = useParams();
    const search = useSearchParams();
    const customerId = String(Array.isArray(params?.id) ? params.id[0] : params?.id || "");
    const searchKey = search.toString();
    const scope = useMemo(() => {
        const query = new URLSearchParams(searchKey);
        const quietDays = Number(query.get("quietDays"));
        return {
            year: Number(query.get("year")) || new Date().getFullYear(),
            branch: query.get("branch") || "",
            months: query.get("months") || "",
            itemClass: query.get("itemClass") || "",
            orderType: query.get("orderType") || "",
            quietDays: [30, 45, 60, 90].includes(quietDays) ? quietDays : 45,
            rank: Number(query.get("rank")) || 0,
            bookCustomers: Number(query.get("bookCustomers")) || 0,
            bookTotal: Number(query.get("bookTotal")) || 0,
            bookAverage: Number(query.get("bookAverage")) || 0,
        };
    }, [searchKey]);
    const [payload, setPayload] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [detail, setDetail] = useState(null);
    const [detailLoading, setDetailLoading] = useState(false);
    const [detailError, setDetailError] = useState("");

    useEffect(() => {
        if (!customerId) return undefined;
        const controller = new AbortController();
        const query = new URLSearchParams({ year: String(scope.year), view: "customer", id: customerId });
        if (scope.branch) query.set("branch", scope.branch);
        if (scope.months) query.set("months", scope.months);
        if (scope.itemClass) query.set("itemClass", scope.itemClass);
        if (scope.orderType) query.set("orderType", scope.orderType);
        fetchWithAuth(`/api/customer-monitoring?${query}`, { signal: controller.signal })
            .then(async (res) => {
                const data = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(data.message || "Could not load this customer.");
                if (controller.signal.aborted) return;
                setError("");
                setPayload(data);
                setLoading(false);
            })
            .catch((err) => {
                if (controller.signal.aborted || err?.name === "AbortError") return;
                setPayload(null);
                setError(err.message || "Could not load this customer.");
                setLoading(false);
            });
        return () => controller.abort();
    }, [scope, customerId]);

    const profile = useMemo(() => {
        if (!payload?.customer || !scope) return null;
        return buildCustomerProfile({
            customer: { ...payload.customer, recordSource: payload.recordSource },
            record: payload.record,
            months: payload.months || [],
            branches: payload.branches || [],
            lines: payload.lines || [],
            lineMonths: payload.lineMonths || [],
            year: scope.year,
            quietDays: scope.quietDays,
            book: {
                customers: scope.bookCustomers,
                orderTotal: scope.bookTotal,
                averageOrder: scope.bookAverage,
                rank: scope.rank,
            },
            gap: false,
        });
    }, [payload, scope]);

    const backHref = useMemo(() => {
        if (!scope) return "/customer-monitoring";
        const query = new URLSearchParams();
        query.set("year", String(scope.year));
        query.set("tab", "customers");
        if (scope.branch) query.set("branch", scope.branch);
        if (scope.months) query.set("months", scope.months);
        if (scope.itemClass) query.set("itemClass", scope.itemClass);
        if (scope.orderType) query.set("orderType", scope.orderType);
        if (scope.quietDays !== 45) query.set("quietDays", String(scope.quietDays));
        return `/customer-monitoring?${query.toString()}`;
    }, [scope]);

    async function openOrder(row) {
        setDetail({ row });
        setDetailError("");
        setDetailLoading(true);
        try {
            const res = await fetchWithAuth(`/api/customer-monitoring/order?nbr=${encodeURIComponent(row.orderNbr)}`);
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.message || "Could not load this invoice.");
            setDetail({ row, order: data.order });
        } catch (err) {
            setDetailError(err.message || "Could not load this invoice.");
        } finally {
            setDetailLoading(false);
        }
    }

    const name = profile?.customerName || payload?.customer?.customerName || customerId || "Customer";
    const source = payload?.recordSource === "SO" ? "SO · completed sales orders" : "CM · Customer Product Report";

    return (
        <div className="db-root">
            <main className="db-main cm-page">
                <header className="cm-header">
                    <div className="cm-title">
                        <p className="cm-kicker"><Link className="cm-back" href={backHref}>← Customer monitoring</Link></p>
                        <h1>{name}</h1>
                        <p>{loading ? "Loading this customer…" : `${customerId}${scope ? ` · ${scope.year}` : ""} · ${source}`}</p>
                    </div>
                </header>
                {error ? <p className="cm-error">{error}</p> : null}
                {!error ? (
                    <CustomerProfile
                        profile={profile}
                        loading={loading}
                        error=""
                        orders={payload?.orders || null}
                        orderCount={payload?.orderCount || 0}
                        onOpenOrder={openOrder}
                        fmtMoney={fmtMoney}
                        fmtQty={fmtQty}
                        fmtDate={fmtDate}
                        branchName={branchName}
                    />
                ) : null}
                {detail ? (
                    <div className="cm-modal-root" onClick={() => setDetail(null)}>
                        <div className="cm-modal" role="dialog" aria-modal="true" aria-label="Invoice" onClick={(event) => event.stopPropagation()}>
                            <header>
                                <div>
                                    <strong>{detail.row.orderNbr}</strong>
                                    <p>{orderTypeLabel(detail.order?.orderType || detail.row.orderType)}</p>
                                </div>
                                <button type="button" className="cm-modal-close" onClick={() => setDetail(null)} aria-label="Close invoice"><CloseIcon /></button>
                            </header>
                            {detailLoading ? <p className="cm-note">Loading…</p> : null}
                            {detailError ? <p className="cm-error">{detailError}</p> : null}
                            {detail.order ? (
                                <div className="cm-detail-body">
                                    <dl className="cm-facts">
                                        <div><dt>Date</dt><dd>{fmtDate(detail.order.date)}</dd></div>
                                        <div><dt>Selling branch</dt><dd>{detail.order.branchName || branchName(detail.order.branchId)}</dd></div>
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
                                                <th>Salesperson</th>
                                                <th>Created by</th>
                                                <th className="cm-num">Qty</th>
                                                <th className="cm-num">Amount</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {(detail.order.lines || []).map((line, index) => (
                                                <tr key={`${line.description}-${index}`}>
                                                    <td>{line.description || line.inventoryId || "—"}</td>
                                                    <td>{line.itemClass || "—"}</td>
                                                    <td>{line.salesperson || "—"}</td>
                                                    <td>{line.createdBy || "—"}</td>
                                                    <td className="cm-num">{fmtQty(line.qty)}</td>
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
            </main>
        </div>
    );
}

export default function CustomerDetailRoute() {
    return (
        <Suspense fallback={<p className="cm-note">Loading this customer…</p>}>
            <CustomerDetailPage />
        </Suspense>
    );
}
