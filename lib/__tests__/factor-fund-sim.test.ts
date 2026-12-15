import { describe, expect, it } from "vitest";
import { computeDailyQuota, membersAsOf } from "../factor-fund-sim";
import type { PortfolioWeek } from "../factor-history";

const member = (ticker: string) => ({ ticker, ric: ticker, rank: 1, score: 1 });
const week = (date: string, tickers: string[]): PortfolioWeek => ({
  date,
  members: tickers.map(member),
  entered: [],
  exited: [],
});

describe("membersAsOf", () => {
  const weeks = [week("2026-04-01", ["A"]), week("2026-04-08", ["B"])];
  it("usa a carteira do último rebalanceamento até a data", () => {
    expect(membersAsOf(weeks, "2026-04-01").map((m) => m.ticker)).toEqual(["A"]);
    expect(membersAsOf(weeks, "2026-04-07").map((m) => m.ticker)).toEqual(["A"]);
    expect(membersAsOf(weeks, "2026-04-08").map((m) => m.ticker)).toEqual(["B"]);
  });
});

describe("computeDailyQuota", () => {
  const prices: Record<string, Record<string, number>> = {
    A: { "04-01": 100, "04-02": 110, "04-03": 121, "04-08": 121, "04-09": 133.1 },
    B: { "04-01": 100, "04-02": 100, "04-03": 100, "04-08": 100, "04-09": 90 },
  };
  const priceOf = (ric: string, d: string) => prices[ric]?.[d] ?? null;
  const ibovOf = (d: string) =>
    ({ "04-01": 1000, "04-02": 1000, "04-03": 1100, "04-08": 1100, "04-09": 1100 })[d] ?? null;

  it("varia a cota dia a dia com peso igual", () => {
    const weeks = [week("04-01", ["A", "B"]), week("04-08", ["A", "B"]), week("04-09", ["A", "B"])];
    const days = ["04-01", "04-02", "04-03", "04-08", "04-09"];
    const out = computeDailyQuota(weeks, days, priceOf, ibovOf, 1);

    // 04-01→02: A +10%, B 0% → +5% → cota 1,05
    expect(out.series[1].quota).toBeCloseTo(1.05);
    // 04-02→03: A +10%, B 0% → +5% → cota 1,1025
    expect(out.series[2].quota).toBeCloseTo(1.1025);
    expect(out.returnPct).toBeCloseTo((out.series.at(-1)!.quota - 1) * 100);
  });

  it("no dia do rebalance o retorno ainda usa a carteira antiga", () => {
    // Até 04-08: só A. Em 04-08 entra B. Retorno 04-08→04-09 deve usar A+B.
    const weeks = [week("04-01", ["A"]), week("04-08", ["A", "B"])];
    const days = ["04-01", "04-02", "04-08", "04-09"];
    const out = computeDailyQuota(weeks, days, priceOf, ibovOf, 1);

    // 04-01→02: só A +10% → 1,10
    expect(out.series[1].quota).toBeCloseTo(1.1);
    // 04-02→08: A 110→121 → +10% → 1,21 (carteira ainda A; asOf=04-02)
    expect(out.series[2].quota).toBeCloseTo(1.21);
    // 04-08→09: carteira A+B (asOf=04-08): A +10%, B -10% → 0% → 1,21
    expect(out.series[3].quota).toBeCloseTo(1.21);
  });

  it("compõe o Ibovespa na mesma cota inicial", () => {
    const weeks = [week("04-01", ["A"]), week("04-03", ["A"])];
    const out = computeDailyQuota(weeks, ["04-01", "04-02", "04-03"], priceOf, ibovOf, 1);
    expect(out.series.at(-1)!.ibovQuota).toBeCloseTo(1.1);
    expect(out.ibovReturnPct).toBeCloseTo(10);
  });
});
