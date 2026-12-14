import { describe, expect, it } from "vitest";
import { computeReturns, priceOnOrBefore } from "../factor-returns";
import type { PortfolioWeek } from "../factor-history";

const member = (ticker: string) => ({ ticker, ric: ticker, rank: 1, score: 1 });
const week = (date: string, tickers: string[]): PortfolioWeek => ({
  date,
  members: tickers.map(member),
  entered: [],
  exited: [],
});

describe("priceOnOrBefore", () => {
  const s = [
    { date: "2026-01-01", price: 10 },
    { date: "2026-01-08", price: 12 },
  ];
  it("pega o último preço até a data", () => {
    expect(priceOnOrBefore(s, "2026-01-05")).toBe(10);
    expect(priceOnOrBefore(s, "2026-01-08")).toBe(12);
    expect(priceOnOrBefore(s, "2025-12-31")).toBeNull();
    expect(priceOnOrBefore(undefined, "2026-01-05")).toBeNull();
  });
});

describe("computeReturns", () => {
  const prices: Record<string, Record<string, number>> = {
    A: { d1: 100, d2: 110, d3: 121 },
    B: { d1: 100, d2: 90, d3: 90 },
    C: { d1: 50, d2: 50, d3: 100 },
  };
  const priceOf = (ric: string, d: string) => prices[ric]?.[d] ?? null;
  const ibovOf = (d: string) => ({ d1: 1000, d2: 1100, d3: 1100 })[d] ?? null;

  const weeks = [week("d1", ["A", "B"]), week("d2", ["A", "C"]), week("d3", ["A", "C"])];
  const out = computeReturns(weeks, priceOf, ibovOf);

  it("calcula retorno médio com peso igual em cada período", () => {
    expect(out.periods[0].ret).toBeCloseTo(0); // A +10%, B -10%
    expect(out.periods[1].ret).toBeCloseTo(0.5 * (0.1 + 1)); // A +10%, C +100%
    expect(out.periods[0].ibov).toBeCloseTo(0.1);
  });

  it("acumula carteira e Ibovespa", () => {
    expect(out.cumulative.map((c) => c.date)).toEqual(["d1", "d2", "d3"]);
    expect(out.cumulative[2].portfolio).toBeCloseTo(1 * 1 * 1.55);
    expect(out.cumulative[2].ibov).toBeCloseTo(1.1);
  });

  it("compõe o retorno de cada papel enquanto esteve na carteira", () => {
    expect(out.byTicker.A).toBeCloseTo(21); // 1,1 * 1,1
    expect(out.byTicker.B).toBeCloseTo(-10);
  });

  it("ignora papel sem preço", () => {
    const r = computeReturns([week("d1", ["A", "X"]), week("d2", ["A"])], priceOf, ibovOf);
    expect(r.periods[0]).toMatchObject({ counted: 1, total: 2 });
    expect(r.periods[0].ret).toBeCloseTo(0.1);
  });
});
