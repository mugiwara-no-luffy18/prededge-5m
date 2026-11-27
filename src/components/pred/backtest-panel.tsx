import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, YAxis } from "recharts";
import type { BacktestResult, Params } from "@/lib/pred/types";
import { exportTradesCsv } from "@/lib/pred/engine";
import { downloadText, fmtCents, fmtMoney, fmtPct, fmtTimeUtc, signedMoney, signedPctPoints } from "@/lib/pred/format";

const btn =
  "inline-flex h-11 items-center justify-center gap-2 rounded-sm border border-border px-3 text-sm text-fg transition-colors duration-150 hover:bg-surface-2";

type Props = {
  result: BacktestResult;
  params: Params;
  title: string;
  detail: string;
};

export function BacktestPanel({ result, params, title, detail }: Props) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const k = result.kpis;
  const tone = k.net >= 0 ? "text-up" : "text-down";

  const exportCsv = () => downloadText("prededge-trades.csv", exportTradesCsv(result.trades), "text/csv");
  const exportJson = () => {
    const body = {
      generatedAt: new Date().toISOString(),
      params,
      title,
      kpis: {
        ...k,
        profitFactor: k.profitFactor != null && Number.isFinite(k.profitFactor) ? k.profitFactor : null,
      },
      calibration: result.calibration,
      skips: result.skips,
      trades: result.trades,
    };
    downloadText("prededge-backtest.json", JSON.stringify(body, null, 2), "application/json");
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-sm font-medium text-fg">{title}</h2>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted">{detail}</p>
        </div>
        <div className="flex gap-2">
          <button type="button" className={btn} onClick={exportCsv}>
            <Download className="size-4" aria-hidden />
            CSV
          </button>
          <button type="button" className={btn} onClick={exportJson}>
            <Download className="size-4" aria-hidden />
            JSON
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
        <Kpi label="Net P&L" value={signedMoney(k.net)} tone={tone} />
        <Kpi label="Win rate" value={k.trades ? fmtPct(k.winRate) : "—"} sub={`${k.trades} trades`} />
        <Kpi label="EV / trade" value={k.trades ? signedMoney(k.ev) : "—"} tone={k.ev >= 0 ? "text-up" : "text-down"} />
        <Kpi
          label="Profit factor"
          value={k.profitFactor == null ? "—" : Number.isFinite(k.profitFactor) ? k.profitFactor.toFixed(2) : "∞"}
          title="Gross wins divided by gross losses"
        />
        <Kpi label="Max drawdown" value={fmtPct(k.maxDd)} tone="text-down" />
        <Kpi
          label="Sharpe-style"
          value={k.sharpe == null ? "—" : k.sharpe.toFixed(2)}
          title="Mean trade P&L / standard deviation × square root of trade count. Not annualized."
        />
        <Kpi
          label="Brier"
          value={k.brier == null ? "—" : k.brier.toFixed(3)}
          sub={k.marketBrier == null ? undefined : `book ${k.marketBrier.toFixed(3)}`}
          title="Mean squared error of model P(up) versus the outcome. Lower is better. Book is the quoted mid."
        />
      </div>

      <p className="font-mono text-xs text-faint">
        {result.tested} windows after {result.warmup} vol warmup · {result.trades.length} fills
        {result.trades.length
          ? ` · avg entry ${fmtCents(result.trades.reduce((s, t) => s + t.entry, 0) / result.trades.length)}`
          : ""}
        {" · "}
        blocked {result.skips.momentum} flat · {result.skips.edge} edge · {result.skips.cap} price cap · tie settles Up
      </p>

      <section className="rounded-md border border-border bg-surface p-3">
        <div className="mb-2 flex items-baseline justify-between">
          <h3 className="text-xs uppercase tracking-wide text-faint">Equity</h3>
          <span className="font-mono text-xs text-muted">{fmtMoney(result.equity.at(-1)?.equity ?? params.bankroll)}</span>
        </div>
        <div className="h-44 min-w-0">
          {mounted ? (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={result.equity} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <YAxis
                  tick={{ fill: "var(--color-faint)", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={64}
                  tickFormatter={(v: number) =>
                    Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v))
                  }
                  domain={["auto", "auto"]}
                />
                <Tooltip
                  cursor={{ stroke: "var(--color-border)" }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const row = payload[0].payload as { t: number; equity: number; dd: number };
                    return (
                      <div className="rounded-sm border border-border bg-surface px-2 py-1 font-mono text-xs text-fg">
                        <div className="text-faint">{fmtTimeUtc(row.t)} UTC</div>
                        <div>{fmtMoney(row.equity)}</div>
                        <div className="text-down">DD {fmtPct(row.dd)}</div>
                      </div>
                    );
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="equity"
                  stroke="var(--color-up)"
                  fill="color-mix(in oklab, var(--color-up) 18%, transparent)"
                  strokeWidth={1.5}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-full rounded-sm bg-surface-2" />
          )}
        </div>
      </section>

      <section className="rounded-md border border-border bg-surface">
        <div className="flex items-center justify-between px-3 py-2">
          <h3 className="text-xs uppercase tracking-wide text-faint">Trade log</h3>
          <span className="font-mono text-xs text-muted">{result.trades.length}</span>
        </div>
        <div className="max-h-96 overflow-auto">
          <table className="w-full min-w-[720px] border-t border-border text-left">
            <thead className="sticky top-0 bg-surface text-xs uppercase tracking-wide text-faint">
              <tr>
                <th className="px-3 py-2 font-normal">Entry UTC</th>
                <th className="px-3 py-2 font-normal">Side</th>
                <th className="px-3 py-2 font-normal">Entry</th>
                <th className="px-3 py-2 font-normal">BTC Δ</th>
                <th className="px-3 py-2 font-normal">Edge</th>
                <th className="px-3 py-2 font-normal">Result</th>
                <th className="px-3 py-2 text-right font-normal">Net P&L</th>
              </tr>
            </thead>
            <tbody className="font-mono text-sm">
              {result.trades.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-sm text-muted">
                    No trades. Loosen momentum, edge, or the price cap.
                  </td>
                </tr>
              ) : (
                [...result.trades].reverse().map((t) => (
                  <tr key={`${t.t}-${t.side}`} className="border-t border-border">
                    <td className="px-3 py-2 text-muted">{fmtTimeUtc(t.entryTime)}</td>
                    <td className={`px-3 py-2 ${t.side === "UP" ? "text-up" : "text-down"}`}>{t.side}</td>
                    <td className="px-3 py-2">{fmtCents(t.entry)}</td>
                    <td className="px-3 py-2">{signedPctPoints(t.deltaPct)}</td>
                    <td className="px-3 py-2">{fmtPct(t.edge)}</td>
                    <td className={`px-3 py-2 ${t.outcome === "WIN" ? "text-up" : "text-down"}`}>{t.outcome}</td>
                    <td className={`px-3 py-2 text-right ${t.pnl >= 0 ? "text-up" : "text-down"}`}>
                      {signedMoney(t.pnl)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-md border border-border bg-surface p-3">
        <h3 className="text-xs uppercase tracking-wide text-faint">Calibration · model P(up)</h3>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
          {result.calibration.map((b) => (
            <div key={b.label}>
              <div className="font-mono text-xs text-muted">{b.label}</div>
              <div className="mt-2 h-1.5 bg-surface-2">
                <div className="h-full bg-up" style={{ width: `${b.n ? Math.min(100, b.freq * 100) : 0}%` }} />
              </div>
              <div className="mt-1 font-mono text-xs text-faint">
                {b.n ? `${(b.freq * 100).toFixed(0)}% hit` : "no samples"} · n={b.n}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function Kpi({
  label,
  value,
  sub,
  tone,
  title,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: string;
  title?: string;
}) {
  return (
    <div className="rounded-md border border-border bg-surface px-3 py-2" title={title}>
      <div className="text-xs uppercase tracking-wide text-faint">{label}</div>
      <div className={`mt-1 font-mono text-lg ${tone ?? "text-fg"}`}>{value}</div>
      {sub ? <div className="font-mono text-xs text-faint">{sub}</div> : <div className="h-4" />}
    </div>
  );
}
