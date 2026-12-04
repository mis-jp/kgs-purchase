import { NextResponse } from "next/server";
import { AcumaticaService } from "@/services/acumatica";
import { MySqlService } from "@/services/mysql";
import { withAcumaticaCredential } from "@/lib/acumatica-system-auth";
import { getSessionFromRequest } from "@/lib/session-store";
import { branchFromSalesOrderNumber, customerMonitoringYears } from "@/lib/customer-monitoring";
import { clearCustomerMonitoringYear } from "@/lib/customer-monitoring-cache";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const NO_STORE = { headers: { "Cache-Control": "no-store" } };

export async function POST(request) {
    try {
        const { searchParams } = new URL(request.url);
        const now = new Date();
        const year = Number(searchParams.get("year") || now.getFullYear());
        const month = Number(searchParams.get("month"));
        if (!customerMonitoringYears(now).includes(year)) {
            return NextResponse.json({ message: "Choose a year from the list." }, { status: 400, ...NO_STORE });
        }
        const lastMonth = year < now.getFullYear() ? 12 : now.getMonth() + 1;
        if (!Number.isInteger(month) || month < 1 || month > lastMonth) {
            return NextResponse.json({ message: "Choose a month that has already started." }, { status: 400, ...NO_STORE });
        }

        clearCustomerMonitoringYear(year);
        const monthKey = `${year}-${String(month).padStart(2, "0")}`;
        const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
        const userCredential = getSessionFromRequest(request);
        const orders = [];
        const seen = new Set();
        let skip = 0;
        let guard = 0;
        while (guard < 500) {
            guard += 1;
            const page = await withAcumaticaCredential(
                userCredential,
                (cookie) => AcumaticaService.fetchCompletedSalesOrderMonth({
                    cookie,
                    startDate: `${monthKey}-01`,
                    endDate: `${monthKey}-${String(lastDay).padStart(2, "0")}`,
                    orderType: "SO",
                    skip,
                    top: 200,
                }),
                { label: "CustomerMonitoring" }
            );
            if (!page) {
                const err = new Error("Acumatica is not signed in. Check the API user in .env and try again.");
                err.status = 401;
                throw err;
            }
            for (const order of page.orders || []) {
                if (seen.has(order.orderNbr)) continue;
                seen.add(order.orderNbr);
                orders.push({
                    ...order,
                    branchId: branchFromSalesOrderNumber(order.orderNbr),
                    lines: [],
                });
            }
            if (!page.hasMore) break;
            const next = skip + 200;
            if (next <= skip) break;
            skip = next;
        }

        const saved = await MySqlService.replaceCustomerMonitoringMonth({ year, month, orders });
        const missing = await MySqlService.listMonitoringCustomersMissingNames(orders.map((order) => order.customerId));
        const named = [];
        let cursor = 0;
        async function nextName() {
            while (cursor < missing.length) {
                const id = missing[cursor];
                cursor += 1;
                try {
                    const record = await withAcumaticaCredential(
                        userCredential,
                        (cookie) => AcumaticaService.fetchCustomerRecord(cookie, id),
                        { label: "CustomerMonitoring" }
                    );
                    if (record?.customerId) named.push(record);
                } catch (err) {
                    console.warn("[CustomerMonitoring] name skipped:", id, err.message);
                }
            }
        }
        if (missing.length) {
            await Promise.all(Array.from({ length: Math.min(4, missing.length) }, () => nextName()));
            await MySqlService.upsertMonitoringCustomers(named);
        }

        clearCustomerMonitoringYear(year);
        return NextResponse.json({
            month: monthKey,
            orders: saved.orders,
            lines: saved.lines,
            names: named.length,
            syncedAt: saved.syncedAt,
        }, NO_STORE);
    } catch (err) {
        console.error("[Customer Monitoring Sync]", err);
        const status = err?.status || 502;
        return NextResponse.json({ message: err.message || "Could not sync this month." }, { status, ...NO_STORE });
    }
}
