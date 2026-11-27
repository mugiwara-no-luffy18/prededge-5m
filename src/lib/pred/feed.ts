import type { BookLevel, Candle1m, HistoryPack, KalshiQuote, PolyQuote, QuotePack } from "@/lib/pred/types";

const HOSTS = [
  "https://data-api.binance.vision",
  "https://api.binance.com",
  "https://api.binance.us",
];

const VENUE: Record<string, string> = {
  "https://data-api.binance.vision": "Binance",
  "https://api.binance.com": "Binance",
  "https://api.binance.us": "Binance.US",
};

async function getJson(url: string, ms = 8000): Promise<unknown> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(ms),
    headers: { accept: "application/json" },
  });
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
}

function parseKlines(raw: unknown): Candle1m[] {
  if (!Array.isArray(raw)) return [];
  const out: Candle1m[] = [];
  for (const row of raw) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const c: Candle1m = {
      t: Number(row[0]),
      o: Number(row[1]),
      h: Number(row[2]),
      l: Number(row[3]),
      c: Number(row[4]),
      v: Number(row[5]),
    };
    if (Number.isFinite(c.t) && c.o > 0 && c.c > 0) out.push(c);
  }
  return out;
}

async function klines(interval: string, limit: number, endTime?: number): Promise<{ rows: Candle1m[]; venue: string }> {
  let last = "no response";
  for (const host of HOSTS) {
    const url = new URL(`${host}/api/v3/klines`);
    url.searchParams.set("symbol", "BTCUSDT");
    url.searchParams.set("interval", interval);
    url.searchParams.set("limit", String(limit));
    if (endTime != null) url.searchParams.set("endTime", String(endTime));
    try {
      const raw = await getJson(url.toString());
      const rows = parseKlines(raw);
      if (rows.length) return { rows, venue: VENUE[host] ?? "Binance" };
      last = "empty";
    } catch (err) {
      last = err instanceof Error ? err.message : "failed";
    }
  }
  throw new Error(`BTC candles unavailable (${last})`);
}

function num(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
}

function parseMaybeArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((v) => String(v));
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (Array.isArray(parsed)) return parsed.map((v) => String(v));
    } catch {
      return [];
    }
  }
  return [];
}

function bestBidAsk(book: { bids?: { price: string; size: string }[]; asks?: { price: string; size: string }[] }): {
  bid: number | null;
  ask: number | null;
  bids: BookLevel[];
  asks: BookLevel[];
} {
  const bids = (book.bids ?? [])
    .map((l) => ({ price: Number(l.price), size: Number(l.size) }))
    .filter((l) => l.price > 0 && l.size > 0)
    .sort((a, b) => b.price - a.price)
    .slice(0, 6);
  const asks = (book.asks ?? [])
    .map((l) => ({ price: Number(l.price), size: Number(l.size) }))
    .filter((l) => l.price > 0 && l.size > 0)
    .sort((a, b) => a.price - b.price)
    .slice(0, 6);
  return {
    bid: bids[0]?.price ?? null,
    ask: asks[0]?.price ?? null,
    bids,
    asks,
  };
}

function kalshiTicker(endMs: number): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "2-digit",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(endMs));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `KXBTC15M-${get("year")}${get("month").toUpperCase()}${get("day")}${get("hour")}${get("minute")}`;
}

function nextBoundary(nowMs: number, step: number): number {
  const m = nowMs % step;
  return m === 0 ? nowMs + step : nowMs + (step - m);
}

function dollar(value: unknown, fallback: number | null = null): number | null {
  const n = num(value);
  if (n == null) return fallback;
  if (n > 1.5) return n / 100;
  return n;
}

async function fetchKalshi(nowMs: number): Promise<KalshiQuote | null> {
  const step = 15 * 60 * 1000;
  const end = nextBoundary(nowMs, step);
  for (const ts of [end, end - step]) {
    const ticker = kalshiTicker(ts);
    try {
      const raw = (await getJson(
        `https://api.elections.kalshi.com/trade-api/v2/markets?limit=5&status=open&event_ticker=${ticker}`,
        7000,
      )) as { markets?: Record<string, unknown>[] };
      const markets = raw.markets ?? [];
      const m =
        markets.find((row) => /up/i.test(String(row.title ?? ""))) ??
        markets[0];
      if (!m) continue;
      const yesBid = dollar(m.yes_bid_dollars) ?? dollar(m.yes_bid);
      const yesAsk = dollar(m.yes_ask_dollars) ?? dollar(m.yes_ask);
      if (yesBid == null || yesAsk == null) continue;
      const noBid = dollar(m.no_bid_dollars) ?? dollar(m.no_bid) ?? clamp01(1 - yesAsk);
      const noAsk = dollar(m.no_ask_dollars) ?? dollar(m.no_ask) ?? clamp01(1 - yesBid);
      return {
        ticker: String(m.ticker ?? ticker),
        title: String(m.title ?? "BTC up"),
        yesBid,
        yesAsk,
        noBid: noBid ?? clamp01(1 - yesAsk),
        noAsk: noAsk ?? clamp01(1 - yesBid),
        floor: num(m.floor_strike),
        closeTime: typeof m.close_time === "string" ? m.close_time : null,
      };
    } catch {
      /* try the previous window */
    }
  }
  return null;
}

function clamp01(n: number): number {
  return Math.min(0.99, Math.max(0.01, n));
}

async function fetchPoly(nowMs: number): Promise<{ poly: PolyQuote; book: { bids: BookLevel[]; asks: BookLevel[] } } | null> {
  const start = Math.floor(nowMs / 1000 / 300) * 300;
  const events = (await getJson(`https://gamma-api.polymarket.com/events?slug=btc-updown-5m-${start}`)) as unknown[];
  if (!Array.isArray(events) || !events[0]) return null;
  const event = events[0] as { title?: string; markets?: Record<string, unknown>[] };
  const market = event.markets?.[0];
  if (!market) return null;
  const outcomes = parseMaybeArray(market.outcomes);
  const tokens = parseMaybeArray(market.clobTokenIds);
  const upIdx = Math.max(0, outcomes.findIndex((o) => /up/i.test(o)));
  const token = tokens[upIdx] ?? tokens[0];
  let bid = num(market.bestBid);
  let ask = num(market.bestAsk);
  let book: { bids: BookLevel[]; asks: BookLevel[] } | null = null;
  if (token) {
    try {
      const raw = (await getJson(`https://clob.polymarket.com/book?token_id=${token}`)) as {
        bids?: { price: string; size: string }[];
        asks?: { price: string; size: string }[];
      };
      const top = bestBidAsk(raw);
      if (top.bid != null) bid = top.bid;
      if (top.ask != null) ask = top.ask;
      book = { bids: top.bids, asks: top.asks };
    } catch {
      book = null;
    }
  }
  if (bid == null || ask == null || ask < bid) {
    const prices = parseMaybeArray(market.outcomePrices).map((p) => Number(p));
    const mid = prices[upIdx];
    if (Number.isFinite(mid)) {
      bid = bid ?? Math.max(0.01, mid - 0.005);
      ask = ask ?? Math.min(0.99, mid + 0.005);
    }
  }
  if (bid == null || ask == null) return null;
  if (!book) {
    book = {
      bids: [{ price: bid, size: 0 }],
      asks: [{ price: ask, size: 0 }],
    };
  }
  return {
    poly: {
      title: String(market.question ?? event.title ?? "Bitcoin Up or Down"),
      slug: String(market.slug ?? `btc-updown-5m-${start}`),
      upBid: bid,
      upAsk: ask,
      last: num(market.lastTradePrice),
      liquidity: num(market.liquidity),
    },
    book,
  };
}

async function fetchTicker(): Promise<{ price: number; changePct: number } | null> {
  for (const host of HOSTS) {
    try {
      const raw = (await getJson(`${host}/api/v3/ticker/24hr?symbol=BTCUSDT`)) as Record<string, unknown>;
      const price = num(raw.lastPrice);
      const changePct = num(raw.priceChangePercent);
      if (price != null) return { price, changePct: changePct ?? 0 };
    } catch {
      /* next host */
    }
  }
  return null;
}

function candleFields(rows: Candle1m[], nowMs: number): Pick<QuotePack, "candleStart" | "candleOpen" | "prev"> {
  const sorted = [...rows].sort((a, b) => a.t - b.t);
  const forming = [...sorted].reverse().find((c) => c.t <= nowMs && nowMs < c.t + 300_000);
  const prev = [...sorted].reverse().find((c) => c.t + 300_000 <= nowMs);
  return {
    candleStart: forming?.t ?? null,
    candleOpen: forming?.o ?? null,
    prev: prev ? { start: prev.t, open: prev.o, close: prev.c } : null,
  };
}

export async function pullQuotes(nowMs = Date.now()): Promise<QuotePack> {
  const errors: string[] = [];
  const [ticker, five, polyPack, kalshi] = await Promise.all([
    fetchTicker().catch(() => null),
    klines("5m", 2).catch((err: unknown) => {
      errors.push(err instanceof Error ? err.message : "5m candles failed");
      return null;
    }),
    fetchPoly(nowMs).catch(() => {
      errors.push("Polymarket book unreachable");
      return null;
    }),
    fetchKalshi(nowMs).catch(() => {
      errors.push("Kalshi book unreachable");
      return null;
    }),
  ]);
  const fields = five ? candleFields(five.rows, nowMs) : { candleStart: null, candleOpen: null, prev: null };
  return {
    price: ticker?.price ?? five?.rows.at(-1)?.c ?? null,
    changePct: ticker?.changePct ?? null,
    ...fields,
    poly: polyPack?.poly ?? null,
    book: polyPack?.book ?? null,
    kalshi,
    errors,
  };
}

export async function pullHistory(nowMs = Date.now()): Promise<HistoryPack> {
  const recent = await klines("1m", 1000);
  let older: Candle1m[] = [];
  try {
    const prev = await klines("1m", 1000, recent.rows[0].t - 1);
    older = prev.rows;
  } catch {
    /* one thousand minutes still covers ~200 windows */
  }
  const map = new Map<number, Candle1m>();
  for (const c of [...older, ...recent.rows]) map.set(c.t, c);
  const minutes = [...map.values()].sort((a, b) => a.t - b.t);
  const quotes = await pullQuotes(nowMs);
  return { ...quotes, minutes, venue: recent.venue };
}
