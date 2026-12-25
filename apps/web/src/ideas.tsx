import { useState } from "react";
import { api, useAction, useApi, type Idea, type Signal } from "./api.js";
import { Button, ChannelSelect, Empty, Field, Problem, Ready, host, isWeb, navigate, useDefaultChannel, useWorkspace } from "./ui.js";

export function Ideas() {
  const { at } = useWorkspace();
  const ideas = useApi<Idea[]>(at("/ideas"));
  const signals = useApi<Signal[]>(at("/signals"));
  const fallback = useDefaultChannel();
  const [platform, setPlatform] = useState(fallback);
  const { busy, error, run } = useAction();
  const write = (idea: Idea) => run(idea.id, async () => { await api(at("/posts"), "POST", { platform, ideaId: idea.id }); navigate("/"); });
  const find = () => run("find", async () => { await api(at("/ideas"), "POST"); await ideas.reload(); });
  const dismiss = (id: string) => run(`x${id}`, async () => { await api(at(`/ideas/${id}`), "DELETE"); await ideas.reload(); });

  return (
    <>
      <header className="page">
        <h1>Ideas</h1>
        <div className="row">
          <label className="inline">Write for <ChannelSelect value={platform} onChange={setPlatform} /></label>
          <Button busy={busy === "find"} busyLabel="Finding ideas…" onClick={() => void find()}>Find more</Button>
        </div>
      </header>
      <Problem>{error}</Problem>
      <div className="split">
        <Ready of={ideas}>
          {(list) => list.length ? (
            <ol className="ideas">
              {list.map((idea) => {
                const s = idea.scoreComponents;
                return (
                  <li key={idea.id}>
                    <h2>{idea.topic}</h2>
                    {s.angle && <p>{s.angle}</p>}
                    {s.why && <p className="hint">{s.why}</p>}
                    {!!s.signals?.length && (
                      <details>
                        <summary>{s.signals.length === 1 ? "A customer said this" : `${s.signals.length} customers said this`}</summary>
                        {s.signals.map((c, i) => (
                          <blockquote key={i} className="source"><p>{c.text}</p>{isWeb(c.url) && <a href={c.url} target="_blank" rel="noreferrer">{host(c.url)}</a>}</blockquote>
                        ))}
                      </details>
                    )}
                    <div className="row">
                      <Button busy={busy === idea.id} busyLabel="Writing and checking…" disabled={!!busy} onClick={() => void write(idea)}>Write it</Button>
                      <Button look="quiet" disabled={!!busy} onClick={() => void dismiss(idea.id)}>Not for us</Button>
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : (
            <Empty title="No ideas yet">
              <p>Add a few customer comments first if you have them. Ideas built on real words are sharper.</p>
              <Button look="main" busy={busy === "find"} busyLabel="Finding ideas…" onClick={() => void find()}>Find ideas</Button>
            </Empty>
          )}
        </Ready>
        <aside className="side">
          <OwnBrief platform={platform} />
          <Comments signals={signals.data ?? []} error={signals.error} reload={signals.reload} />
        </aside>
      </div>
    </>
  );
}

function OwnBrief({ platform }: { platform: string }) {
  const { at, catalog, channel } = useWorkspace();
  const [brief, setBrief] = useState("");
  const [link, setLink] = useState("");
  const { busy, error, run } = useAction();
  return (
    <form onSubmit={(e) => { e.preventDefault(); void run("write", async () => { await api(at("/posts"), "POST", { platform, brief, ...(link ? { linkUrl: link } : {}) }); navigate("/"); }); }}>
      <h2>Your own idea</h2>
      <Field label="What is it about?" hint="Facts you put here count as sources.">{(id) => <textarea id={id} rows={4} required value={brief} onChange={(e) => setBrief(e.target.value)} />}</Field>
      <Field label="Link (optional)" hint={catalog.tracksLinks ? "We count the visits it brings." : "Visits are not counted until this server has a public address."}>
        {(id) => <input id={id} type="url" placeholder="https://" value={link} onChange={(e) => setLink(e.target.value)} />}
      </Field>
      <Problem>{error}</Problem>
      <Button type="submit" busy={busy === "write"} busyLabel="Writing and checking…">Write for {channel(platform)?.label}</Button>
    </form>
  );
}

function Comments({ signals, error: loadError, reload }: { signals: Signal[]; error?: string; reload: () => Promise<void> }) {
  const { at } = useWorkspace();
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  return (
    <section>
      <h2>Customer comments</h2>
      <form onSubmit={(e) => { e.preventDefault(); void run("add", async () => { await api(at("/signals"), "POST", { text }); setText(""); await reload(); }); }}>
        <Field label="Paste an email, review or support message">{(id) => <textarea id={id} rows={3} required minLength={10} value={text} onChange={(e) => setText(e.target.value)} />}</Field>
        <Button type="submit" busy={busy === "add"}>Add comment</Button>
      </form>
      <form onSubmit={(e) => { e.preventDefault(); void run("search", async () => { setFound(null); const r = await api<{ added: number }>(at("/signals/search"), "POST", { query }); setFound(r.added ? `Added ${r.added} comments.` : "Nothing new for that search."); await reload(); }); }}>
        <Field label="Or search Hacker News">{(id) => <input id={id} required minLength={2} placeholder="chasing late invoices" value={query} onChange={(e) => setQuery(e.target.value)} />}</Field>
        <Button type="submit" busy={busy === "search"} busyLabel="Searching…">Search</Button>
        {found && <p className="hint" role="status">{found}</p>}
      </form>
      <Problem>{error ?? loadError}</Problem>
      {signals.length > 0 && (
        <details>
          <summary>{signals.length} saved</summary>
          <ul className="lines">
            {signals.map((s) => (
              <li key={s.id} className="comment">
                <p>{s.rawContent.slice(0, 280)}{s.rawContent.length > 280 && "…"}</p>
                <div className="row">
                  {isWeb(s.sourceUrl) && <a href={s.sourceUrl} target="_blank" rel="noreferrer">{host(s.sourceUrl)}</a>}
                  <Button look="quiet" onClick={() => void run("rm", async () => { await api(at(`/signals/${s.id}`), "DELETE"); await reload(); })}>Remove</Button>
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
