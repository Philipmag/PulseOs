import { useEffect, useState } from "react";
import { api, useAction, useApi, type Brand, type Catalog, type Idea, type Sync } from "./api.js";
import { Button, Field, Problem, navigate } from "./ui.js";

export function SignIn({ onDone }: { onDone: () => void }) {
  const status = useApi<{ signupOpen: boolean }>("/auth/status");
  const [creating, setCreating] = useState<boolean | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { busy, error, run } = useAction();
  const open = status.data?.signupOpen ?? false;
  const signup = open && (creating ?? true);
  return (
    <main className="door">
      <p className="brand">PulseOS</p>
      <h1>{signup ? "Marketing you can check" : "Welcome back"}</h1>
      {signup && <p>Give us your website. We write posts from it, show where each claim comes from, and count the customers they bring.</p>}
      <form onSubmit={(e) => { e.preventDefault(); void run("go", async () => { await api(signup ? "/auth/signup" : "/auth/login", "POST", { email, password }); onDone(); }); }}>
        <Field label="Email">{(id) => <input id={id} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
        <Field label="Password" hint={signup ? "At least 10 characters." : undefined}>{(id) => <input id={id} type="password" autoComplete={signup ? "new-password" : "current-password"} minLength={signup ? 10 : undefined} required value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
        <Problem>{error ?? status.error}</Problem>
        <Button type="submit" look="main" className="wide" busy={busy === "go"}>{signup ? "Create account" : "Sign in"}</Button>
      </form>
      {open && <Button look="quiet" className="wide" onClick={() => setCreating(!signup)}>{signup ? "I already have an account" : "Create an account"}</Button>}
    </main>
  );
}

const STEPS: Array<[number, string]> = [[10, "Reading your website"], [25, "Working out what you sell and how you write"], [65, "Saving it as evidence"], [85, "Writing a summary"]];

export function Onboarding({ catalog, onCreated, onDone }: { catalog: Catalog; onCreated: (id: string) => void; onDone: () => Promise<void> }) {
  const [noSite, setNoSite] = useState(false);
  const [site, setSite] = useState("");
  const [name, setName] = useState("");
  const [about, setAbout] = useState("");
  const [id, setId] = useState<string | null>(null);
  const { busy, error, run } = useAction();

  const start = () => run("start", async () => {
    if (noSite) {
      const b = await api<Brand>("/brands", "POST", { name });
      await api(`/brands/${b.id}`, "PUT", { products: [{ name, description: about }] });
      await api(`/brands/${b.id}/sync`, "POST");
      setId(b.id);
      onCreated(b.id);
      return;
    }
    const url = URL.parse(/^https?:\/\//i.test(site) ? site : `https://${site}`);
    if (!url?.hostname.includes(".") && url?.hostname !== "localhost") throw new Error("Enter your website address, such as yourcompany.com.");
    const word = url!.hostname.replace(/^www\./, "").split(".")[0]!;
    const b = await api<Brand>("/brands", "POST", { name: word[0]!.toUpperCase() + word.slice(1), websiteUrl: url!.href });
    setId(b.id);
    onCreated(b.id);
  });

  if (id) return <Building id={id} catalog={catalog} onDone={onDone} />;
  return (
    <main className="door">
      <h1>{noSite ? "Tell us what you sell" : "What is your website?"}</h1>
      <form onSubmit={(e) => { e.preventDefault(); void start(); }}>
        {noSite ? (
          <>
            <Field label="Company or product name">{(f) => <input id={f} required value={name} onChange={(e) => setName(e.target.value)} />}</Field>
            <Field label="What it does, who it is for, and any numbers you can stand behind" hint="Drafts can only state facts you give us.">{(f) => <textarea id={f} rows={6} required minLength={20} value={about} onChange={(e) => setAbout(e.target.value)} />}</Field>
          </>
        ) : (
          <Field label="Website address" hint="We read up to six pages. Nothing is posted until you approve it.">{(f) => <input id={f} inputMode="url" autoComplete="url" autoCapitalize="none" spellCheck={false} required autoFocus placeholder="yourcompany.com" value={site} onChange={(e) => setSite(e.target.value.trim())} />}</Field>
        )}
        <Problem>{error}</Problem>
        <Button type="submit" look="main" className="wide" busy={busy === "start"}>{noSite ? "Continue" : "Read my website"}</Button>
      </form>
      <Button look="quiet" className="wide" onClick={() => setNoSite(!noSite)}>{noSite ? "Use my website instead" : "I do not have a website"}</Button>
    </main>
  );
}

function Building({ id, catalog, onDone }: { id: string; catalog: Catalog; onDone: () => Promise<void> }) {
  const sync = useApi<Sync | null>(`/brands/${id}/sync`);
  const finished = sync.data?.status === "completed" || sync.data?.status === "failed";
  const brand = useApi<Brand>(finished ? `/brands/${id}` : null);
  const [platform, setPlatform] = useState("linkedin");
  const { busy, error, run } = useAction();
  useEffect(() => {
    if (finished) return;
    const t = setInterval(() => void sync.reload(), 1000);
    return () => clearInterval(t);
  }, [finished, sync.reload]);

  if (!finished || !brand.data) {
    const progress = sync.data?.progress ?? 0;
    return (
      <main className="door">
        <h1>Getting to know you</h1>
        <ol className="steps" aria-live="polite">
          {STEPS.map(([from, label], i) => {
            const state = progress >= (STEPS[i + 1]?.[0] ?? 100) ? "done" : progress >= from || i === 0 ? "now" : "next";
            return <li key={label} className={state} aria-current={state === "now" ? "step" : undefined}>{label}</li>;
          })}
        </ol>
        <Problem>{sync.error}</Problem>
      </main>
    );
  }
  const b = brand.data;
  const warnings = sync.data?.output?.warnings ?? [];
  const failed = sync.data?.status === "failed";
  return (
    <main className="door wide">
      <h1>{failed ? "We could not finish reading" : "Here is what we understood"}</h1>
      {failed && <Problem>{sync.data?.error}</Problem>}
      {warnings.map((w) => <p key={w} className="note">{w}</p>)}
      {b.companyDescription && <p className="summary">{b.companyDescription}</p>}
      {!!b.products?.length && (<section><h2>What you sell</h2><ul>{b.products.map((p) => <li key={p.name}><strong>{p.name}</strong>{p.price && `, ${p.price}`}. {p.description}</li>)}</ul></section>)}
      {b.voiceRules.length > 0 && <section><h2>How you write</h2><ul>{b.voiceRules.map((r) => <li key={r}>{r}</li>)}</ul></section>}
      <p className="hint">You can correct what you sell and how you write in Settings.</p>
      <Problem>{error}</Problem>
      <div className="row">
        {!failed && (
          <>
            <Button look="main" busy={busy === "first"} busyLabel="Finding an idea and writing…" onClick={() => void run("first", async () => {
              const ideas = await api<Idea[]>(`/brands/${id}/ideas`, "POST");
              await api(`/brands/${id}/posts`, "POST", { platform, ideaId: ideas[0]?.id });
              navigate("/");
              await onDone();
            })}>Write my first post</Button>
            <label className="inline">for <select aria-label="Channel" value={platform} onChange={(e) => setPlatform(e.target.value)}>{catalog.channels.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></label>
          </>
        )}
        <Button look={failed ? "main" : "quiet"} onClick={() => { navigate(failed ? "/settings" : "/"); void onDone(); }}>{failed ? "Open settings" : "Skip"}</Button>
      </div>
    </main>
  );
}
