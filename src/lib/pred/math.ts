export function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

export function hashUnit(n: number): number {
  let x = (Math.floor(n) | 0) ^ Math.floor(Math.abs(n) / 4294967296);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x = (x ^ (x >>> 16)) >>> 0;
  return x / 4294967296;
}

export function unitNormal(seed: number): number {
  const u1 = Math.max(1e-7, hashUnit(seed));
  const u2 = hashUnit(seed ^ 0x9e3779b9);
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/** Abramowitz & Stegun erf approximation. */
export function normCdf(x: number): number {
  if (!Number.isFinite(x)) return 0.5;
  const sign = x < 0 ? -1 : 1;
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const erf = 1 - ((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t * Math.exp(-z * z);
  return 0.5 * (1 + sign * erf);
}

export function kellyFull(prob: number, price: number): number {
  if (price >= 0.995 || price <= 0.001) return 0;
  return Math.max(0, (prob - price) / (1 - price));
}

export function roundTick(price: number, tick = 0.01): number {
  return Math.round(price / tick) * tick;
}
