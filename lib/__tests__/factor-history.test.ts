import { describe, expect, it } from "vitest";
import {
  buildPortfolioWeeks,
  rebalanceDates,
  summarizeTickers,
  topN,
  weekKey,
} from "../factor-history";

const day = (date: string, scores: Record<string, number>) => ({
  date,
  ranked: Object.entries(scores).map(([ticker, score]) => ({ ticker, ric: `${ticker}.SA`, score })),
});

describe("weekKey / rebalanceDates", () => {
  it("usa a segunda-feira como chave da semana", () => {
    expect(weekKey("2026-04-01")).toBe("2026-03-30"); // quarta
    expect(weekKey("2026-04-05")).toBe("2026-03-30"); // domingo
    expect(weekKey("2026-04-06")).toBe("2026-04-06"); // segunda
  });

  it("pega a primeira data e a última de cada semana", () => {
    const dates = ["2026-04-01", "2026-04-02", "2026-04-03", "2026-04-06", "2026-04-08"];
    expect(rebalanceDates(dates)).toEqual(["2026-04-01", "2026-04-03", "2026-04-08"]);
  });
});

describe("topN", () => {
  it("ordena por score e desempata por ticker", () => {
    const out = topN(
      [
        { ticker: "B", ric: "B", score: 10 },
        { ticker: "A", ric: "A", score: 10 },
        { ticker: "C", ric: "C", score: 20 },
      ],
      2
    );
    expect(out.map((r) => r.ticker)).toEqual(["C", "A"]);
  });
});

describe("buildPortfolioWeeks", () => {
  const weeks = buildPortfolioWeeks(
    [
      day("2026-04-03", { A: 90, B: 80, C: 70, D: 60 }),
      day("2026-04-10", { A: 90, B: 80, D: 75, C: 70 }),
      day("2026-04-17", { D: 95, A: 90, E: 85, B: 10 }),
    ],
    2
  );

  it("primeira data é a carteira inicial, sem entradas nem saídas", () => {
    expect(weeks[0].members.map((m) => m.ticker)).toEqual(["A", "B"]);
    expect(weeks[0].entered).toEqual([]);
    expect(weeks[0].exited).toEqual([]);
  });

  it("detecta o que entrou e o que saiu", () => {
    expect(weeks[1].entered).toEqual([]);
    expect(weeks[2].members.map((m) => m.ticker)).toEqual(["D", "A"]);
    expect(weeks[2].entered).toEqual(["D"]);
    expect(weeks[2].exited).toEqual(["B"]);
  });

  it("resume semanas na carteira e status", () => {
    const stats = summarizeTickers(weeks);
    const b = stats.find((s) => s.ticker === "B");
    const a = stats.find((s) => s.ticker === "A");
    expect(a).toMatchObject({ weeksIn: 3, active: true, firstEntry: "2026-04-03" });
    expect(b).toMatchObject({ weeksIn: 2, active: false, lastExit: "2026-04-17" });
  });
});

