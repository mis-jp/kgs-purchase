"use client";

export default function BookBrief({ brief, fmtMoney, fmtQty, branchName, onOpenCustomer, onSelectBranch, part = "all" }) {
    if (!brief) return null;
    const story = part === "all" || part === "story";
    const lists = part === "all" || part === "lists";

    const shareLabel = (share) => (share > 0 && share < 0.01 ? "under 1%" : `${Math.round(share * 100)}%`);
    const followDays = brief.quietDays || 45;

    return (
        <section className="cm-book cm-jump-target" id="cm-overview" aria-label="This selection">
            {story ? (
                <>
                    <div className="cm-brief">
                        {brief.paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
                    </div>
                    <dl className="cm-facts">
                        {brief.facts.map((fact) => (
                            <div key={fact.label}>
                                <dt>{fact.label}</dt>
                                <dd>{fact.value}</dd>
                            </div>
                        ))}
                    </dl>
                </>
            ) : null}
            {lists ? (
            <div className="cm-analysis-grid">
                <article className="cm-panel">
                    <header>
                        <h3>Largest customers</h3>
                        <p>
                            {brief.outsideCustomers > (brief.topCustomers?.length || 0)
                                ? `The ${fmtQty(brief.topCustomers.length)} largest of ${fmtQty(brief.outsideCustomers)} customers. Open a name to read that account. Our companies are not in this list.`
                                : "Customers only. Our companies are not in this list. Open a name to read that account."}
                        </p>
                    </header>
                    {brief.topCustomers?.length ? (
                        <div className="cm-book-list">
                            {brief.topCustomers.map((row) => (
                                <button key={row.customerId} type="button" onClick={() => onOpenCustomer?.(row.customerId)}>
                                    <strong>{row.customerName || row.customerId}</strong>
                                    <span>{shareLabel(row.share)} · {fmtMoney(row.orderTotal)} · {fmtQty(row.orders)} orders</span>
                                </button>
                            ))}
                        </div>
                    ) : <p className="cm-note">No customers in this selection.</p>}
                </article>
                <article className="cm-panel">
                    <header>
                        <h3>Selling branches</h3>
                        <p>The branch on the invoice. These amounts are the same completed sales, split by who sold them. They are not added to customer sales or to our companies.</p>
                    </header>
                    {brief.branches.length ? (
                        <div className="cm-book-list">
                            {brief.branches.map((row) => (
                                <button key={row.branchId} type="button" onClick={() => onSelectBranch?.(row.branchId)}>
                                    <strong>{branchName(row.branchId)}</strong>
                                    <span>{shareLabel(row.share)} · {fmtMoney(row.orderTotal)} · {fmtQty(row.customers)} accounts</span>
                                </button>
                            ))}
                        </div>
                    ) : <p className="cm-note">No selling branch in this selection.</p>}
                </article>
                <article className="cm-panel">
                    <header>
                        <h3>Follow-up by sales</h3>
                        <p>
                            {brief.quietCustomers > brief.quietLeaders.length
                                ? `The ${fmtQty(brief.quietLeaders.length)} largest of ${fmtQty(brief.quietCustomers)} customers with no completed order in ${followDays} days. Repeat means they ordered more than once before they stopped.`
                                : `Customers with no completed order in the last ${followDays} days. Repeat means they ordered more than once before they stopped.`}
                        </p>
                    </header>
                    {brief.quietLeaders.length ? (
                        <div className="cm-book-list">
                            {brief.quietLeaders.map((row) => (
                                <button key={row.customerId} type="button" onClick={() => onOpenCustomer?.(row.customerId)}>
                                    <strong>{row.customerName || row.customerId}{row.orders >= 2 ? " · Repeat" : ""}</strong>
                                    <span>{fmtMoney(row.orderTotal)} · {fmtQty(row.daysSinceLastOrder)} days</span>
                                </button>
                            ))}
                        </div>
                    ) : <p className="cm-note">{brief.outsideCustomers ? `No customer is past ${followDays} days.` : "No customers in this selection."}</p>}
                </article>
            </div>
            ) : null}
        </section>
    );
}
