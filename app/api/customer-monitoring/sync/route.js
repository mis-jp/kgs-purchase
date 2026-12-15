import { NextResponse } from "next/server";
import { AcumaticaService } from "@/services/acumatica";
import { MySqlService } from "@/services/mysql";
import { withAcumaticaCredential } from "@/lib/acumatica-system-auth";
import { getSessionFromRequest } from "@/lib/session-store";
import { getRequestBranchAccess, hasNoBranchAccess } from "@/lib/branch-access";
import { customerMonitoringYears } from "@/lib/customer-monitoring";
import { productMonthFingerprint, reportDateSlices } from "@/lib/customer-product-report";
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

        const access = await getRequestBranchAccess(request, { failClosed: true });
        if (access?.user && access.user.role !== "admin") {
            return NextResponse.json({ message: "Only an admin can sync the Customer Product Report." }, { status: 403, ...NO_STORE });
        }
        if (access?.failed || hasNoBranchAccess(access)) {
            return NextResponse.json({ message: "This account has no branch access. Ask an admin to assign branches." }, { status: 403, ...NO_STORE });
        }

        const monthKey = `${year}-${String(month).padStart(2, "0")}`;
        const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
        const startDate = `${monthKey}-01`;
        const endDate = `${monthKey}-${String(lastDay).padStart(2, "0")}`;
        const userCredential = getSessionFromRequest(request);
        const lines = [];
        const failed = [];
        for (const [from, to] of reportDateSlices(startDate, endDate, 7)) {
            try {
                const report = await withAcumaticaCredential(
                    userCredential,
                    (cookie) => AcumaticaService.fetchCustomerProductReport({ cookie, startDate: from, endDate: to }),
                    { label: "CustomerProductReport" }
                );
                lines.push(...(report?.lines || []));
            } catch (err) {
                failed.push(`${from} to ${to}: ${err.message || "Could not download this part."}`);
            }
        }
        const previous = await MySqlService.getCustomerProductMonthMark(year, month);
        const previousLines = Number(previous?.lineCount) || 0;
        if (!lines.length && failed.length) {
            const err = new Error(failed[0]);
            err.status = 502;
            throw err;
        }
        if (failed.length && previousLines > 0) {
            return NextResponse.json({
                message: `Left ${monthKey} in place. ${failed[0]}`,
            }, { status: 502, ...NO_STORE });
        }
        const fingerprint = productMonthFingerprint(lines);
        const warning = failed.length ? `Saved the days that came back. ${failed[0]}` : "";
        if (lines.length === 0 && previousLines > 0) {
            await MySqlService.touchCustomerProductMonth(year, month);
            clearCustomerMonitoringYear(year);
            await MySqlService.clearCustomerMonitoringReadCache(year);
            return NextResponse.json({
                month: monthKey,
                changed: false,
                lines: previousLines,
                orders: Number(previous?.invoiceCount) || 0,
                message: "The Customer Product Report returned no rows, so the saved month was left in place.",
                warning,
                syncedAt: new Date().toISOString(),
            }, NO_STORE);
        }
        if (!failed.length && previous && previous.fingerprint === fingerprint) {
            await MySqlService.touchCustomerProductMonth(year, month);
            clearCustomerMonitoringYear(year);
            await MySqlService.clearCustomerMonitoringReadCache(year);
            return NextResponse.json({
                month: monthKey,
                changed: false,
                lines: lines.length,
                orders: Number(previous.invoiceCount) || 0,
                names: 0,
                syncedAt: new Date().toISOString(),
            }, NO_STORE);
        }

        const saved = await MySqlService.replaceCustomerProductLines({
            startDate,
            endDate,
            lines,
            source: "api",
        });
        const invoices = new Set(lines.filter((line) => {
            const date = String(line.date || "").slice(0, 10);
            return date >= startDate && date <= endDate && line.invoiceRef;
        }).map((line) => `${line.orderType}|${line.invoiceRef}`));
        clearCustomerMonitoringYear(year);
        await MySqlService.clearCustomerMonitoringReadCache(year);
        return NextResponse.json({
            month: monthKey,
            changed: true,
            lines: saved.lines,
            previousLines,
            orders: invoices.size,
            names: 0,
            warning,
            syncedAt: saved.syncedAt,
        }, NO_STORE);
    } catch (err) {
        console.error("[Customer Product Report Sync]", err);
        const status = err?.status || 502;
        return NextResponse.json({ message: err.message || "Could not check the Customer Product Report." }, { status, ...NO_STORE });
    }
}
