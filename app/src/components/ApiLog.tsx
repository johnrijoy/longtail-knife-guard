"use client";
// "Show the API": every CoinGecko call behind the numbers on screen, with its
// HTTP status, time, whether it was served from the server's cache, and the
// sha256 of the response (the same hashes the keeper puts in evidence_hash).
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import type { ApiCall } from "@/lib/types";

type Entry = { label: string; at: string; calls: ApiCall[] };
type Ctx = { show: boolean; setShow: (v: boolean) => void; entries: Entry[]; add: (label: string, calls?: ApiCall[]) => void };

const ApiCtx = createContext<Ctx | null>(null);

export function ApiLogProvider({ children }: { children: ReactNode }) {
  const [show, setShow] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const add = useCallback((label: string, calls?: ApiCall[]) => {
    if (!calls) return;
    setEntries((e) => [{ label, at: new Date().toLocaleTimeString(), calls }, ...e].slice(0, 20));
  }, []);
  return <ApiCtx.Provider value={{ show, setShow, entries, add }}>{children}</ApiCtx.Provider>;
}

export function useApiLog() {
  const c = useContext(ApiCtx);
  if (!c) throw new Error("ApiLogProvider missing");
  return c;
}

export function ApiToggle() {
  const { show, setShow } = useApiLog();
  return (
    <label className="toggle">
      <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
      Show the API
    </label>
  );
}

export function ApiPanel() {
  const { show, entries } = useApiLog();
  if (!show) return null;
  return (
    <div className="card api">
      <h2>CoinGecko API calls behind this screen</h2>
      <p className="muted small">Made on the server with the Analyst key (never sent to your browser). Base: pro-api.coingecko.com/api/v3</p>
      {entries.length === 0 && <p className="muted">No calls yet. Look up a pool or run the keeper.</p>}
      {entries.map((e, i) => (
        <div key={i} className="api-entry">
          <div className="small"><b>{e.label}</b> <span className="muted">{e.at}</span></div>
          <pre>
            {e.calls.length === 0
              ? "(no CoinGecko calls: served from cached study data)"
              : e.calls.map((c) => `GET ${c.path}\n  → ${c.status}${c.cached ? " (server cache)" : ` in ${c.ms} ms`}  sha256 ${c.sha256.slice(0, 16)}…`).join("\n")}
          </pre>
        </div>
      ))}
    </div>
  );
}
