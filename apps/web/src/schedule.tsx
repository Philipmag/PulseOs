import { useEffect } from "react";
import { api, useAction, useApi, type Post } from "./api.js";
import { Button, Empty, Link, Problem, Ready, when, useWorkspace } from "./ui.js";

const dayOf = (iso: string): string => new Date(iso).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });

export function Schedule() {
  const { at, channel } = useWorkspace();
  const posts = useApi<Post[]>(at("/posts?status=scheduled,publishing"));
  const done = useApi<Post[]>(at("/posts?status=rejected"));
  const { busy, error, run } = useAction();
  useEffect(() => {
    const t = setInterval(() => void posts.reload(), 15_000);
    return () => clearInterval(t);
  }, [posts.reload]);
  const back = (id: string) => run(id, async () => { await api(at(`/posts/${id}/unschedule`), "POST"); await Promise.all([posts.reload(), done.reload()]); });

  return (
    <>
      <header className="page"><h1>Schedule</h1></header>
      <Problem>{error}</Problem>
      <Ready of={posts}>
        {(list) => list.length ? (
          <>
            {[...Map.groupBy(list, (p) => dayOf(p.scheduledAt!))].map(([day, items]) => (
              <section key={day} className="day">
                <h2>{day}</h2>
                <ul className="lines">
                  {items.map((p) => (
                    <li key={p.id} className="slot">
                      <time dateTime={p.scheduledAt!} title={when(p.scheduledAt!)}>{new Date(p.scheduledAt!).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</time>
                      <div>
                        <span className="tag">{channel(p.platform)?.label}</span>
                        <p className="lead">{p.title ?? p.body}</p>
                        {p.lastError && <p className="hint">Trying again. Last answer: {p.lastError}</p>}
                      </div>
                      {p.status === "publishing" ? <span className="hint">Sending…</span> : <Button look="quiet" busy={busy === p.id} onClick={() => void back(p.id)}>Back to drafts</Button>}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </>
        ) : (
          <Empty title="Nothing scheduled"><p>Approve a draft and it shows up here. What has gone out is under <Link to="/results">Results</Link>.</p></Empty>
        )}
      </Ready>
      {!!done.data?.length && (
        <details className="rejected">
          <summary>{done.data.length} rejected</summary>
          <ul className="lines">
            {done.data.map((p) => (
              <li key={p.id} className="slot"><span className="tag">{channel(p.platform)?.label}</span><p className="lead">{p.title ?? p.body}</p><Button look="quiet" busy={busy === p.id} onClick={() => void back(p.id)}>Restore</Button></li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
