"use client";

import { useState } from "react";
import { answerCustomerQuestion } from "@/lib/customer-ask";

const EXAMPLES = [
    "Who needs follow-up?",
    "Who are the largest customers?",
    "Which month was strongest?",
    "Which machines have not sold?",
];

export default function CommandAssistant({ context, onApply, onOpenCustomer }) {
    const [open, setOpen] = useState(false);
    const [draft, setDraft] = useState("");
    const [answer, setAnswer] = useState(null);

    function ask(value) {
        const next = answerCustomerQuestion(value, context);
        setAnswer(next);
        setDraft(value);
    }

    return (
        <div className="cm-assist">
            {open ? (
                <section className="cm-assist-panel" aria-label="Ask about this selection">
                    <header className="cm-assist-head">
                        <div>
                            <strong>Ask</strong>
                            <p>Answers use the customers, orders, and machines in this selection.</p>
                        </div>
                        <button type="button" className="cm-assist-close" onClick={() => setOpen(false)} aria-label="Close">
                            ×
                        </button>
                    </header>
                    <form
                        className="cm-ask-form"
                        onSubmit={(event) => {
                            event.preventDefault();
                            ask(draft);
                        }}
                    >
                        <input
                            value={draft}
                            onChange={(event) => setDraft(event.target.value)}
                            placeholder="Follow-up, a customer, a branch, a month…"
                            aria-label="Question"
                        />
                        <button type="submit">Ask</button>
                    </form>
                    <div className="cm-ask-body">
                        {answer ? (
                            <div className="cm-ask-answer">
                                <h3>{answer.title}</h3>
                                <p>{answer.summary}</p>
                                {answer.rows?.length ? (
                                    <ul>
                                        {answer.rows.map((row) => (
                                            <li key={`${row.label}-${row.detail}`}>
                                                {row.id ? (
                                                    <button type="button" onClick={() => onOpenCustomer?.(row.id)}>
                                                        <strong>{row.label}</strong>
                                                        <span>{row.detail}</span>
                                                    </button>
                                                ) : (
                                                    <span className="cm-ask-line"><strong>{row.label}</strong><span>{row.detail}</span></span>
                                                )}
                                            </li>
                                        ))}
                                    </ul>
                                ) : null}
                                {answer.action ? (
                                    <button
                                        type="button"
                                        className="cm-ask-go"
                                        onClick={() => {
                                            onApply?.(answer.action);
                                            setOpen(false);
                                        }}
                                    >
                                        {answer.action.label}
                                    </button>
                                ) : null}
                            </div>
                        ) : (
                            <div className="cm-ask-examples">
                                {EXAMPLES.map((example) => (
                                    <button key={example} type="button" onClick={() => ask(example)}>
                                        {example}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                </section>
            ) : null}
            <button
                type="button"
                className="cm-assist-fab"
                onClick={() => setOpen((value) => !value)}
                aria-expanded={open}
            >
                {open ? "Close" : "Ask"}
            </button>
        </div>
    );
}
