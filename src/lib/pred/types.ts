export type Side = "UP" | "DOWN";

export type LatencyMs = 0 | 500 | 2000;

export type SizingMode = "fixed" | "kelly";

export type Params = {
  entryHi: number;
  entryLo: number;
  momentumPct: number;
  edgePct: number;
  maxEntry: number;
  overrideEdgePct: number;
  spreadCents: number;
  feeCents: number;
  latencyMs: LatencyMs;
  sizing: SizingMode;
  fixedStake: number;
  kellyFraction: number;
  bankroll: number;
  /** Hard cap on every paper fill (fixed, Kelly, live desk). */
  maxStake: number;
};

export const DEFAULT_PARAMS: Params = {
  entryHi: 90,
  entryLo: 30,
  momentumPct: 0.04,
  edgePct: 2,
  maxEntry: 0.88,
  overrideEdgePct: 8,
  spreadCents: 1,
  feeCents: 0,
  latencyMs: 500,
  sizing: "fixed",
  fixedStake: 5,
  kellyFraction: 0.25,
  bankroll: 100,
  maxStake: 5,
};

export type Candle1m = {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
};

export type PricedWindow = {
  t: number;
  open: number;
  close: number;
  high: number;
  low: number;
  minutes: Candle1m[];
  /** Executable ask for UP, when supplied by CSV. */
  yesPx?: number;
  /** Executable ask for DOWN, when supplied by CSV. */
  noPx?: number;
  /** Spot at the decision timestamp, when the CSV includes it. */
  decisionSpot?: number;
};

export type Trade = {
  t: number;
  entryTime: number;
  side: Side;
  entry: number;
  deltaPct: number;
  edge: number;
  modelPUp: number;
  outcome: "WIN" | "LOSS";
  pnl: number;
  stake: number;
  open: number;
  spot: number;
  close: number;
};

export type EquityPoint = {
  t: number;
  equity: number;
  dd: number;
};

export type CalibrationBucket = {
  label: string;
  n: number;
  avgP: number;
  freq: number;
};

export type BacktestResult = {
  trades: Trade[];
  equity: EquityPoint[];
  tested: number;
  warmup: number;
  skips: { momentum: number; edge: number; cap: number };
  kpis: {
    net: number;
    winRate: number;
    ev: number;
    profitFactor: number | null;
    maxDd: number;
    sharpe: number | null;
    brier: number | null;
    marketBrier: number | null;
    trades: number;
  };
  calibration: CalibrationBucket[];
};

export type BookLevel = { price: number; size: number };

export type PolyQuote = {
  title: string;
  slug: string;
  upBid: number;
  upAsk: number;
  last: number | null;
  liquidity: number | null;
};

export type KalshiQuote = {
  ticker: string;
  title: string;
  yesBid: number;
  yesAsk: number;
  noBid: number;
  noAsk: number;
  floor: number | null;
  closeTime: string | null;
};

export type QuotePack = {
  price: number | null;
  changePct: number | null;
  candleStart: number | null;
  candleOpen: number | null;
  prev: { start: number; open: number; close: number } | null;
  poly: PolyQuote | null;
  book: { bids: BookLevel[]; asks: BookLevel[] } | null;
  kalshi: KalshiQuote | null;
  errors: string[];
};

export type HistoryPack = QuotePack & {
  minutes: Candle1m[];
  venue: string;
};

export type PaperFill = {
  id: string;
  windowStart: number;
  side: Side;
  entry: number;
  stake: number;
  openBtc: number;
  spot: number;
  deltaPct: number;
  modelP: number;
  edge: number;
  status: "OPEN" | "WIN" | "LOSS";
  pnl: number;
  closeBtc?: number;
};
