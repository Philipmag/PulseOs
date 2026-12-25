import { useEffect, useState } from "react";
import { api, useAction, useApi, type Idea, type Post, type Sync } from "./api.js";
import { Draft } from "./draft.js";
import { Button, ChannelSelect, Empty, Link, Problem, Ready, useDefaultChannel, useWorkspace } from "./ui.js";

/** Shows the single most useful next step, then the rest of the queue. */
export function Today() {
  const { at, brand, channel, connections } = useWorkspace();
  const posts = useApi<Post[]>(at("/posts?status=draft,failed,needs_check"));
  const ideas = useApi<Idea[]>(at("/ideas"));
  const sync = useApi<Sync | null>(at("/sync"));
  const [chosen, setChosen] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  useEffect(() => {
    const t = setInterval(() => void posts.reload(), 20_000); // A post can fail after it was approved.
    return () => clearInterval(t);
  }, [posts.reload]);
  const reading = sync.data?.status === "running" || sync.data?.status === "queued";
  useEffect(() => {
    if (!reading) return;
    const t = setInterval(() => void sync.reload(), 2000);
    return () => clearInterval(t);
  }, [reading, sync.reload]);

  return (
    <Ready of={posts}>
      {(all) => {
        const stuck = all.filter((p) => p.status !== "draft");
        const drafts = all.filter((p) => p.status === "draft");
        const current = drafts.find((p) => p.id === chosen) ?? drafts[0];
        return (
          <>
            <header className="page">
              <h1>{stuck.length ? stuck.length === 1 ? "One post needs you" : `${stuck.length} posts need you` : drafts.length ? `${drafts.length} ${drafts.length === 1 ? "draft" : "drafts"} to review` : "Nothing waiting"}</h1>
            </header>
            {reading && <p className="note" role="status">Reading {brand.websiteUrl ? "your website" : "your material"} again. Drafts get better once this finishes.</p>}
            {sent && <p className="sent" role="status">{sent}</p>}
            {stuck[0] && <Stuck key={stuck[0].id} post={stuck[0]} more={stuck.length - 1} onChange={posts.reload} />}
            {current && <Draft key={current.id} post={current} onChange={posts.reload} onSent={setSent} />}
            {drafts.length > 1 && (
              <section>
                <h2>Also waiting</h2>
                <ul className="lines">
                  {drafts.filter((p) => p !== current).map((p) => (
                    <li key={p.id}>
                      <button type="button" className="line" onClick={() => { setChosen(p.id); window.scrollTo(0, 0); }}>
                        <span className="tag">{channel(p.platform)?.label}</span>
                        <span className="clip">{p.title ?? p.body}</span>
                        {p.issues?.some((i) => i.level === "block") && <span className="warn">Needs a fix</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {!all.length && <Next ideas={ideas.data ?? []} connected={connections.length > 0} onWritten={posts.reload} onIdeas={ideas.reload} />}
          </>
        );
      }}
    </Ready>
  );
}

function Stuck({ post, more, onChange }: { post: Post; more: number; onChange: () => Promise<void> }) {
  const { at, channel } = useWorkspace();
  const { busy, error, run } = useAction();
  const act = (name: string, path: string, body?: object) =>
    run(name, async () => {
      await api(at(`/posts/${post.id}/${path}`), "POST", body ?? {});
      await onChange();
    });
  const label = channel(post.platform)?.label;
  return (
    <section className="stuck">
      <h2>{post.status === "needs_check" ? `Did this reach ${label}?` : `${label} refused this post`}</h2>
      <p className="clip">{post.title ?? post.body}</p>
      <p>
        {post.status === "needs_check"
          ? `${label} did not answer clearly, so we stopped rather than risk posting twice. Look at your account, then tell us.`
          : post.lastError}
      </p>
      <Problem>{error}</Problem>
      <div className="row">
        {post.status === "needs_check" ? (
          <>
            <Button busy={busy === "yes"} onClick={() => void act("yes", "resolve", { published: true })}>It is there</Button>
            <Button busy={busy === "no"} onClick={() => void act("no", "resolve", { published: false })}>It is not, send it again</Button>
          </>
        ) : (
          <Button busy={busy === "back"} onClick={() => void act("back", "unschedule")}>Move back to drafts</Button>
        )}
        {more > 0 && <span className="hint">{more} more after this</span>}
      </div>
    </section>
  );
}

function Next({ ideas, connected, onWritten, onIdeas }: { ideas: Idea[]; connected: boolean; onWritten: () => Promise<void>; onIdeas: () => Promise<void> }) {
  const { at } = useWorkspace();
  const fallback = useDefaultChannel();
  const [platform, setPlatform] = useState(fallback);
  const { busy, error, run } = useAction();
  const idea = ideas[0];
  return (
    <Empty title={idea ? idea.topic : "Find something worth saying"}>
      <p>{idea ? idea.scoreComponents.why : "We look through your material and customer comments for five specific ideas."}</p>
      <Problem>{error}</Problem>
      <div className="row">
        {idea ? (
          <>
            <Button look="main" busy={busy === "go"} busyLabel="Writing and checking…" onClick={() => void run("go", async () => { await api(at("/posts"), "POST", { platform, ideaId: idea.id }); await Promise.all([onWritten(), onIdeas()]); })}>Write this post</Button>
            <ChannelSelect value={platform} onChange={setPlatform} />
          </>
        ) : (
          <Button look="main" busy={busy === "go"} busyLabel="Reading your material…" onClick={() => void run("go", async () => { await api(at("/ideas"), "POST"); await onIdeas(); })}>Find ideas</Button>
        )}
      </div>
      {!connected && <p className="hint">You can write now and <Link to="/settings">connect a channel</Link> when you are ready to publish.</p>}
    </Empty>
  );
}
