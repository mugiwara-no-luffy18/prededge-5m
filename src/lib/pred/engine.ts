import { clamp, hashUnit, kellyFull, normCdf, roundTick, unitNormal } from "@/lib/pred/math";
import type {
  BacktestResult,
  BookLevel,
  CalibrationBucket,
  Candle1m,
  EquityPoint,
  Params,
  PricedWindow,
  Side,
  Trade,
} from "@/lib/pred/types";

/** Synthetic mids are a shrunk, noisy shadow of the model — not a free lag. */
export const MARKET_PASSTHROUGH = 0.9;
const NOISE_WIDTH = 0.04;
const SLIP_PER_SEC = 0.012;

export function modelProbUp(spot: number, open: number, sigma5m: number, remainSec: number): number {
  if (!(spot > 0) || !(open > 0)) return 0.5;
  const frac = clamp(remainSec / 300, 0.02, 1);
  const denom = Math.max(1e-6, sigma5m) * Math.sqrt(frac);
  const z = Math.log(spot / open) / denom;
  return clamp(normCdf(z), 0.01, 0.99);
}

export function synthMid(pUp: number, seed: number): number {
  const noise = (hashUnit(seed) - 0.5) * NOISE_WIDTH;
  return clamp(0.5 + (pUp - 0.5) * MARKET_PASSTHROUGH + noise, 0.02, 0.98);
}

export function latencySlip(params: Params): number {
  return (params.latencyMs / 1000) * SLIP_PER_SEC;
}

export function feeOf(params: Params): number {
  return params.feeCents / 100;
}

export function halfSpread(params: Params): number {
  return params.spreadCents / 100 / 2;
}

export function entryPrice(ask: number, params: Params): number {
  return clamp(ask + feeOf(params) + latencySlip(params), 0.01, 0.99);
}

export function buildSyntheticMinutes(windows = 260): Candle1m[] {
  const start = Date.UTC(2026, 9, 1, 0, 0, 0);
  let price = 64250;
  const total = windows * 5;
  const out: Candle1m[] = [];
  for (let i = 0; i < total; i++) {
    const z = unitNormal(10_000 + i);
    const ret = z * 0.0007;
    const o = price;
    const c = Math.max(1000, price * (1 + ret));
    const wick = 0.00025 * hashUnit(80_000 + i);
    const h = Math.max(o, c) * (1 + wick);
    const l = Math.min(o, c) * (1 - wick);
    out.push({
      t: start + i * 60_000,
      o,
      h,
      l,
      c,
      v: 4 + hashUnit(90_000 + i) * 18,
    });
    price = c;
  }
  return out;
}

export function groupWindows(minutes: Candle1m[]): PricedWindow[] {
  const map = new Map<number, Candle1m[]>();
  for (const m of minutes) {
    if (!Number.isFinite(m.t) || !Number.isFinite(m.o) || !Number.isFinite(m.c)) continue;
    const key = Math.floor(m.t / 300_000) * 300_000;
    const arr = map.get(key);
    if (arr) arr.push(m);
    else map.set(key, [m]);
  }
  const out: PricedWindow[] = [];
  for (const [t, mins] of [...map.entries()].sort((a, b) => a[0] - b[0])) {
    mins.sort((a, b) => a.t - b.t);
    const five = mins.filter((m, i, arr) => arr.findIndex((x) => x.t === m.t) === i).slice(0, 5);
    if (five.length < 5) continue;
    if (five[4].t - five[0].t !== 240_000) continue;
    if (five[0].t !== t) continue;
    out.push({
      t,
      open: five[0].o,
      close: five[4].c,
      high: Math.max(...five.map((m) => m.h)),
      low: Math.min(...five.map((m) => m.l)),
      minutes: five,
    });
  }
  return out;
}

export function priceAt(w: PricedWindow, offsetMs: number): number {
  const clamped = clamp(offsetMs, 0, 299_999);
  const idx = Math.min(4, Math.floor(clamped / 60_000));
  const m = w.minutes[idx];
  if (!m) return w.open;
  const local = (clamped - idx * 60_000) / 60_000;
  return m.o + (m.c - m.o) * local;
}

export function sigmaAt(windows: PricedWindow[], index: number, lookback = 48): number {
  const rets: number[] = [];
  const start = Math.max(1, index - lookback);
  for (let j = start; j < index; j++) {
    const prev = windows[j - 1]?.close;
    const c = windows[j]?.close;
    if (prev && c && prev > 0 && c > 0) rets.push(Math.log(c / prev));
  }
  if (rets.length < 8) return 0.0012;
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (rets.length - 1);
  return clamp(Math.sqrt(Math.max(variance, 0)), 0.00035, 0.01);
}

export function latestSigma(windows: PricedWindow[]): number {
  if (windows.length < 2) return 0.0012;
  return sigmaAt(windows, windows.length);
}

function decisionRemain(params: Params): number {
  const hi = Math.max(params.entryHi, params.entryLo);
  const lo = Math.min(params.entryHi, params.entryLo);
  return clamp((hi + lo) / 2, lo, hi);
}

function inBand(remainSec: number, params: Params): boolean {
  const hi = Math.max(params.entryHi, params.entryLo);
  const lo = Math.min(params.entryHi, params.entryLo);
  return remainSec <= hi + 1e-9 && remainSec >= lo - 1e-9;
}

type Quote = { yesAsk: number; noAsk: number; mid: number };

function quotesFor(w: PricedWindow, pNow: number, params: Params): Quote {
  if (w.yesPx != null && w.noPx != null) {
    const rawSum = w.yesPx + w.noPx;
    const extra = rawSum >= 1.005 ? 0 : halfSpread(params);
    const yesAsk = clamp(w.yesPx + extra, 0.01, 0.99);
    const noAsk = clamp(w.noPx + extra, 0.01, 0.99);
    const mid = clamp((yesAsk + (1 - noAsk)) / 2, 0.02, 0.98);
    return { yesAsk, noAsk, mid };
  }
  const mid = synthMid(pNow, Math.floor(w.t / 1000));
  const half = halfSpread(params);
  return {
    mid,
    yesAsk: clamp(mid + half, 0.01, 0.99),
    noAsk: clamp(1 - mid + half, 0.01, 0.99),
  };
}

export type Assess = {
  pUp: number;
  mid: number;
  y: 0 | 1;
  deltaPct: number;
  remainSec: number;
  side: Side | null;
  entry: number | null;
  edge: number | null;
  reason: "momentum" | "edge" | "cap" | "take" | "flat";
  spot: number;
  yesAsk: number;
  noAsk: number;
};

export function assessWindow(w: PricedWindow, params: Params, sigma: number): Assess {
  const remainSec = decisionRemain(params);
  const offset = (300 - remainSec) * 1000;
  const spot = w.decisionSpot ?? priceAt(w, offset);
  const deltaPct = w.open > 0 ? ((spot - w.open) / w.open) * 100 : 0;
  const pUp = modelProbUp(spot, w.open, sigma, remainSec);
  const q = quotesFor(w, pUp, params);
  const edgeUp = pUp - entryPrice(q.yesAsk, params);
  const edgeDown = 1 - pUp - entryPrice(q.noAsk, params);
  const y: 0 | 1 = w.close >= w.open ? 1 : 0;
  const momUp = deltaPct >= params.momentumPct;
  const momDown = deltaPct <= -params.momentumPct;
  const edgeNeed = params.edgePct / 100;

  let side: Side | null = null;
  let edge: number | null = null;
  let ask = 0;
  if (momUp && edgeUp >= edgeDown) {
    side = "UP";
    edge = edgeUp;
    ask = q.yesAsk;
  } else if (momDown && edgeDown > edgeUp) {
    side = "DOWN";
    edge = edgeDown;
    ask = q.noAsk;
  }

  if (!side || edge == null) {
    return {
      pUp,
      mid: q.mid,
      y,
      deltaPct,
      remainSec,
      side: null,
      entry: null,
      edge: Math.max(edgeUp, edgeDown),
      reason: momUp || momDown ? "edge" : "momentum",
      spot,
      yesAsk: q.yesAsk,
      noAsk: q.noAsk,
    };
  }

  if (edge < edgeNeed) {
    return {
      pUp,
      mid: q.mid,
      y,
      deltaPct,
      remainSec,
      side: null,
      entry: entryPrice(ask, params),
      edge,
      reason: "edge",
      spot,
      yesAsk: q.yesAsk,
      noAsk: q.noAsk,
    };
  }

  const entry = entryPrice(ask, params);
  const overCap = entry > params.maxEntry && edge < params.overrideEdgePct / 100;
  if (overCap) {
    return {
      pUp,
      mid: q.mid,
      y,
      deltaPct,
      remainSec,
      side: null,
      entry,
      edge,
      reason: "cap",
      spot,
      yesAsk: q.yesAsk,
      noAsk: q.noAsk,
    };
  }

  return {
    pUp,
    mid: q.mid,
    y,
    deltaPct,
    remainSec,
    side,
    entry,
    edge,
    reason: "take",
    spot,
    yesAsk: q.yesAsk,
    noAsk: q.noAsk,
  };
}

/** Clip a raw stake to available equity and the editable max-trade cap. */
export function clipStake(params: Params, available: number, raw: number): number {
  if (!(available >= 0.5) || !(raw >= 0.5)) return 0;
  return Math.min(params.maxStake, available, raw);
}

function stakeFor(params: Params, equity: number, prob: number, entry: number): number {
  if (equity < 0.5) return 0;
  const raw =
    params.sizing === "fixed"
      ? params.fixedStake
      : equity * Math.min(1, kellyFull(prob, entry) * params.kellyFraction);
  return clipStake(params, equity, raw);
}

function pnlOf(stake: number, entry: number, win: boolean): number {
  if (stake <= 0) return 0;
  return win ? (stake * (1 - entry)) / entry : -stake;
}

const BUCKETS: { label: string; lo: number; hi: number }[] = [
  { label: "0–20", lo: 0, hi: 0.2 },
  { label: "20–40", lo: 0.2, hi: 0.4 },
  { label: "40–60", lo: 0.4, hi: 0.6 },
  { label: "60–80", lo: 0.6, hi: 0.8 },
  { label: "80–100", lo: 0.8, hi: 1.01 },
];

export function runBacktest(windows: PricedWindow[], params: Params): BacktestResult {
  const warmup = windows.length > 60 ? 48 : Math.min(12, Math.max(0, windows.length - 1));
  const trades: Trade[] = [];
  const equityPts: EquityPoint[] = [];
  const scores: { p: number; y: number; m: number }[] = [];
  const skips = { momentum: 0, edge: 0, cap: 0 };
  let equity = params.bankroll;
  let peak = equity;
  let tested = 0;

  for (let i = warmup; i < windows.length; i++) {
    const w = windows[i];
    if (!w || !(w.open > 0) || !(w.close > 0)) continue;
    tested += 1;
    const sigma = sigmaAt(windows, i);
    const a = assessWindow(w, params, sigma);
    scores.push({ p: a.pUp, y: a.y, m: a.mid });

    if (a.reason === "momentum") skips.momentum += 1;
    else if (a.reason === "edge") skips.edge += 1;
    else if (a.reason === "cap") skips.cap += 1;

    if (a.side && a.entry != null && a.edge != null) {
      const prob = a.side === "UP" ? a.pUp : 1 - a.pUp;
      const stake = stakeFor(params, equity, prob, a.entry);
      if (stake >= 0.5) {
        const win = a.side === "UP" ? a.y === 1 : a.y === 0;
        const pnl = pnlOf(stake, a.entry, win);
        equity += pnl;
        trades.push({
          t: w.t,
          entryTime: w.t + (300 - a.remainSec) * 1000,
          side: a.side,
          entry: a.entry,
          deltaPct: a.deltaPct,
          edge: a.edge,
          modelPUp: a.pUp,
          outcome: win ? "WIN" : "LOSS",
          pnl,
          stake,
          open: w.open,
          spot: a.spot,
          close: w.close,
        });
      }
    }

    peak = Math.max(peak, equity);
    const dd = peak > 0 ? (peak - equity) / peak : 0;
    equityPts.push({ t: w.t, equity, dd });
  }

  if (equityPts.length === 0) {
    equityPts.push({ t: windows[0]?.t ?? 0, equity: params.bankroll, dd: 0 });
  }

  const wins = trades.filter((t) => t.outcome === "WIN");
  const losses = trades.filter((t) => t.outcome === "LOSS");
  const grossWin = wins.reduce((s, t) => s + t.pnl, 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + t.pnl, 0));
  const pnls = trades.map((t) => t.pnl);
  const mean = pnls.length ? pnls.reduce((s, n) => s + n, 0) / pnls.length : 0;
  let sharpe: number | null = null;
  if (pnls.length >= 2) {
    const variance = pnls.reduce((s, n) => s + (n - mean) ** 2, 0) / (pnls.length - 1);
    const sd = Math.sqrt(variance);
    sharpe = sd > 1e-9 ? (mean / sd) * Math.sqrt(pnls.length) : 0;
  }
  const brier = meanSquare(
    scores.map((s) => s.p),
    scores.map((s) => s.y),
  );
  const marketBrier = meanSquare(
    scores.map((s) => s.m),
    scores.map((s) => s.y),
  );

  return {
    trades,
    equity: equityPts,
    tested,
    warmup,
    skips,
    kpis: {
      net: equity - params.bankroll,
      winRate: trades.length ? wins.length / trades.length : 0,
      ev: trades.length ? mean : 0,
      profitFactor: trades.length === 0 ? null : grossLoss === 0 ? (grossWin > 0 ? Infinity : null) : grossWin / grossLoss,
      maxDd: equityPts.reduce((m, p) => Math.max(m, p.dd), 0),
      sharpe,
      brier,
      marketBrier,
      trades: trades.length,
    },
    calibration: buckets(scores),
  };
}

function meanSquare(pred: number[], y: number[]): number | null {
  if (!pred.length) return null;
  let s = 0;
  for (let i = 0; i < pred.length; i++) s += (pred[i] - y[i]) ** 2;
  return s / pred.length;
}

function buckets(scores: { p: number; y: number }[]): CalibrationBucket[] {
  return BUCKETS.map((b) => {
    const rows = scores.filter((s) => s.p >= b.lo && s.p < b.hi);
    const n = rows.length;
    const avgP = n ? rows.reduce((s, r) => s + r.p, 0) / n : 0;
    const freq = n ? rows.reduce((s, r) => s + r.y, 0) / n : 0;
    return { label: b.label, n, avgP, freq };
  });
}

export function syntheticBook(mid: number, seed: number): { bids: BookLevel[]; asks: BookLevel[] } {
  const bids: BookLevel[] = [];
  const asks: BookLevel[] = [];
  for (let i = 0; i < 6; i++) {
    const size = Math.round((420 / (1 + i * 0.65)) * (0.7 + hashUnit(seed + i * 13)));
    bids.push({ price: clamp(roundTick(mid - 0.01 * (i + 1)), 0.01, 0.98), size });
    asks.push({
      price: clamp(roundTick(mid + 0.01 * (i + 1)), 0.02, 0.99),
      size: Math.round(size * (0.85 + hashUnit(seed + 50 + i) * 0.4)),
    });
  }
  return { bids, asks };
}

export function bridgeWindow(
  t: number,
  open: number,
  close: number,
  yesPx?: number,
  noPx?: number,
  decisionSpot?: number,
): PricedWindow {
  const seed = Math.floor(t / 1000);
  const shocks: number[] = [];
  for (let i = 0; i < 5; i++) shocks.push(unitNormal(seed + i * 17));
  const acc = shocks.reduce((s, n) => s + n, 0);
  const minutes: Candle1m[] = [];
  let prev = open;
  for (let i = 1; i <= 5; i++) {
    const partial = shocks.slice(0, i).reduce((s, n) => s + n, 0);
    const bridge = partial - (i / 5) * acc;
    let c = open + (close - open) * (i / 5) + open * 0.0008 * bridge;
    if (i === 5) c = close;
    const o = prev;
    minutes.push({
      t: t + (i - 1) * 60_000,
      o,
      h: Math.max(o, c),
      l: Math.min(o, c),
      c,
      v: 0,
    });
    prev = c;
  }
  return {
    t,
    open,
    close,
    high: Math.max(...minutes.map((m) => m.h), open, close),
    low: Math.min(...minutes.map((m) => m.l), open, close),
    minutes,
    yesPx,
    noPx,
    decisionSpot,
  };
}

export type CsvParse = {
  windows: PricedWindow[];
  error: string | null;
  warning: string | null;
};

export function parseMarketCsv(text: string): CsvParse {
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("#"));
  if (lines.length < 2) {
    return {
      windows: [],
      error: "CSV needs a header and at least one row: timestamp, open_btc, close_btc, yes_price, no_price.",
      warning: null,
    };
  }
  const header = splitCsvLine(lines[0]).map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
  const idx = (names: string[]) => header.findIndex((h) => names.includes(h));
  const cTs = idx(["timestamp", "time", "ts", "open_time", "window_start", "date"]);
  const cOpen = idx(["open_btc", "open", "btc_open", "open_price"]);
  const cClose = idx(["close_btc", "close", "btc_close", "close_price"]);
  const cYes = idx(["yes_price", "yes", "up_price", "up", "yes_ask"]);
  const cNo = idx(["no_price", "no", "down_price", "down", "no_ask"]);
  const cSpot = idx(["spot_btc", "spot", "decision_spot", "btc_spot"]);
  if (cTs < 0 || cOpen < 0 || cClose < 0) {
    return {
      windows: [],
      error: "Header must include timestamp, open_btc, and close_btc. Optional: yes_price, no_price, spot_btc.",
      warning: null,
    };
  }
  const windows: PricedWindow[] = [];
  let floored = 0;
  for (const line of lines.slice(1)) {
    const cells = splitCsvLine(line);
    const ts = parseTimestamp(cells[cTs] ?? "");
    const open = Number(cells[cOpen]);
    const close = Number(cells[cClose]);
    if (ts == null || !(open > 0) || !(close > 0)) continue;
    const aligned = Math.floor(ts / 300_000) * 300_000;
    if (Math.abs(ts - aligned) > 1500 && Math.abs(ts - (aligned + 300_000)) > 1500) floored += 1;
    const yes = cYes >= 0 ? normalizePx(Number(cells[cYes])) : undefined;
    const no = cNo >= 0 ? normalizePx(Number(cells[cNo])) : undefined;
    const spot = cSpot >= 0 ? Number(cells[cSpot]) : undefined;
    const yesPx = yes != null && no != null ? yes : undefined;
    const noPx = yes != null && no != null ? no : yes != null ? clamp(1 - yes, 0.01, 0.99) : undefined;
    const derivedYes = yesPx ?? (yes != null ? yes : undefined);
    windows.push(
      bridgeWindow(
        aligned,
        open,
        close,
        derivedYes,
        noPx,
        spot != null && Number.isFinite(spot) && spot > 0 ? spot : undefined,
      ),
    );
  }
  windows.sort((a, b) => a.t - b.t);
  if (!windows.length) {
    return { windows: [], error: "No numeric rows parsed. Check timestamp, open_btc, and close_btc.", warning: null };
  }
  const warning = floored
    ? `${floored} timestamps were not on a 5-minute boundary and were floored to the window open. Without spot_btc, the entry spot is a Brownian bridge (mild lookahead).`
    : windows.some((w) => w.decisionSpot == null)
      ? "No spot_btc column — entry spot is a Brownian bridge conditioned on the close (mild lookahead). Add spot_btc to remove it."
      : null;
  return { windows, error: null, warning };
}

function normalizePx(n: number): number | undefined {
  if (!Number.isFinite(n)) return undefined;
  const px = n > 1.5 ? n / 100 : n;
  if (px <= 0 || px >= 1) return undefined;
  return px;
}

function parseTimestamp(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  const n = Number(s);
  if (Number.isFinite(n) && n > 0) {
    if (n < 1e11) return Math.round(n * 1000);
    return Math.round(n);
  }
  const parsed = Date.parse(s);
  return Number.isFinite(parsed) ? parsed : null;
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else q = false;
      } else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

export function exportTradesCsv(trades: Trade[]): string {
  const head = [
    "entry_time_utc",
    "window_start_utc",
    "side",
    "entry_price",
    "btc_open",
    "btc_spot",
    "btc_close",
    "delta_pct",
    "edge",
    "model_p_up",
    "outcome",
    "stake",
    "pnl",
  ];
  const rows = trades.map((t) =>
    [
      new Date(t.entryTime).toISOString(),
      new Date(t.t).toISOString(),
      t.side,
      t.entry.toFixed(4),
      t.open.toFixed(2),
      t.spot.toFixed(2),
      t.close.toFixed(2),
      t.deltaPct.toFixed(4),
      t.edge.toFixed(4),
      t.modelPUp.toFixed(4),
      t.outcome,
      t.stake.toFixed(2),
      t.pnl.toFixed(2),
    ].join(","),
  );
  return [head.join(","), ...rows].join("\n");
}

export type LiveSignal = {
  inWindow: boolean;
  remainSec: number;
  deltaPct: number;
  pUp: number;
  yesAsk: number;
  noAsk: number;
  mid: number;
  edgeUp: number;
  edgeDown: number;
  side: Side | null;
  entry: number | null;
  edge: number | null;
  stake: number;
  label: string;
  detail: string;
};

export function evaluateLive(input: {
  params: Params;
  spot: number;
  open: number;
  sigma: number;
  remainSec: number;
  yesAsk: number;
  noAsk: number;
  equity: number;
  windowStart: number;
}): LiveSignal {
  const { params, spot, open, sigma, remainSec } = input;
  const pUp = modelProbUp(spot, open, sigma, Math.max(remainSec, 1));
  const deltaPct = open > 0 ? ((spot - open) / open) * 100 : 0;
  let yesAsk = input.yesAsk;
  let noAsk = input.noAsk;
  if (!(yesAsk > 0) || !(noAsk > 0)) {
    const mid0 = synthMid(pUp, Math.floor(input.windowStart / 1000));
    const half = halfSpread(params);
    if (!(yesAsk > 0)) yesAsk = mid0 + half;
    if (!(noAsk > 0)) noAsk = 1 - mid0 + half;
  }
  yesAsk = clamp(yesAsk, 0.01, 0.99);
  noAsk = clamp(noAsk, 0.01, 0.99);
  const mid = clamp((yesAsk + (1 - noAsk)) / 2, 0.01, 0.99);
  const edgeUp = pUp - entryPrice(yesAsk, params);
  const edgeDown = 1 - pUp - entryPrice(noAsk, params);
  const edgeNeed = params.edgePct / 100;
  const inside = inBand(remainSec, params);
  const momUp = deltaPct >= params.momentumPct;
  const momDown = deltaPct <= -params.momentumPct;

  let side: Side | null = null;
  let edge: number | null = null;
  let ask = yesAsk;
  if (momUp && edgeUp >= edgeDown && edgeUp >= edgeNeed) {
    side = "UP";
    edge = edgeUp;
    ask = yesAsk;
  } else if (momDown && edgeDown > edgeUp && edgeDown >= edgeNeed) {
    side = "DOWN";
    edge = edgeDown;
    ask = noAsk;
  }
  let entry = side ? entryPrice(ask, params) : null;
  if (side && entry != null && edge != null && entry > params.maxEntry && edge < params.overrideEdgePct / 100) {
    side = null;
    entry = null;
  }
  const prob = side === "DOWN" ? 1 - pUp : pUp;
  const stake = side && entry != null ? stakeFor(params, input.equity, prob, entry) : 0;

  let label = "FLAT";
  let detail = "No side clears momentum and edge.";
  if (!inside) {
    const hi = Math.max(params.entryHi, params.entryLo);
    const lo = Math.min(params.entryHi, params.entryLo);
    label = remainSec > hi ? "WAIT" : "CLOSED";
    detail = remainSec > hi ? `Entry opens in the final ${hi}s–${lo}s.` : `Past the ${lo}s cutoff.`;
    side = null;
    entry = null;
  } else if (side === "UP") {
    label = "BUY UP";
    detail = "Momentum and edge clear the gate.";
  } else if (side === "DOWN") {
    label = "BUY DOWN";
    detail = "Momentum and edge clear the gate.";
  } else if (!(momUp || momDown)) {
    detail = `Δ ${deltaPct.toFixed(3)}% is inside the ±${params.momentumPct}% band.`;
  } else if (Math.max(edgeUp, edgeDown) < edgeNeed) {
    detail = `Best edge ${(Math.max(edgeUp, edgeDown) * 100).toFixed(1)}% is under ${params.edgePct}%.`;
  } else {
    detail = `Ask is above the ${fmtCap(params.maxEntry)} cap without a ${params.overrideEdgePct}% edge.`;
  }

  return {
    inWindow: inside,
    remainSec,
    deltaPct,
    pUp,
    yesAsk,
    noAsk,
    mid,
    edgeUp,
    edgeDown,
    side: inside ? side : null,
    entry: inside ? entry : null,
    edge: inside ? edge : Math.max(edgeUp, edgeDown),
    stake: inside ? stake : 0,
    label,
    detail,
  };
}

function fmtCap(px: number): string {
  return `${Math.round(px * 100)}¢`;
}
