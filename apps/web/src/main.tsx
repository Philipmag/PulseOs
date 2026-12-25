import "@fontsource-variable/schibsted-grotesk";
import "./styles.css";
import { useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { api, useApi, type Brand, type Catalog, type Connection } from "./api.js";
import { Ideas } from "./ideas.js";
import { Results } from "./results.js";
import { Schedule } from "./schedule.js";
import { Settings } from "./settings.js";
import { Onboarding, SignIn } from "./start.js";
import { Today } from "./today.js";
import { Link, Ready, WorkspaceContext, usePath } from "./ui.js";

const PAGES = [["/", "Today"], ["/ideas", "Ideas"], ["/schedule", "Schedule"], ["/results", "Results"], ["/settings", "Settings"]] as const;

function App() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  useEffect(() => {
    api("/auth/me").then(() => setSignedIn(true), () => setSignedIn(false));
    const out = (): void => setSignedIn(false);
    window.addEventListener("signed-out", out);
    return () => window.removeEventListener("signed-out", out);
  }, []);
  if (signedIn === null) return null;
  return signedIn ? <Home onSignOut={() => setSignedIn(false)} /> : <SignIn onDone={() => setSignedIn(true)} />;
}

function Home({ onSignOut }: { onSignOut: () => void }) {
  const brands = useApi<Brand[]>("/brands");
  const catalog = useApi<Catalog>("/channels");
  const [id, setId] = useState(() => localStorage.getItem("brand"));
  const [adding, setAdding] = useState(false);
  const choose = (next: string): void => {
    localStorage.setItem("brand", next);
    setId(next);
  };
  return (
    <Ready of={catalog}>{(cat) => <Ready of={brands}>{(list) => {
      const brand = list.find((b) => b.id === id) ?? list[0];
      if (!brand || adding) {
        return <Onboarding catalog={cat} onCreated={(b) => { choose(b); setAdding(true); }} onDone={async () => { await brands.reload(); setAdding(false); }} />;
      }
      return (
        <Shell key={brand.id} brand={brand} catalog={cat} reloadBrands={brands.reload} onSignOut={onSignOut}>
          {list.length > 1 && <select aria-label="Brand" value={brand.id} onChange={(e) => choose(e.target.value)}>{list.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>}
          <button type="button" className="btn quiet" onClick={() => setAdding(true)}>Add a brand</button>
        </Shell>
      );
    }}</Ready>}</Ready>
  );
}

function Shell({ brand, catalog, reloadBrands, onSignOut, children }: { brand: Brand; catalog: Catalog; reloadBrands: () => Promise<void>; onSignOut: () => void; children: ReactNode }) {
  const path = usePath();
  const at = (p: string): string => `/brands/${brand.id}${p}`;
  const connections = useApi<Connection[]>(at("/connections"));
  const page = PAGES.find(([p]) => p === path) ?? PAGES[0];
  useEffect(() => {
    document.title = `${page[1]} · ${brand.name}`;
  }, [page, brand.name]);
  return (
    <div className="shell">
      <a className="skip" href="#main">Skip to content</a>
      <nav aria-label="Main">
        <p className="brand">{brand.name}</p>
        <ul>{PAGES.map(([to, label]) => <li key={to}><Link to={to} aria-current={to === page[0] ? "page" : undefined}>{label}</Link></li>)}</ul>
        <div className="foot">{children}</div>
      </nav>
      <main id="main" tabIndex={-1}>
        <Ready of={connections}>{(list) => (
          <WorkspaceContext value={{ brand, reloadBrands, catalog, connections: list, reloadConnections: connections.reload, at, channel: (c) => catalog.channels.find((x) => x.id === c) }}>
            {page[0] === "/" ? <Today /> : page[0] === "/ideas" ? <Ideas /> : page[0] === "/schedule" ? <Schedule /> : page[0] === "/results" ? <Results /> : <Settings onSignOut={onSignOut} />}
          </WorkspaceContext>
        )}</Ready>
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
