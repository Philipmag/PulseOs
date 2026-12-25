import { useMemo, useState } from "react";
import { api, useAction, type Claim, type Post } from "./api.js";
import { Button, Field, Link, Problem, host, isWeb, useWorkspace, when } from "./ui.js";

interface Mark { start: number; end: number; kind: "good" | "bad"; claim?: number }

/** Finds sourced claims and blocked words in the text. Problems win where they overlap. */
export function findMarks(body: string, claims: Claim[], problems: string[]): Mark[] {
  const marks: Mark[] = [];
  const free = (s: number, e: number): boolean => marks.every((m) => e <= m.start || s >= m.end);
  for (const p of problems) {
    for (let at = body.toLowerCase().indexOf(p.toLowerCase()); p && at >= 0; at = body.toLowerCase().indexOf(p.toLowerCase(), at + p.length)) {
      if (free(at, at + p.length)) marks.push({ start: at, end: at + p.length, kind: "bad" });
    }
  }
  claims.forEach((c, claim) => {
    const at = c.supported ? body.indexOf(c.text) : -1;
    if (at >= 0 && free(at, at + c.text.length)) marks.push({ start: at, end: at + c.text.length, kind: "good", claim });
  });
  return marks.sort((a, b) => a.start - b.start);
}

function MarkedText({ post, open, onOpen }: { post: Post; open: number | null; onOpen: (n: number | null) => void }) {
  const parts = useMemo(() => {
    const problems = (post.issues ?? []).flatMap((i) => (i.code === "length" ? [] : (/"([^"]+)"/.exec(i.message)?.slice(1) ?? [])));
    const marks = findMarks(post.body, post.claims ?? [], problems);
    let at = 0;
    const out: Array<{ text: string; mark?: Mark }> = [];
    for (const m of marks) {
      out.push({ text: post.body.slice(at, m.start) }, { text: post.body.slice(m.start, m.end), mark: m });
      at = m.end;
    }
    return [...out, { text: post.body.slice(at) }];
  }, [post]);
  return (
    <div className="body">
      {parts.map(({ text, mark }, i) =>
        !mark ? text : mark.kind === "bad" ? (
          <mark key={i} className="bad">{text}</mark>
        ) : (
          // A real button cannot wrap across lines like text does.
          <mark
            key={i}
            role="button"
            tabIndex={0}
            className="good"
            aria-expanded={open === mark.claim}
            onClick={() => onOpen(open === mark.claim ? null : mark.claim!)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" && e.key !== " ") return;
              e.preventDefault();
              onOpen(open === mark.claim ? null : mark.claim!);
            }}
          >
            {text}
          </mark>
        ),
      )}
    </div>
  );
}

const inAnHour = (): string => {
  const d = new Date(Date.now() + 3_600_000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

/** One draft with its evidence, and the three things an owner can do with it. */
export function Draft({ post, onChange, onSent }: { post: Post; onChange: () => Promise<void>; onSent: (message: string) => void }) {
  const { at, channel, connections } = useWorkspace();
  const { busy, error, run } = useAction();
  const [mode, setMode] = useState<"read" | "edit" | "reject">("read");
  const [title, setTitle] = useState(post.title ?? "");
  const [body, setBody] = useState(post.body);
  const [reason, setReason] = useState("");
  const [later, setLater] = useState(false);
  const [time, setTime] = useState(inAnHour);
  const [open, setOpen] = useState<number | null>(null);
  const info = channel(post.platform);
  const accounts = connections.filter((c) => c.platform === post.platform);
  const [account, setAccount] = useState("");
  const connectionId = accounts.some((a) => a.id === account) ? account : accounts[0]?.id;

  const issues = post.issues ?? [];
  const blocked = issues.filter((i) => i.level === "block");
  const mustEdit = blocked.some((i) => i.code === "length" || i.code === "title");
  const sources = (post.claims ?? []).filter((c) => c.supported && post.body.includes(c.text));
  const claim = open === null ? undefined : post.claims?.[open];
  const length = [...new Intl.Segmenter().segment(body)].length;
  const path = at(`/posts/${post.id}`);

  const save = () =>
    run("save", async () => {
      await api(path, "PATCH", { body, ...(info?.needsTitle ? { title } : {}) });
      await onChange();
      setMode("read");
    });
  const schedule = (override: boolean) =>
    run("schedule", async () => {
      try {
        await api(`${path}/schedule`, "POST", { connectionId, override, ...(later ? { at: new Date(time).toISOString() } : {}) });
        onSent(later ? `Scheduled for ${when(new Date(time).toISOString())}.` : `On its way to ${info?.label}. It shows up under Results once it is out.`);
      } finally {
        await onChange(); // The check runs again on scheduling, so problems may be new.
      }
    });
  const reject = () =>
    run("reject", async () => {
      await api(`${path}/reject`, "POST", { reason });
      await onChange();
    });

  return (
    <article className="draft" aria-label={`Draft for ${info?.label ?? post.platform}`}>
      <div className="sheet">
        <header>
          <strong>{info?.label ?? post.platform}</strong>
          <span className="num">{length.toLocaleString()} of {info?.limit.toLocaleString()} characters</span>
        </header>
        {mode === "edit" ? (
          <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
            {info?.needsTitle && <Field label="Title">{(id) => <input id={id} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>}
            <Field label="Post">{(id) => <textarea id={id} className="editor" value={body} onChange={(e) => setBody(e.target.value)} autoFocus />}</Field>
            <Problem>{error}</Problem>
            <div className="row">
              <Button type="submit" look="main" busy={busy === "save"} busyLabel="Checking…">Save and check</Button>
              <Button onClick={() => { setBody(post.body); setTitle(post.title ?? ""); setMode("read"); }}>Cancel</Button>
            </div>
          </form>
        ) : (
          <>
            {post.title && <h2>{post.title}</h2>}
            <MarkedText post={post} open={open} onOpen={setOpen} />
            {claim && (
              <blockquote className="source">
                <p>“{claim.sourceQuote}”</p>
                {isWeb(claim.sourceUrl) ? <a href={claim.sourceUrl} target="_blank" rel="noreferrer">{host(claim.sourceUrl)}</a> : <span>From what you told us</span>}
              </blockquote>
            )}
          </>
        )}
      </div>

      {mode !== "edit" && (
        <aside>
          <section>
            <h3>{blocked.length ? "Fix before it goes out" : "Checked"}</h3>
            {issues.length > 0 && (
              <ul className="issues">{issues.map((i, n) => <li key={n} className={i.level}>{i.message}</li>)}</ul>
            )}
            <p className="hint">
              {sources.length
                ? `${sources.length === 1 ? "The green underline is a claim" : `The ${sources.length} green underlines are claims`} we found in your own material. Select one to see where.`
                : blocked.length ? "" : "This one cites nothing from your material."}
            </p>
          </section>
          {post.rationale && <section><h3>Why this post</h3><p>{post.rationale}</p></section>}
          {!!post.metadata?.learned?.length && (
            <section>
              <h3>{post.metadata.experiment ? "Trying something new" : "Written using your results"}</h3>
              <ul>{post.metadata.learned.map((l) => <li key={l}>{l}</li>)}</ul>
            </section>
          )}

          {mode === "reject" ? (
            <form className="actions" onSubmit={(e) => { e.preventDefault(); void reject(); }}>
              <Field label="What was wrong with it?" hint="Later drafts are told this.">{(id) => <textarea id={id} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />}</Field>
              <Problem>{error}</Problem>
              <div className="row">
                <Button type="submit" look="danger" busy={busy === "reject"}>Reject draft</Button>
                <Button onClick={() => setMode("read")}>Cancel</Button>
              </div>
            </form>
          ) : (
            <div className="actions">
              {accounts.length > 1 && (
                <Field label="Account">{(id) => (
                  <select id={id} value={connectionId} onChange={(e) => setAccount(e.target.value)}>
                    {accounts.map((a) => <option key={a.id} value={a.id}>{a.platformAccountName}</option>)}
                  </select>
                )}</Field>
              )}
              {connectionId && !mustEdit && (
                <>
                  <label className="check"><input type="checkbox" checked={later} onChange={(e) => setLater(e.target.checked)} /> Send it later</label>
                  {later && <input type="datetime-local" aria-label="Send at" value={time} onChange={(e) => setTime(e.target.value)} />}
                </>
              )}
              <Problem>{error}</Problem>
              <div className="row">
                {!connectionId ? (
                  <Link to="/settings" className="btn main">Connect {info?.label}</Link>
                ) : blocked.length === 0 ? (
                  <Button look="main" busy={busy === "schedule"} busyLabel="Sending…" onClick={() => void schedule(false)}>{later ? "Schedule" : "Publish now"}</Button>
                ) : null}
                <Button look={blocked.length && connectionId ? "main" : "plain"} onClick={() => setMode("edit")}>Edit</Button>
                <Button look="quiet" onClick={() => setMode("reject")}>Reject</Button>
              </div>
              {blocked.length > 0 && !mustEdit && connectionId && (
                <Button look="quiet" className="wide" busy={busy === "schedule"} onClick={() => void schedule(true)}>
                  I have checked this myself, {later ? "schedule" : "publish"} it
                </Button>
              )}
            </div>
          )}
        </aside>
      )}
    </article>
  );
}
