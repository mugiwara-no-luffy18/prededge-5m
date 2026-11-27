import { entryPrice } from "@/lib/pred/engine";
import { fmtCents, fmtClock, fmtMoney, fmtPx, signedMoney, signedPctPoints } from "@/lib/pred/format";
import type { BookLevel, PaperFill, Params, PolyQuote, Side } from "@/lib/pred/types";
import type { LiveSignal } from "@/lib/pred/engine";

type Props = {
  now: number | null;
  price: number | null;
  changePct: number | null;
  open: number | null;
  windowStart: number;
  sigma: number;
  signal: LiveSignal | null;
  poly: PolyQuote | null;
  book: { bids: BookLevel[]; asks: BookLevel[] } | null;
  bookSim: boolean;
  oddsLive: boolean;
  spotLive: boolean;
  params: Params;
  paper: PaperFill[];
  equity: number;
  available: number;
  armed: boolean;
  onArm: (armed: boolean) => void;
  onBuy: (side: Side) => void;
  onResetPaper: () => void;
};

export function DeskPanel(props: Props) {
  const remain = props.now == null ? null : Math.max(0, (props.windowStart + 300_000 - props.now) / 1000);
  const elapsed = remain == null ? 0 : 1 - remain / 300;
  const s = props.signal;
  const upTone = s && s.deltaPct >= 0 ? "text-up" : "text-down";

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
      <section className="rounded-md border border-border bg-surface p-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-xs uppercase tracking-wide text-faint">BTCUSDT · 5m window</div>
            <div className="mt-1 font-mono text-3xl text-fg">{props.price == null ? "—" : fmtPx(props.price)}</div>
            <div className="mt-1 font-mono text-xs text-muted">
              {props.changePct == null ? "24h —" : `${props.changePct > 0 ? "+" : ""}${props.changePct.toFixed(2)}% 24h`}
              <span className="text-faint"> · σ {(props.sigma * 10000).toFixed(1)} bp</span>
            </div>
          </div>
          <div className="text-right">
            <div className="font-mono text-2xl text-fg">{remain == null ? "—" : fmtClock(remain)}</div>
            <div className="text-xs text-faint">remaining</div>
          </div>
        </div>
        <div className="mt-3 h-1 bg-surface-2">
          <div className="h-full bg-up" style={{ width: `${Math.min(100, Math.max(0, elapsed * 100))}%` }} />
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Window open" value={props.open == null ? "—" : fmtPx(props.open)} />
          <Stat label="Delta" value={s ? signedPctPoints(s.deltaPct) : "—"} tone={upTone} />
          <Stat label="Model P(up)" value={s ? fmtCents(s.pUp) : "—"} />
          <Stat label="Market mid" value={s ? fmtCents(s.mid) : "—"} />
        </dl>

        <div className="mt-4 rounded-sm border border-border bg-bg p-3">
          <div className="flex items-baseline justify-between gap-3">
            <div className={`font-mono text-xl ${s?.side === "UP" ? "text-up" : s?.side === "DOWN" ? "text-down" : "text-fg"}`}>
              {s?.label ?? "—"}
            </div>
            <div className="font-mono text-sm text-muted">
              {s?.edge == null ? "" : `edge ${s.edge >= 0 ? "+" : ""}${(s.edge * 100).toFixed(1)}%`}
            </div>
          </div>
          <p className="mt-1 text-sm text-muted">{s?.detail ?? "Waiting for a spot print."}</p>
          {s ? (
            <div className="mt-3">
              <div className="relative h-1.5 bg-surface-2">
                <div className="absolute inset-y-0 left-0 bg-up/80" style={{ width: `${s.pUp * 100}%` }} />
                <div className="absolute -top-1 h-3.5 w-px bg-fg" style={{ left: `${s.mid * 100}%` }} />
              </div>
              <div className="mt-1 flex justify-between font-mono text-xs text-faint">
                <span>model</span>
                <span>mark</span>
              </div>
            </div>
          ) : null}
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
            <div className="font-mono text-muted">
              UP ask {s ? fmtCents(s.yesAsk) : "—"} · edge {s ? `${(s.edgeUp * 100).toFixed(1)}%` : "—"}
            </div>
            <div className="font-mono text-muted">
              DOWN ask {s ? fmtCents(s.noAsk) : "—"} · edge {s ? `${(s.edgeDown * 100).toFixed(1)}%` : "—"}
            </div>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => props.onArm(!props.armed)}
            className={
              props.armed
                ? "h-11 rounded-sm bg-up px-3 text-sm font-medium text-bg"
                : "h-11 rounded-sm border border-border px-3 text-sm text-fg hover:bg-surface-2"
            }
          >
            {props.armed ? "Scanner armed" : "Arm scanner"}
          </button>
          <button
            type="button"
            disabled={!s || props.available < 0.5 || props.open == null}
            onClick={() => props.onBuy("UP")}
            className="h-11 rounded-sm border border-border px-3 text-sm text-up hover:bg-surface-2 disabled:opacity-40"
          >
            Paper UP
            {s ? ` ${fmtCents(entryPrice(s.yesAsk, props.params))}` : ""}
          </button>
          <button
            type="button"
            disabled={!s || props.available < 0.5 || props.open == null}
            onClick={() => props.onBuy("DOWN")}
            className="h-11 rounded-sm border border-border px-3 text-sm text-down hover:bg-surface-2 disabled:opacity-40"
          >
            Paper DOWN
            {s ? ` ${fmtCents(entryPrice(s.noAsk, props.params))}` : ""}
          </button>
        </div>
        <p className="mt-2 text-xs text-faint">
          Paper equity {fmtMoney(props.equity)} · available {fmtMoney(props.available)} · max{" "}
          {fmtMoney(props.params.maxStake)} / trade · no orders leave this browser
          {props.oddsLive ? "" : " · fill uses simulated odds"}.
          {props.spotLive ? "" : " Spot is a replay."}
        </p>
        {props.poly ? (
          <p className="mt-1 truncate text-xs text-muted">{props.poly.title}</p>
        ) : null}
      </section>

      <div className="flex flex-col gap-3">
        <section className="rounded-md border border-border bg-surface p-3">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs uppercase tracking-wide text-faint">Book · UP token</h3>
            <span className={`font-mono text-xs ${props.bookSim ? "text-warn" : "text-up"}`}>
              {props.bookSim ? "SIMULATED" : "CLOB"}
            </span>
          </div>
          <Book bids={props.book?.bids ?? []} asks={props.book?.asks ?? []} />
        </section>
        <section className="rounded-md border border-border bg-surface">
          <div className="flex items-center justify-between px-3 py-2">
            <h3 className="text-xs uppercase tracking-wide text-faint">Paper tape</h3>
            <button type="button" onClick={props.onResetPaper} className="text-xs text-muted hover:text-fg">
              Reset
            </button>
          </div>
          <div className="max-h-64 overflow-auto border-t border-border">
            {props.paper.length === 0 ? (
              <p className="px-3 py-6 text-sm text-muted">No paper fills yet. Arm the scanner or hit Paper UP / DOWN.</p>
            ) : (
              <ul>
                {props.paper.slice(0, 12).map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-2 border-b border-border px-3 py-2 font-mono text-xs">
                    <span className={p.side === "UP" ? "text-up" : "text-down"}>{p.side}</span>
                    <span className="text-muted">{fmtCents(p.entry)}</span>
                    <span className="text-faint">{p.status}</span>
                    <span className={p.status === "OPEN" ? "text-muted" : p.pnl >= 0 ? "text-up" : "text-down"}>
                      {p.status === "OPEN" ? "open" : signedMoney(p.pnl)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div>
      <div className="text-xs uppercase tracking-wide text-faint">{label}</div>
      <div className={`mt-1 font-mono text-sm ${tone ?? "text-fg"}`}>{value}</div>
    </div>
  );
}

function Book({ bids, asks }: { bids: BookLevel[]; asks: BookLevel[] }) {
  const max = Math.max(1, ...bids.map((b) => b.size), ...asks.map((a) => a.size));
  if (!bids.length && !asks.length) {
    return <p className="text-sm text-muted">No depth yet.</p>;
  }
  return (
    <div className="grid grid-cols-2 gap-3 font-mono text-xs">
      <div>
        {bids.map((l) => (
          <Row key={`b${l.price}`} price={l.price} size={l.size} max={max} side="bid" />
        ))}
      </div>
      <div>
        {asks.map((l) => (
          <Row key={`a${l.price}`} price={l.price} size={l.size} max={max} side="ask" />
        ))}
      </div>
    </div>
  );
}

function Row({ price, size, max, side }: { price: number; size: number; max: number; side: "bid" | "ask" }) {
  return (
    <div className="relative flex items-center justify-between py-1">
      <div
        className={`absolute inset-y-0 ${side === "bid" ? "right-0 bg-up/15" : "left-0 bg-down/15"}`}
        style={{ width: `${Math.min(100, (size / max) * 100)}%` }}
      />
      <span className={`relative ${side === "bid" ? "text-up" : "text-down"}`}>{fmtCents(price)}</span>
      <span className="relative text-muted">{size >= 1000 ? `${(size / 1000).toFixed(1)}k` : size.toFixed(0)}</span>
    </div>
  );
}
