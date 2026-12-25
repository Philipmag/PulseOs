import { useApi, type Insights } from "./api.js";
import { Empty, Link, Ready, isWeb, useWorkspace, when } from "./ui.js";

const n = (v: number): string => v.toLocaleString(undefined, { maximumFractionDigits: 2 });

export function Results() {
  const { at, catalog, channel } = useWorkspace();
  const insights = useApi<Insights>(at("/insights"));
  return (
    <>
      <header className="page"><h1>Results</h1><p className="hint">Last 180 days</p></header>
      <Ready of={insights}>
        {({ posts, learned, comparedPosts, totals }) => posts.length === 0 ? (
          <Empty title="No results yet"><p>Publish a post with a link to your site. Visits and sign-ups it brings are counted here.</p><Link to="/" className="btn main">Review drafts</Link></Empty>
        ) : (
          <>
            <dl className="totals">
              <div className="hero"><dt>Conversions</dt><dd>{n(totals.conversions)}</dd></div>
              <div><dt>Conversion value</dt><dd>{n(totals.value)}</dd></div>
              <div><dt>Visits from posts</dt><dd>{n(totals.clicks)}</dd></div>
              <div><dt>Posts</dt><dd>{n(totals.posts)}</dd></div>
            </dl>
            {!catalog.tracksLinks && <p className="note">Visits are not being counted. Set PUBLIC_URL to this server’s public address to turn tracked links on.</p>}
            {totals.conversions === 0 && <p className="hint">To count sign-ups and sales, add the snippet from <Link to="/settings">Settings</Link> to your site.</p>}
            <section>
              <h2>What works for you</h2>
              {learned.length ? (
                <ul className="learned">
                  {learned.map((l) => <li key={l.summary}>{l.summary}<span className="hint">{l.confidence === "early" ? "Early sign" : "Well supported"}</span></li>)}
                </ul>
              ) : (
                <p className="hint">{comparedPosts < 3 ? `We compare posts once they are a day old. ${comparedPosts} so far, and it takes at least three of a kind.` : "Nothing stands out from your usual result yet."}</p>
              )}
              {learned.length > 0 && <p className="hint">New drafts are written with this in mind. One in four tries something else, so you keep finding out.</p>}
            </section>
            <section>
              <h2>Posts</h2>
              <div className="scroll" tabIndex={0} role="region" aria-label="Posts and their results">
                <table>
                  <thead><tr><th>Post</th><th>Conversions</th><th>Visits</th><th>Likes</th><th>Replies</th><th>Shares</th></tr></thead>
                  <tbody>
                    {posts.map((p) => (
                      <tr key={p.id}>
                        <td>
                          <span className="clip">{isWeb(p.url) ? <a href={p.url} target="_blank" rel="noreferrer">{p.title ?? p.body}</a> : (p.title ?? p.body)}</span>
                          <span className="hint">{channel(p.platform)?.label}{p.publishedAt && `, ${when(p.publishedAt)}`}</span>
                        </td>
                        {[p.conversions, p.clicks].map((v, i) => <td key={i}>{n(v)}</td>)}
                        {[p.likes, p.comments, p.shares].map((v, i) => <td key={i}>{channel(p.platform)?.readsResults ? n(v) : <span title={`${channel(p.platform)?.label} does not report this`}>n/a</span>}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </Ready>
    </>
  );
}
