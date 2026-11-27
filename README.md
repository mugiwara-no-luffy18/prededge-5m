# PredEdge 5m

[![Live demo](https://img.shields.io/badge/live_demo-GitHub_Pages-3dbe86?style=flat-square)](https://mugiwara-no-luffy18.github.io/prededge-5m/)
[![Paper only](https://img.shields.io/badge/trading-paper_only-e0b15a?style=flat-square)](https://mugiwara-no-luffy18.github.io/prededge-5m/)

A paper-only terminal for scanning and backtesting 5-minute BTC up/down prediction markets (Polymarket / Kalshi style). It pulls live Binance candles, scores a late-window momentum + EV signal, and logs win rate, expectancy, drawdown, and calibration — without connecting a wallet or sending an order.

**[Open the live demo →](https://mugiwara-no-luffy18.github.io/prededge-5m/)**

The backtest is on screen immediately. It starts on a built-in 260-window replay, then switches to the latest Binance 1-minute path when the public API answers.

<p align="center">
  <img src="screenshots/backtest.png" alt="PredEdge 5m backtest tab with KPI cards, equity curve, and trade log" width="900" />
</p>

## What it does

- **Backtester** — runs the strategy over the last ~400 Binance 5-minute windows (or a CSV you upload) with realistic spread, fee, and latency slippage (0 / 500 / 2000 ms). KPI cards show net P&L, win rate, EV per trade, profit factor, max drawdown, a Sharpe-style score, and Brier score versus the book, plus an equity curve, calibration, and a full trade log. Export CSV or JSON.
- **Strategy controls** — entry window (default last 90s–30s of the candle), momentum threshold, minimum edge, 88¢ price cap, spread, fee, and fixed-dollar or fractional-Kelly sizing. Paper capital defaults to **$100**. Every backtest fill and live-desk paper order is hard-capped at an editable **max trade size (default $5)**. Verdicts update live as you edit.
- **Live desk** — Binance spot, the current 5-minute window, model vs market odds, and a paper UP/DOWN ticket. A **LIVE** or **SIMULATED ODDS** badge makes the data source obvious. Arm the scanner or place a paper fill (max $5 by default); it settles when the window closes (a tie counts as Up). Paper equity starts at $100.
- **Cross-venue scan** — compares Polymarket 5-minute Up/Down with Kalshi’s 15-minute BTC market and flags a pair only when the two asks plus fees are under 98¢. Those are different contracts, so a flag is a price discrepancy, not a locked arb.
- **CSV replay** — upload `timestamp, open_btc, close_btc, yes_price, no_price` (optional `spot_btc`) to backtest against real yes/no prints. Without those columns, contract prices stay on the synthetic book.

<p align="center">
  <img src="screenshots/desk.png" alt="PredEdge 5m live desk with Binance spot, model odds, and a paper ticket" width="900" />
</p>

## Honest limits

This is a research terminal, not a money printer.

- **Nothing here places a live order.** Paper fills stay in the browser (local storage). There is no wallet connection and no private key.
- **Default historical contract prices are synthetic.** On the built-in replay and on a Binance-path run, yes/no prices are a shrunk, noisy shadow of the same probability model the signal uses — not a recording of Polymarket or Kalshi. A high win rate on that book does not transfer to a live CLOB. Real executable prices appear in the backtest only when you upload a CSV with `yes_price` and `no_price`.
- **Live odds are best-effort.** The app calls public Binance, Polymarket, and Kalshi endpoints from the browser. If CORS or the feed fails, it falls back to simulated odds and keeps the badge honest.
- **Win rate is not edge.** Buying 80¢ favorites can print a high win rate and still lose money after one reversal. Read EV, profit factor, and drawdown first.

<p align="center">
  <img src="screenshots/arb.png" alt="PredEdge 5m cross-venue tab comparing Polymarket and Kalshi books" width="900" />
</p>

## Tech stack

- TypeScript, React 19, Vite 8
- Tailwind CSS 4, Recharts, Zustand
- 100% client-side — public market APIs only, no backend, no keys

## Run locally

```bash
git clone https://github.com/mugiwara-no-luffy18/prededge-5m.git
cd prededge-5m
npm install
npm run dev
```

The dev server starts at [http://localhost:8080](http://localhost:8080).

```bash
npm run build    # production build for GitHub Pages (base: /prededge-5m/)
```

## Deploy

Pushes to `main` build and publish the static SPA to GitHub Pages via [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml). After the first run, the app is at:

https://mugiwara-no-luffy18.github.io/prededge-5m/

## License

This project is published for portfolio and research demonstration use. Built by [Guru Saran T M](https://github.com/mugiwara-no-luffy18). Paper trading only — not financial advice.
