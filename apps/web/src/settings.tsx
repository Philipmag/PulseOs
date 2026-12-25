import { useState, type FormEvent } from "react";
import { api, useAction, useApi, type ApiKey, type Channel } from "./api.js";
import { Button, CopyBox, Field, Problem, Ready, useWorkspace } from "./ui.js";

const lines = (s: string): string[] => s.split("\n").map((l) => l.trim()).filter(Boolean);

export function Settings({ onSignOut }: { onSignOut: () => void }) {
  return (
    <>
      <header className="page"><h1>Settings</h1></header>
      <div className="settings">
        <Channels />
        <Company />
        <Voice />
        <Material />
        <Conversions />
        <Agents />
        <Account onSignOut={onSignOut} />
      </div>
    </>
  );
}

function Channels() {
  const { catalog, connections, reloadConnections, at, channel } = useWorkspace();
  const [adding, setAdding] = useState<Channel | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const { busy, error, run } = useAction();
  const connect = (e: FormEvent) => {
    e.preventDefault();
    void run("connect", async () => {
      await api(at("/connections"), "POST", { platform: adding!.id, credentials: values });
      setAdding(null);
      setValues({});
      await reloadConnections();
    });
  };
  return (
    <section>
      <h2>Channels</h2>
      {connections.length > 0 && (
        <ul className="lines">
          {connections.map((c) => (
            <li key={c.id} className="slot">
              <span className="tag">{channel(c.platform)?.label}</span>
              <span>{c.platformAccountName}{c.status !== "active" && <span className="warn"> Connect it again</span>}</span>
              <Button look="quiet" busy={busy === c.id} onClick={() => { if (confirm("Disconnect this account? Its scheduled posts go back to drafts.")) void run(c.id, async () => { await api(at(`/connections/${c.id}`), "DELETE"); await reloadConnections(); }); }}>Disconnect</Button>
            </li>
          ))}
        </ul>
      )}
      <Field label="Connect a channel">{(id) => (
        <select id={id} value={adding?.id ?? ""} onChange={(e) => { setAdding(channel(e.target.value) ?? null); setValues({}); }}>
          <option value="">Choose one</option>
          {catalog.channels.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
      )}</Field>
      {adding && (
        <form onSubmit={connect}>
          <p>{adding.help}</p>
          {adding.fields.map((f) => (
            <Field key={f.key} label={f.label}>{(id) => (
              <input id={id} type={f.secret ? "password" : "text"} autoComplete="off" spellCheck={false} placeholder={f.placeholder} required={!f.label.includes("optional")} value={values[f.key] ?? ""} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} />
            )}</Field>
          ))}
          <Problem>{error}</Problem>
          <Button type="submit" look="main" busy={busy === "connect"} busyLabel="Checking…">Connect {adding.label}</Button>
          <p className="hint">Stored encrypted. It is never shown again or included in exports.</p>
        </form>
      )}
      {!adding && <Problem>{error}</Problem>}
    </section>
  );
}

function Company() {
  const { brand, reloadBrands, at } = useWorkspace();
  const [name, setName] = useState(brand.name);
  const [products, setProducts] = useState(brand.products ?? []);
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();
  const change = (i: number, part: object): void => {
    setSaved(false);
    setProducts(products.map((p, n) => (n === i ? { ...p, ...part } : p)));
  };
  return (
    <section>
      <h2>What you sell</h2>
      <form onSubmit={(e) => { e.preventDefault(); void run("save", async () => { await api(at(""), "PUT", { name, products }); await reloadBrands(); setSaved(true); }); }}>
        <Field label="Company name">{(id) => <input id={id} required value={name} onChange={(e) => { setName(e.target.value); setSaved(false); }} />}</Field>
        {products.map((p, i) => (
          <fieldset key={i} className="product">
            <Field label="Product">{(id) => <input id={id} required value={p.name} onChange={(e) => change(i, { name: e.target.value })} />}</Field>
            <Field label="Price">{(id) => <input id={id} value={p.price ?? ""} onChange={(e) => change(i, { price: e.target.value })} />}</Field>
            <div className="field wide"><Field label="What it does">{(id) => <textarea id={id} rows={2} value={p.description} onChange={(e) => change(i, { description: e.target.value })} />}</Field></div>
            <Button look="quiet" onClick={() => { setProducts(products.filter((_, n) => n !== i)); setSaved(false); }}>Remove</Button>
          </fieldset>
        ))}
        <p className="hint">Drafts can state anything written here, so keep it true.</p>
        <Problem>{error}</Problem>
        <div className="row">
          <Button type="submit" busy={busy === "save"}>Save</Button>
          <Button look="quiet" onClick={() => setProducts([...products, { name: "", description: "" }])}>Add a product</Button>
          {saved && <span role="status" className="hint">Saved</span>}
        </div>
      </form>
    </section>
  );
}

function Voice() {
  const { brand, reloadBrands, at } = useWorkspace();
  const [rules, setRules] = useState(brand.voiceRules.join("\n"));
  const [banned, setBanned] = useState(brand.bannedPhrases.join("\n"));
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();
  return (
    <section>
      <h2>Voice</h2>
      <form onChange={() => setSaved(false)} onSubmit={(e) => { e.preventDefault(); void run("save", async () => { await api(at(""), "PUT", { voiceRules: lines(rules), bannedPhrases: lines(banned) }); await reloadBrands(); setSaved(true); }); }}>
        <Field label="How you write" hint="One rule on each line. Your edits to drafts teach this too.">{(id) => <textarea id={id} rows={5} value={rules} onChange={(e) => setRules(e.target.value)} />}</Field>
        <Field label="Never write" hint="One word or phrase on each line. A draft with any of these cannot go out until it is fixed.">{(id) => <textarea id={id} rows={4} value={banned} onChange={(e) => setBanned(e.target.value)} />}</Field>
        <Problem>{error}</Problem>
        <Button type="submit" busy={busy === "save"}>Save voice</Button> {saved && <span role="status" className="hint">Saved</span>}
      </form>
    </section>
  );
}

function Material() {
  const { brand, reloadBrands, at } = useWorkspace();
  const [url, setUrl] = useState(brand.websiteUrl ?? "");
  const [done, setDone] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  return (
    <section>
      <h2>Your material</h2>
      <p className="hint">Every claim in a draft is checked against this.</p>
      <form onSubmit={(e) => { e.preventDefault(); void run("read", async () => { if (url && url !== brand.websiteUrl) await api(at(""), "PUT", { websiteUrl: url }); await api(at("/sync"), "POST"); await reloadBrands(); setDone("Reading it now. This takes about a minute."); }); }}>
        <Field label="Website">{(id) => <input id={id} type="url" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} />}</Field>
        <Button type="submit" busy={busy === "read"}>Read it again</Button>
      </form>
      <Field label="Add a file" hint="PDF, Word, text or audio. Read on the next sync.">{(id) => (
        <input id={id} type="file" disabled={!!busy} onChange={(e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          const form = new FormData();
          form.append("file", file);
          void run("file", async () => { setDone(null); await api(at("/files"), "POST", form); await api(at("/sync"), "POST"); setDone(`Added ${file.name}. Reading it now.`); });
        }} />
      )}</Field>
      <Problem>{error}</Problem>
      {done && <p role="status" className="hint">{done}</p>}
    </section>
  );
}

function Conversions() {
  const { catalog } = useWorkspace();
  return (
    <section>
      <h2>Count sign-ups and sales</h2>
      {!catalog.tracksLinks && <p className="note">Links are not tracked yet. Set PUBLIC_URL to this server’s public address first.</p>}
      <p>Add this to every page of your site. It sets no cookies and only remembers which post a visitor came from.</p>
      <CopyBox label="Website snippet" text={`<script src="${location.origin}/pulse.js"></script>`} />
      <p>Then call this when someone signs up or pays. The number is optional.</p>
      <CopyBox label="Conversion call" text={`pulse("signup", 19)`} />
    </section>
  );
}

function Agents() {
  const keys = useApi<ApiKey[]>("/auth/keys");
  const [name, setName] = useState("");
  const [canPublish, setCanPublish] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  return (
    <section>
      <h2>AI assistants and API</h2>
      <p>Let Claude, Cursor or your own code find ideas and write drafts here. Drafts still wait for you unless you allow publishing.</p>
      <Ready of={keys}>{(list) => list.length > 0 && (
        <ul className="lines">
          {list.map((k) => (
            <li key={k.id} className="slot">
              <span>{k.name}</span>
              <span className="hint">{k.canPublish ? "Can publish" : "Drafts only"}{k.lastUsedAt ? `, used ${new Date(k.lastUsedAt).toLocaleDateString()}` : ", not used yet"}</span>
              <Button look="quiet" onClick={() => { if (confirm(`Revoke ${k.name}? Anything using it stops working.`)) void run(k.id, async () => { await api(`/auth/keys/${k.id}`, "DELETE"); await keys.reload(); }); }}>Revoke</Button>
            </li>
          ))}
        </ul>
      )}</Ready>
      <form onSubmit={(e) => { e.preventDefault(); void run("key", async () => { const k = await api<{ key: string }>("/auth/keys", "POST", { name, canPublish }); setFresh(k.key); setName(""); setCanPublish(false); await keys.reload(); }); }}>
        <Field label="New key name">{(id) => <input id={id} required maxLength={60} placeholder="Claude on my laptop" value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <label className="check"><input type="checkbox" checked={canPublish} onChange={(e) => setCanPublish(e.target.checked)} /> Allow it to publish without me</label>
        <Problem>{error}</Problem>
        <Button type="submit" busy={busy === "key"}>Create key</Button>
      </form>
      {fresh && (
        <div role="status">
          <p>Copy this now. It is not shown again.</p>
          <CopyBox label="MCP configuration" text={JSON.stringify({ mcpServers: { pulseos: { type: "http", url: `${location.origin}/mcp`, headers: { Authorization: `Bearer ${fresh}` } } } }, null, 2)} />
        </div>
      )}
    </section>
  );
}

function Account({ onSignOut }: { onSignOut: () => void }) {
  const { brand, reloadBrands, at } = useWorkspace();
  const { busy, error, run } = useAction();
  const download = () => run("export", async () => {
    const data = await api<unknown>(at("/export"));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    a.download = `${brand.name}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });
  return (
    <section>
      <h2>Your data</h2>
      <p>The export holds your material, drafts, posts and results. Channel passwords are left out.</p>
      <Problem>{error}</Problem>
      <div className="row">
        <Button busy={busy === "export"} onClick={() => void download()}>Export everything</Button>
        <Button onClick={() => void run("out", async () => { await api("/auth/logout", "POST"); onSignOut(); })}>Sign out</Button>
        <Button look="danger" onClick={() => { if (confirm(`Delete ${brand.name}? Scheduled posts will not go out.`)) void run("del", async () => { await api(at(""), "DELETE"); await reloadBrands(); }); }}>Delete {brand.name}</Button>
      </div>
    </section>
  );
}
