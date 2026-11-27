import { useEffect, useMemo, useRef, useState } from "react";
import { Activity } from "lucide-react";
import { ArbPanel } from "@/components/pred/arb-panel";
import { BacktestPanel } from "@/components/pred/backtest-panel";
import { DeskPanel } from "@/components/pred/desk-panel";
import { StrategyForm } from "@/components/pred/strategy-form";
import {
  buildSyntheticMinutes,
  clipStake,
  entryPrice,
  evaluateLive,
  groupWindows,
  latestSigma,
  parseMarketCsv,
  runBacktest,
  syntheticBook,
  synthMid,
} from "@/lib/pred/engine";
import { pullHistory, pullQuotes } from "@/lib/pred/feed";
import { fmtClock, fmtMoney, fmtPx, signedPctPoints } from "@/lib/pred/format";
import { clamp, hashUnit, kellyFull } from "@/lib/pred/math";
import { paperEquity, usePred } from "@/lib/pred/store";
import type { HistoryPack, PaperFill, PricedWindow, QuotePack, Side } from "@/lib/pred/types";

type Tab = "backtest" | "desk" | "arb";

async function loadHistorySafe(): Promise<HistoryPack> {
  return pullHistory();
}

async function loadQuotesSafe(): Promise<QuotePack> {
  return pullQuotes();
}

export function Terminal() {
  const params = usePred((s) => s.params);
  const setParams = usePred((s) => s.setParams);
  const resetParams = usePred((s) => s.resetParams);
  const paper = usePred((s) => s.paper);
  const armed = usePred((s) => s.armed);
  const setArmed = usePred((s) => s.setArmed);
  const addPaper = usePred((s) => s.addPaper);
  const settleWindow = usePred((s) => s.settleWindow);
  const resetPaper = usePred((s) => s.resetPaper);

  const sample = useMemo(() => groupWindows(buildSyntheticMinutes(260)), []);
  const [binance, setBinance] = useState<PricedWindow[] | null>(null);
  const [csv, setCsv] = useState<PricedWindow[] | null>(null);
  const [csvName, setCsvName] = useState<string | null>(null);
  const [csvError, setCsvError] = useState<string | null>(null);
  const [csvWarning, setCsvWarning] = useState<string | null>(null);
  const [venue, setVenue] = useState("Binance");
  const [quote, setQuote] = useState<QuotePack | null>(null);
  const [note, setNote] = useState("");
  const [tab, setTab] = useState<Tab>("backtest");
  const [now, setNow] = useState<number | null>(null);
  const [simSpot, setSimSpot] = useState<number | null>(null);
  const simWin = useRef<{ start: number; open: number } | null>(null);

  const windows = csv ?? binance ?? sample;
  const result = useMemo(() => runBacktest(windows, params), [windows, params]);
  const sigma = useMemo(() => latestSigma(windows), [windows]);

  useEffect(() => {
    void usePred.persist.rehydrate();
    const tick = () => setNow(Date.now());
    tick();
    const clock = window.setInterval(tick, 250);
    return () => window.clearInterval(clock);
  }, []);

  useEffect(() => {
    let stop = false;
    const applyCandles = (minutes: PricedWindow[]) => {
      if (minutes.length >= 40) {
        setBinance(minutes);
        const openPaper = usePred.getState().paper;
        for (const fill of openPaper) {
          const w = minutes.find((row) => row.t === fill.windowStart);
          if (w) settleWindow(w.t, w.close);
        }
      }
    };
    const boot = async () => {
      try {
        const hist = await loadHistorySafe();
        if (stop) return;
        setVenue(hist.venue);
        const closed = groupWindows(hist.minutes).filter((w) => w.t + 300_000 <= Date.now());
        applyCandles(closed);
        setQuote(hist);
        if (closed.length < 40) {
          setNote("Candle history came back short, so the sample replay is still on the backtest.");
        } else if (!hist.poly) {
          setNote("Polymarket book unavailable. Scanner odds are simulated. Backtest odds are always synthetic unless you upload a CSV.");
        } else {
          setNote("");
        }
      } catch {
        if (!stop) setNote("Public candle feed failed. Showing a simulated 5-minute replay and simulated odds.");
      }
    };
    void boot();
    const poll = window.setInterval(() => {
      void loadQuotesSafe()
        .then((q) => {
          if (!stop) setQuote(q);
        })
        .catch(() => undefined);
    }, 5000);
    return () => {
      stop = true;
      window.clearInterval(poll);
    };
  }, [settleWindow]);

  const spotLive = quote?.price != null;
  const price = spotLive ? quote?.price ?? null : simSpot ?? windows.at(-1)?.close ?? null;

  useEffect(() => {
    if (spotLive) return;
    const base = windows.at(-1)?.close ?? 64000;
    setSimSpot((prev) => prev ?? base);
    const id = window.setInterval(() => {
      setSimSpot((prev) => (prev ?? base) * (1 + (Math.random() - 0.5) * 0.00012));
    }, 1000);
    return () => window.clearInterval(id);
  }, [spotLive, windows]);

  const windowStart = now == null ? 0 : Math.floor(now / 300_000) * 300_000;
  const open =
    quote?.candleStart === windowStart && quote.candleOpen != null
      ? quote.candleOpen
      : !spotLive && simWin.current?.start === windowStart
        ? simWin.current.open
        : price;

  useEffect(() => {
    if (quote?.prev) settleWindow(quote.prev.start, quote.prev.close);
  }, [quote?.prev?.start, quote?.prev?.close, settleWindow]);

  useEffect(() => {
    if (spotLive || now == null || simSpot == null) return;
    const start = Math.floor(now / 300_000) * 300_000;
    if (!simWin.current || simWin.current.start !== start) {
      if (simWin.current) settleWindow(simWin.current.start, simSpot);
      simWin.current = { start, open: simSpot };
    }
  }, [spotLive, now, simSpot, settleWindow]);

  const oddsLive = quote?.poly != null;
  const bookSim = !oddsLive;
  const seededMid = synthMid(0.5 + ((price && open ? (price - open) / open : 0) * 40), Math.floor(windowStart / 1000) || 1);
  const yesAsk = quote?.poly?.upAsk ?? 0;
  const noAsk = quote?.poly ? clamp(1 - quote.poly.upBid, 0.01, 0.99) : 0;

  const { equity, available } = paperEquity(params.bankroll, paper);
  const signal =
    now != null && price != null && open != null && windowStart > 0
      ? evaluateLive({
          params,
          spot: price,
          open,
          sigma,
          remainSec: Math.max(0, (windowStart + 300_000 - now) / 1000),
          yesAsk,
          noAsk,
          equity,
          windowStart,
        })
      : null;

  const book = oddsLive && quote?.book
    ? quote.book
    : syntheticBook(signal?.mid ?? seededMid, Math.floor(windowStart / 1000) || 7);

  useEffect(() => {
    if (!armed || !signal?.side || !signal.inWindow || signal.entry == null || signal.stake < 0.5 || open == null || price == null) {
      return;
    }
    const side = signal.side;
    const fill: PaperFill = {
      id: `${windowStart}-${side}`,
      windowStart,
      side,
      entry: signal.entry,
      stake: clipStake(params, available, signal.stake),
      openBtc: open,
      spot: price,
      deltaPct: signal.deltaPct,
      modelP: signal.pUp,
      edge: signal.edge ?? 0,
      status: "OPEN",
      pnl: 0,
    };
    if (fill.stake >= 0.5) addPaper(fill);
  }, [
    armed,
    params,
    signal?.side,
    signal?.inWindow,
    signal?.entry,
    signal?.stake,
    signal?.deltaPct,
    signal?.pUp,
    signal?.edge,
    windowStart,
    open,
    price,
    available,
    addPaper,
  ]);

  const buy = (side: Side) => {
    if (!signal || open == null || price == null || windowStart <= 0) return;
    const ask = side === "UP" ? signal.yesAsk : signal.noAsk;
    const entry = entryPrice(ask, params);
    const prob = side === "UP" ? signal.pUp : 1 - signal.pUp;
    const raw =
      params.sizing === "fixed"
        ? params.fixedStake
        : equity * Math.min(1, kellyFull(prob, entry) * params.kellyFraction);
    const stake = clipStake(params, available, raw);
    if (stake < 0.5) return;
    addPaper({
      id: `${windowStart}-${side}`,
      windowStart,
      side,
      entry,
      stake,
      openBtc: open,
      spot: price,
      deltaPct: signal.deltaPct,
      modelP: signal.pUp,
      edge: prob - entry,
      status: "OPEN",
      pnl: 0,
    });
  };

  const onUpload = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseMarketCsv(String(reader.result ?? ""));
      if (parsed.error) {
        setCsvError(parsed.error);
        setCsv(null);
        setCsvName(null);
        return;
      }
      setCsvError(null);
      setCsvWarning(parsed.warning);
      setCsv(parsed.windows);
      setCsvName(file.name);
      setTab("backtest");
    };
    reader.readAsText(file);
  };

  const csvPriced = csv?.some((w) => w.yesPx != null) ?? false;
  const backtestTitle = csv
    ? `Backtest · ${csv.length} uploaded windows`
    : binance
      ? `Backtest · ${binance.length} ${venue} windows`
      : "Backtest · 260-window sample replay";
  const backtestDetail = csv
    ? csvPriced
      ? "Spot from the file. Executable prices from yes_price and no_price. Spread is added only when those two sum to about $1."
      : "Spot from the file. No yes/no columns, so contract prices are the synthetic book."
    : binance
      ? `Spot path is ${venue} BTCUSDT 1-minute candles. Historical contract prices are synthetic: a shrunk, noisy shadow of the model, not a recording of Polymarket. Upload a CSV of yes/no prints to replace them.`
      : "Binance candles have not loaded. This is a deterministic GBM replay with the same synthetic book, so the curve is stable while the feed connects.";

  const liveBadge = oddsLive && spotLive ? "LIVE" : "SIMULATED ODDS";
  const remain = now == null ? null : Math.max(0, (windowStart + 300_000 - now) / 1000);
  const delta = price != null && open != null && open > 0 ? ((price - open) / open) * 100 : null;

  const kalshiSim = shadowBook(signal?.mid ?? seededMid, Math.floor(windowStart / 1000) + 99);
  const polySim = oddsLive
    ? null
    : {
        yesAsk: signal?.yesAsk ?? seededMid + 0.005,
        noAsk: signal?.noAsk ?? 1 - seededMid + 0.005,
        yesBid: (signal?.yesAsk ?? seededMid) - 0.01,
        noBid: (signal?.noAsk ?? 1 - seededMid) - 0.01,
      };

  return (
    <div className="min-h-screen bg-bg text-fg">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-5 gap-y-3 px-3 py-3">
          <div className="flex items-center gap-2">
            <span className="flex size-8 items-center justify-center rounded-sm border border-border bg-surface">
              <Activity className="size-4 text-up" aria-hidden />
            </span>
            <div>
              <div className="text-sm font-medium leading-none">PredEdge 5m</div>
              <div className="mt-1 text-xs text-faint">BTC up/down · paper only</div>
            </div>
          </div>
          <div>
            <div className="font-mono text-xl leading-none">{price == null ? "—" : fmtPx(price)}</div>
            <div className={`mt-1 font-mono text-xs ${delta == null ? "text-faint" : delta >= 0 ? "text-up" : "text-down"}`}>
              {delta == null ? "window Δ —" : `${signedPctPoints(delta)} vs open`}
              {quote?.changePct != null ? <span className="text-faint"> · {quote.changePct.toFixed(2)}% 24h</span> : null}
            </div>
          </div>
          <div className="font-mono text-sm text-muted">
            <div>{remain == null ? "—" : fmtClock(remain)}</div>
            <div className="text-xs text-faint">left in 5m</div>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-muted">Paper {fmtMoney(equity)}</span>
            <span
              className={`inline-flex h-7 items-center rounded-sm px-2 font-mono text-xs ${
                liveBadge === "LIVE" ? "bg-up/15 text-up" : "bg-warn/15 text-warn"
              }`}
            >
              {liveBadge}
            </span>
            <span className="inline-flex h-7 items-center rounded-sm border border-border px-2 font-mono text-xs text-muted">
              {spotLive ? `BTC · ${venue}` : "BTC · REPLAY"}
            </span>
          </div>
        </div>
        {note ? <p className="mx-auto max-w-[1440px] px-3 pb-3 text-xs text-warn">{note}</p> : null}
      </header>

      <div className="mx-auto grid max-w-[1440px] gap-3 p-3 lg:grid-cols-[300px_minmax(0,1fr)] lg:items-start">
        <aside className="order-2 rounded-md border border-border bg-surface p-3 lg:sticky lg:top-3 lg:order-1 lg:max-h-screen lg:overflow-auto">
          <StrategyForm
            params={params}
            onChange={setParams}
            onReset={() => {
              resetParams();
            }}
            onUpload={onUpload}
            csvName={csvName}
            csvError={csvError}
            csvWarning={csvWarning}
            onClearCsv={() => {
              setCsv(null);
              setCsvName(null);
              setCsvError(null);
              setCsvWarning(null);
            }}
          />
        </aside>

        <main className="order-1 min-w-0 lg:order-2">
          <div className="mb-3 flex gap-1 overflow-auto" role="tablist" aria-label="Sections">
            {(
              [
                ["backtest", "Backtest"],
                ["desk", "Live desk"],
                ["arb", "Cross-venue"],
              ] as [Tab, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={
                  tab === id
                    ? "h-11 shrink-0 rounded-sm bg-fg px-3 text-sm font-medium text-bg"
                    : "h-11 shrink-0 rounded-sm border border-border px-3 text-sm text-muted hover:text-fg"
                }
              >
                {label}
              </button>
            ))}
          </div>

          {tab === "backtest" ? (
            <BacktestPanel result={result} params={params} title={backtestTitle} detail={backtestDetail} />
          ) : null}
          {tab === "desk" ? (
            <DeskPanel
              now={now}
              price={price}
              changePct={quote?.changePct ?? null}
              open={open}
              windowStart={windowStart}
              sigma={sigma}
              signal={signal}
              poly={quote?.poly ?? null}
              book={book}
              bookSim={bookSim}
              oddsLive={oddsLive}
              spotLive={spotLive}
              params={params}
              paper={paper}
              equity={equity}
              available={available}
              armed={armed}
              onArm={setArmed}
              onBuy={buy}
              onResetPaper={resetPaper}
            />
          ) : null}
          {tab === "arb" ? (
            <ArbPanel
              poly={quote?.poly ?? null}
              kalshi={quote?.kalshi ?? null}
              polySim={polySim}
              kalshiSim={quote?.kalshi ? null : kalshiSim}
              params={params}
              spot={price}
            />
          ) : null}
        </main>
      </div>
    </div>
  );
}

function shadowBook(mid: number, seed: number) {
  const basis = (hashUnit(seed) - 0.5) * 0.05;
  const m = clamp(mid + basis, 0.08, 0.92);
  return {
    yesBid: clamp(m - 0.01, 0.01, 0.98),
    yesAsk: clamp(m + 0.01, 0.02, 0.99),
    noBid: clamp(1 - m - 0.01, 0.01, 0.98),
    noAsk: clamp(1 - m + 0.01, 0.02, 0.99),
  };
}
