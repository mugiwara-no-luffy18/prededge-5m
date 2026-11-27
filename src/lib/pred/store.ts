import { create } from "zustand";
import { persist } from "zustand/middleware";
import { DEFAULT_PARAMS, type PaperFill, type Params } from "@/lib/pred/types";
import { clamp } from "@/lib/pred/math";

type PredState = {
  params: Params;
  setParams: (patch: Partial<Params>) => void;
  resetParams: () => void;
  armed: boolean;
  setArmed: (armed: boolean) => void;
  paper: PaperFill[];
  addPaper: (fill: PaperFill) => void;
  settleWindow: (start: number, close: number) => void;
  resetPaper: () => void;
};

function cleanParams(patch: Partial<Params>, prev: Params): Params {
  const next = { ...prev, ...patch };
  const latency = next.latencyMs === 2000 || next.latencyMs === 500 || next.latencyMs === 0 ? next.latencyMs : prev.latencyMs;
  const maxStake = clamp(Number(next.maxStake) || prev.maxStake, 0.5, 1_000);
  return {
    entryHi: clamp(Number(next.entryHi) || prev.entryHi, 5, 300),
    entryLo: clamp(Number(next.entryLo) || 0, 0, 240),
    momentumPct: clamp(Number(next.momentumPct) || 0, 0, 5),
    edgePct: clamp(Number(next.edgePct) || 0, 0, 40),
    maxEntry: clamp(Number(next.maxEntry) || prev.maxEntry, 0.05, 0.99),
    overrideEdgePct: clamp(Number(next.overrideEdgePct) || 0, 0, 40),
    spreadCents: clamp(Number(next.spreadCents) || 0, 0, 20),
    feeCents: clamp(Number(next.feeCents) || 0, 0, 15),
    latencyMs: latency,
    sizing: next.sizing === "kelly" ? "kelly" : "fixed",
    fixedStake: clamp(Number(next.fixedStake) || prev.fixedStake, 0.5, maxStake),
    kellyFraction: clamp(Number(next.kellyFraction) || prev.kellyFraction, 0.05, 1),
    bankroll: clamp(Number(next.bankroll) || prev.bankroll, 5, 1_000_000),
    maxStake,
  };
}

export const usePred = create<PredState>()(
  persist(
    (set) => ({
      params: DEFAULT_PARAMS,
      setParams: (patch) => set((s) => ({ params: cleanParams(patch, s.params) })),
      resetParams: () => set({ params: DEFAULT_PARAMS }),
      armed: false,
      setArmed: (armed) => set({ armed }),
      paper: [],
      addPaper: (fill) =>
        set((s) => {
          if (s.paper.some((p) => p.id === fill.id || (p.windowStart === fill.windowStart && p.status === "OPEN"))) {
            return s;
          }
          return { paper: [fill, ...s.paper].slice(0, 200) };
        }),
      settleWindow: (start, close) =>
        set((s) => ({
          paper: s.paper.map((p) => {
            if (p.status !== "OPEN" || p.windowStart !== start) return p;
            const up = close >= p.openBtc;
            const win = p.side === "UP" ? up : !up;
            const pnl = win ? (p.stake * (1 - p.entry)) / p.entry : -p.stake;
            return { ...p, status: win ? "WIN" : "LOSS", pnl, closeBtc: close };
          }),
        })),
      resetPaper: () => set({ paper: [] }),
    }),
    {
      name: "prededge-5m-v2",
      skipHydration: true,
      partialize: (s) => ({ params: s.params, paper: s.paper, armed: s.armed }),
    },
  ),
);

export function paperEquity(bankroll: number, paper: PaperFill[]): { equity: number; reserved: number; available: number } {
  const realized = paper.filter((p) => p.status !== "OPEN").reduce((s, p) => s + p.pnl, 0);
  const reserved = paper.filter((p) => p.status === "OPEN").reduce((s, p) => s + p.stake, 0);
  const equity = bankroll + realized;
  return { equity, reserved, available: Math.max(0, equity - reserved) };
}
