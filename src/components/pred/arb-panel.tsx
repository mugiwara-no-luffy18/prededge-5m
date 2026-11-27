import { useState } from "react";
import { fmtCents, fmtPx } from "@/lib/pred/format";
import type { KalshiQuote, Params, PolyQuote } from "@/lib/pred/types";

type Props = {
  poly: PolyQuote | null;
  kalshi: KalshiQuote | null;
  polySim: { yesAsk: number; noAsk: number; yesBid: number; noBid: number } | null;
  kalshiSim: { yesAsk: number; noAsk: number; yesBid: number; noBid: number } | null;
  params: Params;
  spot: number | null;
};

export function ArbPanel({ poly, kalshi, polySim, kalshiSim, params, spot }: Props) {
  const [line, setLine] = useState(0.98);
  const fee = params.feeCents / 100;
  const polyLive = poly != null;
  const kalshiLive = kalshi != null;
  const pYesAsk = poly?.upAsk ?? polySim?.yesAsk ?? null;
  const pNoAsk = poly ? Math.min(0.99, Math.max(0.01, 1 - poly.upBid)) : (polySim?.noAsk ?? null);
  const pYesBid = poly?.upBid ?? polySim?.yesBid ?? null;
  const kYesAsk = kalshi?.yesAsk ?? kalshiSim?.yesAsk ?? null;
  const kNoAsk = kalshi?.noAsk ?? kalshiSim?.noAsk ?? null;
  const kYesBid = kalshi?.yesBid ?? kalshiSim?.yesBid ?? null;
  const kNoBid = kalshi?.noBid ?? kalshiSim?.noBid ?? null;

  const legs = [
    {
      name: "Buy Poly UP + Kalshi DOWN",
      cost: pYesAsk != null && kNoAsk != null ? pYesAsk + kNoAsk + 2 * fee : null,
    },
    {
      name: "Buy Kalshi UP + Poly DOWN",
      cost: kYesAsk != null && pNoAsk != null ? kYesAsk + pNoAsk + 2 * fee : null,
    },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div>
        <h2 className="text-sm font-medium text-fg">Cross-venue</h2>
        <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted">
          Compares Polymarket BTC 5-minute Up/Down with Kalshi BTC 15-minute Up. Tenors do not match, so a flag is a
          price discrepancy, not a locked arb. Fees from the strategy panel are added to both legs before the{" "}
          {fmtCents(line)} line.
        </p>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <Venue
          name="Polymarket"
          badge={polyLive ? "LIVE" : "SIMULATED ODDS"}
          live={polyLive}
          title={poly?.title ?? "Synthetic 5m book"}
          rows={[
            ["UP bid", pYesBid],
            ["UP ask", pYesAsk],
            ["DOWN ask", pNoAsk],
          ]}
        />
        <Venue
          name="Kalshi"
          badge={kalshiLive ? "LIVE 15m" : "SIMULATED ODDS"}
          live={kalshiLive}
          title={kalshi ? `${kalshi.title}${kalshi.floor ? ` · strike ${fmtPx(kalshi.floor)}` : ""}` : "Shadow 15m book"}
          rows={[
            ["YES bid", kYesBid],
            ["YES ask", kYesAsk],
            ["NO bid", kNoBid],
            ["NO ask", kNoAsk],
          ]}
        />
      </div>

      <label className="block max-w-xs">
        <span className="mb-1 block text-xs uppercase tracking-wide text-faint">Flag below</span>
        <input
          type="number"
          step={0.01}
          min={0.5}
          max={1}
          value={line}
          onChange={(e) => {
            const n = Number(e.target.value);
            if (Number.isFinite(n)) setLine(n);
          }}
          className="h-11 w-full rounded-sm border border-border bg-bg px-2 font-mono text-sm"
        />
      </label>

      <div className="overflow-auto rounded-md border border-border">
        <table className="w-full min-w-[520px] text-left">
          <thead className="text-xs uppercase tracking-wide text-faint">
            <tr>
              <th className="px-3 py-2 font-normal">Pair</th>
              <th className="px-3 py-2 font-normal">Cost after fees</th>
              <th className="px-3 py-2 font-normal">Vs $1</th>
              <th className="px-3 py-2 font-normal">Flag</th>
            </tr>
          </thead>
          <tbody className="font-mono text-sm">
            {legs.map((leg) => {
              const flag = leg.cost != null && leg.cost < line;
              const edge = leg.cost == null ? null : 1 - leg.cost;
              return (
                <tr key={leg.name} className="border-t border-border">
                  <td className="px-3 py-3 text-fg">{leg.name}</td>
                  <td className="px-3 py-3">{leg.cost == null ? "—" : fmtCents(leg.cost)}</td>
                  <td className={`px-3 py-3 ${edge != null && edge > 0 ? "text-up" : "text-muted"}`}>
                    {edge == null ? "—" : `${edge >= 0 ? "+" : ""}${(edge * 100).toFixed(1)}¢`}
                  </td>
                  <td className={`px-3 py-3 ${flag ? "text-up" : "text-faint"}`}>{flag ? "INSIDE" : "NO"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-faint">
        Spot used for context {spot == null ? "—" : fmtPx(spot)}. Poly DOWN ask is 1 − UP bid when the live book is on.
      </p>
    </div>
  );
}

function Venue({
  name,
  badge,
  live,
  title,
  rows,
}: {
  name: string;
  badge: string;
  live: boolean;
  title: string;
  rows: [string, number | null][];
}) {
  return (
    <section className="rounded-md border border-border bg-surface p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm text-fg">{name}</h3>
        <span className={`font-mono text-xs ${live ? "text-up" : "text-warn"}`}>{badge}</span>
      </div>
      <p className="mt-1 truncate text-xs text-muted">{title}</p>
      <dl className="mt-3 grid grid-cols-2 gap-2">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs uppercase tracking-wide text-faint">{label}</dt>
            <dd className="font-mono text-sm text-fg">{value == null ? "—" : fmtCents(value)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
