import { RotateCcw, Upload } from "lucide-react";
import type { LatencyMs, Params, SizingMode } from "@/lib/pred/types";

const btn =
  "inline-flex h-11 items-center justify-center gap-2 rounded-sm border border-border px-3 text-sm text-fg transition-colors duration-150 hover:bg-surface-2";

type Props = {
  params: Params;
  onChange: (patch: Partial<Params>) => void;
  onReset: () => void;
  onUpload: (file: File) => void;
  csvName: string | null;
  csvError: string | null;
  csvWarning: string | null;
  onClearCsv: () => void;
};

export function StrategyForm(props: Props) {
  const { params: p, onChange } = props;
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => e.preventDefault()}
    >
      <div>
        <h2 className="text-sm font-medium text-fg">Strategy</h2>
        <p className="mt-1 text-xs leading-relaxed text-muted">
          Signals only inside the entry window. Edge is model probability minus the ask, the fee, and a 1.2¢
          latency penalty per second. Paper capital starts at $100, and every fill is capped at the max-trade
          size (default $5).
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field
          label="Earliest s left"
          value={p.entryHi}
          step={5}
          onChange={(entryHi) => onChange({ entryHi })}
        />
        <Field
          label="Latest s left"
          value={p.entryLo}
          step={5}
          onChange={(entryLo) => onChange({ entryLo })}
        />
        <Field
          label="Momentum %"
          value={p.momentumPct}
          step={0.01}
          onChange={(momentumPct) => onChange({ momentumPct })}
        />
        <Field
          label="Min edge %"
          value={p.edgePct}
          step={0.5}
          onChange={(edgePct) => onChange({ edgePct })}
        />
        <Field
          label="Max price"
          value={p.maxEntry}
          step={0.01}
          onChange={(maxEntry) => onChange({ maxEntry })}
        />
        <Field
          label="Override edge %"
          value={p.overrideEdgePct}
          step={0.5}
          onChange={(overrideEdgePct) => onChange({ overrideEdgePct })}
        />
        <Field
          label="Spread ¢"
          value={p.spreadCents}
          step={0.5}
          onChange={(spreadCents) => onChange({ spreadCents })}
        />
        <Field
          label="Fee ¢"
          value={p.feeCents}
          step={0.1}
          onChange={(feeCents) => onChange({ feeCents })}
        />
        <Field
          label="Bankroll $"
          value={p.bankroll}
          step={5}
          onChange={(bankroll) => onChange({ bankroll })}
        />
        <Field
          label="Max trade $"
          value={p.maxStake}
          step={0.5}
          onChange={(maxStake) => onChange({ maxStake })}
        />
        {p.sizing === "fixed" ? (
          <Field
            label="Stake $"
            value={p.fixedStake}
            step={0.5}
            onChange={(fixedStake) => onChange({ fixedStake })}
          />
        ) : (
          <Field
            label="Kelly fraction"
            value={p.kellyFraction}
            step={0.05}
            onChange={(kellyFraction) => onChange({ kellyFraction })}
          />
        )}
      </div>

      <div>
        <div className="mb-1 text-xs uppercase tracking-wide text-faint">Latency</div>
        <div className="grid grid-cols-3 gap-1">
          {([0, 500, 2000] as LatencyMs[]).map((ms) => (
            <button
              key={ms}
              type="button"
              onClick={() => onChange({ latencyMs: ms })}
              className={
                p.latencyMs === ms
                  ? "h-11 rounded-sm bg-up font-mono text-sm text-bg"
                  : "h-11 rounded-sm border border-border font-mono text-sm text-muted hover:text-fg"
              }
            >
              {ms === 0 ? "0ms" : `${ms}ms`}
            </button>
          ))}
        </div>
      </div>

      <div>
        <div className="mb-1 text-xs uppercase tracking-wide text-faint">Sizing</div>
        <div className="grid grid-cols-2 gap-1">
          {(
            [
              ["fixed", "Fixed $"],
              ["kelly", "Frac. Kelly"],
            ] as [SizingMode, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => onChange({ sizing: id })}
              className={
                p.sizing === id
                  ? "h-11 rounded-sm bg-fg font-medium text-sm text-bg"
                  : "h-11 rounded-sm border border-border text-sm text-muted hover:text-fg"
              }
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <label className={`${btn} cursor-pointer`}>
          <Upload className="size-4" aria-hidden />
          Upload 5m CSV
          <input
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) props.onUpload(file);
              e.target.value = "";
            }}
          />
        </label>
        <p className="text-xs leading-relaxed text-faint">
          timestamp, open_btc, close_btc, yes_price, no_price. Optional spot_btc avoids bridge lookahead.
        </p>
        {props.csvName ? (
          <div className="flex items-center justify-between gap-2 text-xs text-muted">
            <span className="truncate font-mono">{props.csvName}</span>
            <button type="button" className="text-fg underline-offset-2 hover:underline" onClick={props.onClearCsv}>
              Use candles
            </button>
          </div>
        ) : null}
        {props.csvError ? <p className="text-xs text-down">{props.csvError}</p> : null}
        {props.csvWarning ? <p className="text-xs text-warn">{props.csvWarning}</p> : null}
      </div>

      <button type="button" onClick={props.onReset} className={btn}>
        <RotateCcw className="size-4" aria-hidden />
        Reset parameters
      </button>
    </form>
  );
}

function Field({
  label,
  value,
  step,
  onChange,
}: {
  label: string;
  value: number;
  step: number;
  onChange: (n: number) => void;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs uppercase tracking-wide text-faint">{label}</span>
      <input
        type="number"
        inputMode="decimal"
        step={step}
        value={Number.isFinite(value) ? value : 0}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n)) onChange(n);
        }}
        className="h-11 w-full rounded-sm border border-border bg-bg px-2 font-mono text-sm text-fg"
      />
    </label>
  );
}
