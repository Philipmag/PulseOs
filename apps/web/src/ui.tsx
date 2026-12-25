import { createContext, useContext, useEffect, useId, useState, type ComponentProps, type ReactNode } from "react";
import type { Brand, Catalog, Channel, Connection, Loaded } from "./api.js";

export interface Workspace {
  brand: Brand;
  reloadBrands: () => Promise<void>;
  catalog: Catalog;
  connections: Connection[];
  reloadConnections: () => Promise<void>;
  /** Path under the current brand. */
  at: (path: string) => string;
  channel: (id: string) => Channel | undefined;
}
export const WorkspaceContext = createContext<Workspace | null>(null);
export const useWorkspace = (): Workspace => useContext(WorkspaceContext)!;

export function navigate(to: string): void {
  history.pushState(null, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo(0, 0);
}
export function usePath(): string {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const update = (): void => setPath(location.pathname);
    window.addEventListener("popstate", update);
    return () => window.removeEventListener("popstate", update);
  }, []);
  return path;
}
export function Link({ to, ...rest }: { to: string } & ComponentProps<"a">) {
  return (
    <a
      {...rest}
      href={to}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        navigate(to);
      }}
    />
  );
}

type ButtonProps = ComponentProps<"button"> & { look?: "main" | "plain" | "quiet" | "danger"; busy?: boolean; busyLabel?: string };
export function Button({ look = "plain", busy, busyLabel, children, disabled, className = "", ...rest }: ButtonProps) {
  return (
    <button type="button" {...rest} disabled={disabled || busy} aria-busy={busy} className={`btn ${look} ${className}`}>
      {busy ? (busyLabel ?? "Working…") : children}
    </button>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}

export const Problem = ({ children }: { children: ReactNode }) =>
  children ? <p role="alert" className="problem">{children}</p> : null;

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      {children}
    </div>
  );
}

/** Loading, failed or ready, handled the same way everywhere. */
export function Ready<T>({ of, children }: { of: Loaded<T>; children: (data: T) => ReactNode }) {
  if (of.data !== undefined) return children(of.data);
  if (of.error) {
    return (
      <Empty title="This did not load">
        <p>{of.error}</p>
        <Button onClick={() => void of.reload()}>Try again</Button>
      </Empty>
    );
  }
  return (
    <div className="skeleton" role="status" aria-label="Loading">
      <i /><i /><i />
    </div>
  );
}

export function ChannelSelect({ value, onChange, id }: { value: string; onChange: (id: string) => void; id?: string }) {
  const { catalog, connections } = useWorkspace();
  const connected = new Set(connections.map((c) => c.platform));
  const group = (on: boolean) => catalog.channels.filter((c) => connected.has(c.id) === on);
  return (
    <select id={id} aria-label="Channel" value={value} onChange={(e) => onChange(e.target.value)}>
      {group(true).length > 0 && <optgroup label="Connected">{group(true).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</optgroup>}
      <optgroup label="Not connected yet">{group(false).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</optgroup>
    </select>
  );
}
export const useDefaultChannel = (): string => useWorkspace().connections[0]?.platform ?? "linkedin";

export function CopyBox({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="copybox">
      <pre tabIndex={0} aria-label={label}>{text}</pre>
      <Button
        onClick={() => void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        })}
      >
        {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}

export const host = (url: string): string => {
  const u = URL.parse(url);
  return u ? u.host.replace(/^www\./, "") + (u.pathname === "/" ? "" : u.pathname) : url;
};
/** User-supplied addresses are only ever linked when they are web addresses. */
export const isWeb = (url: string | null | undefined): url is string => !!url && /^https?:\/\//i.test(url);
export const when = (iso: string): string =>
  new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
