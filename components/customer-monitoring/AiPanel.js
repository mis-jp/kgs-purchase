export default function AiPanel() {
    return (
        <section className="cm-ai" aria-label="AI submodule">
            <div className="cm-ai-hero">
                <p className="cm-ai-kicker">Submodule</p>
                <h2>AI</h2>
                <p>
                    This screen is ready and waiting. It is not connected yet.
                    The next step is your instruction for what this AI should do.
                </p>
            </div>
            <div className="cm-ai-grid">
                <article>
                    <h3>Questions</h3>
                    <p>Waiting. Ask about customers, branches, or a year once this is connected.</p>
                </article>
                <article>
                    <h3>Drafts</h3>
                    <p>Waiting. Summaries and follow-ups will be written here.</p>
                </article>
                <article>
                    <h3>Saved prompts</h3>
                    <p>Waiting. Prompts you want to reuse will be listed here.</p>
                </article>
            </div>
            <div className="cm-ai-composer" aria-disabled="true">
                <input disabled placeholder="Waiting for instructions" />
                <button type="button" disabled>Send</button>
            </div>
        </section>
    );
}
