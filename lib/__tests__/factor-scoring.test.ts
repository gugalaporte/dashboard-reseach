import { describe, expect, it } from "vitest";
import {
  assignRanks,
  classifyByPercentile,
  percentileRank,
  minVolumeForTop,
  scoreFactors,
  weightsFromPct,
  zScore,
  type FactorInput,
} from "../factor-scoring";
import { buildFactorInputs, latestFilledForward, latestForwardByRic, nearestFilledForward } from "../factor-build";
import { roicCalcFormulaLines } from "../factor-display";

function base(partial: Partial<FactorInput> & Pick<FactorInput, "ticker" | "ric" | "sector">): FactorInput {
  const roic = partial.roic !== undefined ? partial.roic : 12;
  const qualityReturn = partial.qualityReturn !== undefined ? partial.qualityReturn : roic;
  const qualitySource = partial.qualitySource !== undefined ? partial.qualitySource : "roic";
  return {
    name: partial.name ?? partial.ticker,
    asOfDate: "2026-07-01",
    roe: 15,
    netMargin: 10,
    ebitdaMargin: 20,
    currentRatio: 1.5,
    netDebtEbitda: 1.5,
    peRatio: 12,
    peFwd: null,
    pbRatio: 1.5,
    evEbitda: 6,
    upsidePct: 10,
    epsRev4wPct: 2,
    ret3m: 5,
    ret6m: 8,
    dividendYield: 4,
    dyFwd: null,
    marketCap: 50e9,
    dayVolume: 4_000_000,
    analystCount: 8,
    revenueCagr: 10,
    inPortfolio: false,
    inIbovespa: false,
    roicEbit: null,
    roicTaxRate: null,
    roicEquity: null,
    roicNetDebt: null,
    ...partial,
    roic,
    qualityReturn,
    qualitySource,
  };
}

describe("zScore", () => {
  it("centraliza e escala", () => {
    expect(zScore(10, [8, 10, 12])).toBeCloseTo(0, 5);
  });
  it("retorna null se valor ausente", () => {
    expect(zScore(null, [1, 2, 3])).toBeNull();
  });
});

describe("assignRanks", () => {
  it("1º é o melhor; empate compartilha a posição", () => {
    const ranks = assignRanks(
      [
        { ticker: "A", value: 10 },
        { ticker: "B", value: 30 },
        { ticker: "C", value: 30 },
        { ticker: "D", value: null },
      ],
      false
    );
    expect(ranks.get("B")).toBe(1);
    expect(ranks.get("C")).toBe(1);
    expect(ranks.get("A")).toBe(3);
    expect(ranks.has("D")).toBe(false);
  });

  it("value invertido: menor número fica 1º", () => {
    const ranks = assignRanks(
      [
        { ticker: "CHEAP", value: 4 },
        { ticker: "EXP", value: 12 },
      ],
      true
    );
    expect(ranks.get("CHEAP")).toBe(1);
    expect(ranks.get("EXP")).toBe(2);
  });
});

describe("percentileRank / class", () => {
  it("top = A, meio = B, fundo = C", () => {
    const scores = [1, 2, 3, 4];
    expect(classifyByPercentile(percentileRank(scores, 4))).toBe("A");
    expect(classifyByPercentile(percentileRank(scores, 2.5))).toBe("B");
    expect(classifyByPercentile(percentileRank(scores, 1))).toBe("C");
  });
});

describe("minVolumeForTop", () => {
  it("usa o volume da 100ª empresa mais líquida", () => {
    const rows = Array.from({ length: 150 }, (_, i) => ({ dayVolume: 150 - i }));
    expect(minVolumeForTop(rows, 100)).toBe(51);
  });

  it("com menos de 100 empresas, usa o menor volume positivo", () => {
    expect(minVolumeForTop([{ dayVolume: 10 }, { dayVolume: null }, { dayVolume: 4 }], 100)).toBe(4);
  });
});

describe("scoreFactors", () => {
  it("ranqueia elegíveis e marca inelegíveis", () => {
    const rows = scoreFactors(
      [
        base({ ticker: "AAA3", ric: "AAA3.SA", sector: "Energy", roic: 30, peRatio: 8 }),
        base({ ticker: "BBB3", ric: "BBB3.SA", sector: "Energy", roic: 10, peRatio: 20 }),
        base({
          ticker: "CCC3",
          ric: "CCC3.SA",
          sector: "Energy",
          dayVolume: 100,
          analystCount: 0,
        }),
      ],
      { minDayVolume: 20_000, maxNetDebtEbitda: 8 }
    );
    expect(rows.find((r) => r.ticker === "CCC3")?.eligible).toBe(false);
    const ranked = rows.filter((r) => r.eligible);
    expect(ranked).toHaveLength(2);
    expect(ranked[0]!.score!).toBeGreaterThanOrEqual(ranked[1]!.score!);
    expect(ranked.every((r) => r.factorClass != null)).toBe(true);
  });

  it("descarta quem tem menos de 2 dos 4 fatores", () => {
    const rows = scoreFactors([
      base({
        ticker: "ONE",
        ric: "ONE.SA",
        sector: "Energy",
        qualityReturn: null,
        evEbitda: null,
        ret3m: 20,
        dyFwd: null,
      }),
      base({ ticker: "FULL", ric: "FULL.SA", sector: "Energy" }),
    ]);
    const one = rows.find((r) => r.ticker === "ONE")!;
    expect(one.eligible).toBe(false);
    expect(one.ineligibleReason).toBe("Menos de 2 fatores");
    expect(one.score).toBeNull();
    expect(rows.find((r) => r.ticker === "FULL")!.eligible).toBe(true);
  });

  it("mantém quem tem exatamente 2 fatores", () => {
    const rows = scoreFactors([
      base({
        ticker: "TWO",
        ric: "TWO.SA",
        sector: "Energy",
        ret3m: null,
        dyFwd: null,
      }),
      base({ ticker: "FULL", ric: "FULL.SA", sector: "Energy", dyFwd: 3 }),
    ]);
    const two = rows.find((r) => r.ticker === "TWO")!;
    expect(two.eligible).toBe(true);
    expect(two.quality).not.toBeNull();
    expect(two.value).not.toBeNull();
    expect(two.momentum).toBeNull();
    expect(two.carry).toBeNull();
    expect(two.score).not.toBeNull();
  });

  it("empresa em carteira não cai por volume abaixo do mínimo", () => {
    const rows = scoreFactors(
      [
        base({
          ticker: "VTRU3",
          ric: "VTRU3.SA",
          sector: "Consumer",
          dayVolume: 100,
          inPortfolio: true,
        }),
      ],
      { minDayVolume: 1_000_000, maxNetDebtEbitda: 8 }
    );
    expect(rows[0]!.eligible).toBe(true);
  });

  it("fora da carteira ainda cai por volume baixo", () => {
    const rows = scoreFactors(
      [
        base({
          ticker: "FOO3",
          ric: "FOO3.SA",
          sector: "Consumer",
          dayVolume: 100,
          inPortfolio: false,
        }),
      ],
      { minDayVolume: 1_000_000, maxNetDebtEbitda: 8 }
    );
    expect(rows[0]!.eligible).toBe(false);
  });

  it("componente do Ibovespa não cai por volume abaixo do mínimo", () => {
    const rows = scoreFactors(
      [
        base({
          ticker: "ABEV3",
          ric: "ABEV3.SA",
          sector: "Consumer",
          dayVolume: 100,
          inIbovespa: true,
        }),
      ],
      { minDayVolume: 1_000_000, maxNetDebtEbitda: 8 }
    );
    expect(rows[0]!.eligible).toBe(true);
  });

  it("componente do Ibovespa não cai por ND/EBITDA alto", () => {
    const rows = scoreFactors(
      [
        base({
          ticker: "EMBR3",
          ric: "EMBR3.SA",
          sector: "Industrial",
          netDebtEbitda: 20,
          dayVolume: 1_000_000,
          inIbovespa: true,
        }),
      ],
      { minDayVolume: 20_000, maxNetDebtEbitda: 8 }
    );
    expect(rows[0]!.eligible).toBe(true);
  });

  it("fora do Ibovespa ainda cai por ND/EBITDA alto", () => {
    const rows = scoreFactors(
      [
        base({
          ticker: "XYZ3",
          ric: "XYZ3.SA",
          sector: "Industrial",
          netDebtEbitda: 20,
          dayVolume: 1_000_000,
          inIbovespa: false,
        }),
      ],
      { minDayVolume: 20_000, maxNetDebtEbitda: 8 }
    );
    expect(rows[0]!.eligible).toBe(false);
  });

  it("não corta banco por ND/EBITDA alto", () => {
    const rows = scoreFactors(
      [
        base({
          ticker: "ITUB4",
          ric: "ITUB4.SA",
          sector: "Banco Invest.",
          netDebtEbitda: 12,
          dayVolume: 1_000_000,
          analystCount: 9,
        }),
      ],
      { minDayVolume: 20_000, maxNetDebtEbitda: 8 }
    );
    expect(rows[0]!.eligible).toBe(true);
  });

  it("score é a média ponderada das posições", () => {
    const rows = scoreFactors([
      base({
        ticker: "AQ",
        ric: "AQ.SA",
        sector: "Energy",
        roic: 40,
        evEbitda: 10,
        ret3m: 20,
        dividendYield: 1,
        dyFwd: 1,
      }),
      base({
        ticker: "AV",
        ric: "AV.SA",
        sector: "Energy",
        roic: 10,
        evEbitda: 4,
        ret3m: 0,
        dividendYield: 8,
        dyFwd: 8,
      }),
    ]);
    const aq = rows.find((r) => r.ticker === "AQ")!;
    const av = rows.find((r) => r.ticker === "AV")!;
    expect(aq.qualityRank).toBe(1);
    expect(aq.valueRank).toBe(2);
    expect(aq.momentumRank).toBe(1);
    expect(aq.carryRank).toBe(2);
    // 1º de 2 vira 2 pontos: 2×30% + 1×30% + 2×10% + 1×30% = 1,4
    expect(aq.score).toBeCloseTo(1.4, 5);
    // 2º vira 1 ponto: 1×30% + 2×30% + 1×10% + 2×30% = 1,6
    expect(av.score).toBeCloseTo(1.6, 5);
    expect(rows[0]!.ticker).toBe("AV");
  });

  it("peso maior em quality sobe empresa de ROIC alto", () => {
    const highQ = base({
      ticker: "HIGHQ",
      ric: "HQ.SA",
      sector: "Energy",
      roic: 40,
      revenueCagr: 25,
      dividendYield: 1,
      dyFwd: 1,
    });
    const highC = base({
      ticker: "HIGHC",
      ric: "HC.SA",
      sector: "Energy",
      roic: 5,
      revenueCagr: 2,
      dividendYield: 12,
      dyFwd: 12,
    });
    const equal = scoreFactors([highQ, highC]);
    const tilt = scoreFactors(
      [highQ, highC],
      { minDayVolume: 20_000, maxNetDebtEbitda: 8 },
      weightsFromPct({ quality: 80, value: 5, carry: 5, momentum: 10 })
    );
    const qEqual = equal.find((r) => r.ticker === "HIGHQ")!;
    const cEqual = equal.find((r) => r.ticker === "HIGHC")!;
    const qTilt = tilt.find((r) => r.ticker === "HIGHQ")!;
    const cTilt = tilt.find((r) => r.ticker === "HIGHC")!;
    expect(qTilt.score! - cTilt.score!).toBeGreaterThan(qEqual.score! - cEqual.score!);
  });

  it("inverte ranking de valuation (menor EV/EBITDA → melhor posição)", () => {
    const rows = scoreFactors([
      base({ ticker: "CHEAP", ric: "C.SA", sector: "Energy", evEbitda: 4 }),
      base({ ticker: "EXPENSIVE", ric: "E.SA", sector: "Energy", evEbitda: 12 }),
    ]);
    const cheap = rows.find((r) => r.ticker === "CHEAP")!;
    const exp = rows.find((r) => r.ticker === "EXPENSIVE")!;
    expect(cheap.value).toBe(4);
    expect(exp.value).toBe(12);
    expect(cheap.valueRank!).toBeLessThan(exp.valueRank!);
  });

  it("compara o universo inteiro, não só o setor", () => {
    const energyCheap = base({
      ticker: "PETR4",
      ric: "PETR4.SA",
      sector: "Energy",
      evEbitda: 4,
    });
    const energyPeer = base({
      ticker: "PRIO3",
      ric: "PRIO3.SA",
      sector: "Energy",
      evEbitda: 6,
    });
    const retailExpensive = base({
      ticker: "LREN3",
      ric: "LREN3.SA",
      sector: "Retail",
      evEbitda: 14,
    });
    const all = scoreFactors([energyCheap, energyPeer, retailExpensive]);
    const onlyEnergy = scoreFactors([energyCheap, energyPeer]);
    const petrAll = all.find((r) => r.ticker === "PETR4")!;
    const petrEnergy = onlyEnergy.find((r) => r.ticker === "PETR4")!;
    expect(petrAll.value).toBeCloseTo(petrEnergy.value!, 8);
    expect(all.find((r) => r.ticker === "LREN3")!.valueRank!).toBeGreaterThan(
      petrAll.valueRank!
    );
  });

  it("não usa upside no fator Value", () => {
    const rows = scoreFactors([
      base({ ticker: "LOW", ric: "L.SA", sector: "Energy", upsidePct: 5 }),
      base({ ticker: "HIGH", ric: "H.SA", sector: "Energy", upsidePct: 200 }),
    ]);
    const low = rows.find((r) => r.ticker === "LOW")!;
    const high = rows.find((r) => r.ticker === "HIGH")!;
    expect(low.value).toBeCloseTo(high.value!, 8);
    expect(low.breakdown.some((b) => b.key === "upsidePct")).toBe(false);
  });

  it("ignora EV/EBITDA ≤ 0 no Value das não-financeiras", () => {
    const cheap = base({
      ticker: "CHEAP",
      ric: "C.SA",
      sector: "Energy",
      evEbitda: 4,
    });
    const expensive = base({
      ticker: "EXPENSIVE",
      ric: "E.SA",
      sector: "Energy",
      evEbitda: 12,
    });
    const loss = base({
      ticker: "LOSS",
      ric: "L.SA",
      sector: "Energy",
      evEbitda: -2,
    });

    const without = scoreFactors([cheap, expensive]);
    const withLoss = scoreFactors([cheap, expensive, loss]);
    const cheap0 = without.find((r) => r.ticker === "CHEAP")!;
    const cheap1 = withLoss.find((r) => r.ticker === "CHEAP")!;
    const lossRow = withLoss.find((r) => r.ticker === "LOSS")!;

    expect(cheap1.value).toBeCloseTo(cheap0.value!, 8);
    expect(lossRow.breakdown.find((b) => b.key === "evEbitda")?.z).toBeNull();
    expect(lossRow.breakdown.some((b) => b.key === "peFwd")).toBe(false);
    expect(cheap1.value!).toBeGreaterThan(lossRow.value ?? -Infinity);
  });

  it("carry usa só DY fwd e ignora o dividend yield do snapshot", () => {
    const rows = scoreFactors([
      base({
        ticker: "FWD",
        ric: "FWD.SA",
        sector: "Energy",
        dividendYield: 1,
        dyFwd: 9,
      }),
      base({
        ticker: "SNAP",
        ric: "SNAP.SA",
        sector: "Energy",
        dividendYield: 20,
        dyFwd: null,
      }),
    ]);
    const fwd = rows.find((r) => r.ticker === "FWD")!;
    const snap = rows.find((r) => r.ticker === "SNAP")!;
    expect(fwd.breakdown.find((b) => b.factor === "carry")?.key).toBe("dyFwd");
    expect(fwd.carryRank).toBe(1);
    expect(snap.carry).toBeNull();
  });

  it("banco usa só P/E fwd; demais usam só EV/EBITDA", () => {
    const bankCheap = base({
      ticker: "ITUB4",
      ric: "ITUB4.SA",
      sector: "Banks",
      peFwd: 6,
      evEbitda: 40,
    });
    const bankExp = base({
      ticker: "SANB11",
      ric: "SANB11.SA",
      sector: "Banks",
      peFwd: 12,
      evEbitda: 4,
    });
    const oilCheap = base({
      ticker: "PETR4",
      ric: "PETR4.SA",
      sector: "Energy",
      peFwd: 40,
      evEbitda: 3,
    });
    const oilExp = base({
      ticker: "PRIO3",
      ric: "PRIO3.SA",
      sector: "Energy",
      peFwd: 5,
      evEbitda: 10,
    });
    const rows = scoreFactors([bankCheap, bankExp, oilCheap, oilExp]);
    const itub = rows.find((r) => r.ticker === "ITUB4")!;
    const sanb = rows.find((r) => r.ticker === "SANB11")!;
    const petr = rows.find((r) => r.ticker === "PETR4")!;
    const prio = rows.find((r) => r.ticker === "PRIO3")!;

    expect(petr.valueRank).toBe(1);
    expect(itub.valueRank).toBe(2);
    expect(prio.valueRank).toBe(3);
    expect(sanb.valueRank).toBe(4);
    expect(itub.rankPool?.value).toBe(4);
    expect(petr.rankPool?.value).toBe(4);
    expect(itub.breakdown.filter((b) => b.factor === "value").map((b) => b.key)).toEqual([
      "peFwd",
    ]);
    expect(petr.breakdown.filter((b) => b.factor === "value").map((b) => b.key)).toEqual([
      "evEbitda",
    ]);
  });

  it("quality usa o retorno forward e ignora o ROIC do snapshot", () => {
    const bank = base({
      ticker: "ITUB4",
      ric: "ITUB4.SA",
      sector: "Banks",
      roe: 2,
      roic: 2,
      qualityReturn: 24.8,
      qualitySource: "roe",
    });
    const oil = base({
      ticker: "PETR4",
      ric: "PETR4.SA",
      sector: "Energy",
      roe: 40,
      roic: 99,
      qualityReturn: 20.97,
      qualitySource: "roic_calc",
    });
    const rows = scoreFactors([bank, oil]);
    const itub = rows.find((r) => r.ticker === "ITUB4")!;
    const petr = rows.find((r) => r.ticker === "PETR4")!;

    expect(itub.quality).toBe(24.8);
    expect(petr.quality).toBe(20.97);
    expect(itub.qualityRank).toBe(1);
    expect(itub.breakdown.filter((b) => b.factor === "quality").map((b) => b.key)).toEqual([
      "roe",
    ]);
    expect(petr.breakdown.filter((b) => b.factor === "quality").map((b) => b.key)).toEqual([
      "roic_calc",
    ]);
  });

  it("evolução da receita não entra no Quality", () => {
    const grow = base({
      ticker: "GROW3",
      ric: "GROW3.SA",
      sector: "Energy",
      roic: 12,
      revenueCagr: 30,
    });
    const slow = base({
      ticker: "SLOW3",
      ric: "SLOW3.SA",
      sector: "Energy",
      roic: 12,
      revenueCagr: 2,
    });
    const rows = scoreFactors([grow, slow]);
    const growQ = rows.find((r) => r.ticker === "GROW3")!.quality;
    const slowQ = rows.find((r) => r.ticker === "SLOW3")!.quality;
    expect(growQ).toBe(12);
    expect(slowQ).toBe(12);
    expect(
      rows.find((r) => r.ticker === "GROW3")!.breakdown.some((b) => b.key === "revenueCagr")
    ).toBe(false);
  });

  it("momentum usa só retorno 3M", () => {
    const high = base({
      ticker: "HOT3",
      ric: "HOT3.SA",
      sector: "Energy",
      ret3m: 20,
      ret6m: -40,
      epsRev4wPct: -50,
    });
    const low = base({
      ticker: "COLD3",
      ric: "COLD3.SA",
      sector: "Energy",
      ret3m: -5,
      ret6m: 40,
      epsRev4wPct: 50,
    });
    const rows = scoreFactors([high, low]);
    const hot = rows.find((r) => r.ticker === "HOT3")!;
    const cold = rows.find((r) => r.ticker === "COLD3")!;
    expect(hot.momentum!).toBeGreaterThan(cold.momentum!);
    expect(hot.breakdown.filter((b) => b.factor === "momentum").map((b) => b.key)).toEqual([
      "ret3m",
    ]);
  });
});

describe("latestForwardByRic", () => {
  it("escolhe as_of_date mais recente", () => {
    const map = latestForwardByRic([
      { ric: "X.SA", as_of_date: "2026-01-01", fiscal_year: 2026, eps_mean: 1, dps_mean: 1, pe_fwd: 10 },
      { ric: "X.SA", as_of_date: "2026-06-01", fiscal_year: 2026, eps_mean: 2, dps_mean: 1, pe_fwd: 9 },
    ]);
    expect(map.get("X.SA")?.pe_fwd).toBe(9);
  });
});

describe("latestFilledForward", () => {
  it("pega o DY do ano que tem valor, no mesmo dia", () => {
    const rows = [
      { ric: "PETR4.SA", as_of_date: "2026-10-16", fiscal_year: 2028, eps_mean: null, dps_mean: null, pe_fwd: 5.82, dy_fwd: null },
      { ric: "PETR4.SA", as_of_date: "2026-10-16", fiscal_year: 2026, eps_mean: null, dps_mean: null, pe_fwd: 4.35, dy_fwd: 8.72 },
      { ric: "PETR4.SA", as_of_date: "2026-10-10", fiscal_year: 2026, eps_mean: null, dps_mean: null, pe_fwd: 4.49, dy_fwd: 8.77 },
    ];
    const dy = latestFilledForward(rows, (r) => r.dy_fwd ?? null);
    expect(dy.get("PETR4.SA")?.fiscal_year).toBe(2026);
    expect(dy.get("PETR4.SA")?.dy_fwd).toBe(8.72);
    expect(latestForwardByRic(rows).get("PETR4.SA")?.pe_fwd).toBe(5.82);
  });
});

describe("roicCalcFormulaLines", () => {
  it("mostra a conta com a alíquota do consenso", () => {
    expect(
      roicCalcFormulaLines({
        ebit: 248_466_077_140,
        taxRate: 30.6,
        equity: 537_279_651_200,
        netDebt: 284_997_998_570,
      })
    ).toEqual([
      "EBIT × (1 − alíquota) ÷ (patrimônio + dívida líquida)",
      "248,5 bi × (1 − 30,6%) ÷ (537,3 bi + 285,0 bi)",
    ]);
  });

  it("usa 34% quando não há alíquota", () => {
    const lines = roicCalcFormulaLines({
      ebit: 6_359_946_880,
      taxRate: null,
      equity: 14_672_080_000,
      netDebt: 27_578_768_750,
    });
    expect(lines[1]).toBe("6,4 bi × (1 − 34%) ÷ (14,7 bi + 27,6 bi)");
    expect(lines[2]).toBe("Alíquota sem consenso: 34%.");
  });
});

describe("nearestFilledForward", () => {
  it("fica no FY1 quando os três anos têm retorno", () => {
    const rows = [
      { ric: "PETR4.SA", as_of_date: "2026-10-19", fiscal_year: 2028, eps_mean: null, dps_mean: null, quality_return_mean: 13.63 },
      { ric: "PETR4.SA", as_of_date: "2026-10-19", fiscal_year: 2027, eps_mean: null, dps_mean: null, quality_return_mean: 16.52 },
      { ric: "PETR4.SA", as_of_date: "2026-10-19", fiscal_year: 2026, eps_mean: null, dps_mean: null, quality_return_mean: 20.97 },
      { ric: "PETR4.SA", as_of_date: "2026-10-10", fiscal_year: 2026, eps_mean: null, dps_mean: null, quality_return_mean: 19 },
    ];
    const q = nearestFilledForward(rows, (r) => r.quality_return_mean ?? null);
    expect(q.get("PETR4.SA")?.fiscal_year).toBe(2026);
    expect(q.get("PETR4.SA")?.quality_return_mean).toBe(20.97);
  });
});

describe("buildFactorInputs", () => {
  it("faz join company + snapshot + forward", () => {
    const inputs = buildFactorInputs(
      [{ ticker: "VALE3", ric: "VALE3.SA", sector: "Materials", name: "Vale", gics_industry: null, updated_at: null }],
      [{
        ric: "VALE3.SA",
        as_of_date: "2026-07-01",
        last_price: 70,
        price_target: 80,
        rating_label: "Buy",
        upside_pct: 14,
        pe_ratio: 6,
        ev_ebitda: 4,
        dividend_yield: 8,
        revenue: 1,
        ebitda: 1,
        net_income: 1,
        roic: 10,
        roe: 20,
        day_volume: 1e6,
        analyst_count: 12,
        num_buys: 8,
        num_holds: 3,
        num_sells: 1,
      }],
      [{
        ric: "VALE3.SA",
        as_of_date: "2026-07-01",
        fiscal_year: 2026,
        eps_mean: 2,
        dps_mean: 1,
        pe_fwd: 5,
        dy_fwd: 9,
        eps_rev_4w_pct: 1.5,
      }],
      [
        { ric: "VALE3.SA", as_of_date: "2026-07-01", period_type: "ANNUAL", period_year: 2023, period_label: "2023", revenue: 100, ebitda: 1, net_income: 1 },
        { ric: "VALE3.SA", as_of_date: "2026-07-01", period_type: "ANNUAL", period_year: 2024, period_label: "2024", revenue: 120, ebitda: 1, net_income: 1 },
        { ric: "VALE3.SA", as_of_date: "2026-07-01", period_type: "ANNUAL", period_year: 2025, period_label: "2025", revenue: 144, ebitda: 1, net_income: 1 },
      ]
    );
    expect(inputs).toHaveLength(1);
    expect(inputs[0]!.ticker).toBe("VALE3");
    expect(inputs[0]!.peFwd).toBe(5);
    expect(inputs[0]!.epsRev4wPct).toBe(1.5);
    expect(inputs[0]!.analystCount).toBe(12);
    expect(inputs[0]!.roic).toBe(10);
    expect(inputs[0]!.revenueCagr).toBeCloseTo(20, 5);
  });

  it("usa roic_calc quando o ROIC do LSEG está vazio", () => {
    const inputs = buildFactorInputs(
      [{ ticker: "AZUL3", ric: "AZUL4.SA", sector: "Transportation", name: "Azul", gics_industry: null, updated_at: null }],
      [{
        ric: "AZUL4.SA",
        as_of_date: "2026-10-02",
        last_price: 5,
        price_target: null,
        rating_label: null,
        upside_pct: null,
        pe_ratio: null,
        ev_ebitda: null,
        dividend_yield: null,
        revenue: 1,
        ebitda: 1,
        net_income: 1,
        roic: null,
        roic_calc: 52.8264,
        roe: null,
        analyst_count: 4,
      }],
      []
    );
    expect(inputs[0]!.roic).toBeCloseTo(52.8264, 4);
  });

  it("não troca ROIC do LSEG por roic_calc", () => {
    const inputs = buildFactorInputs(
      [{ ticker: "VALE3", ric: "VALE3.SA", sector: "Materials", name: "Vale", gics_industry: null, updated_at: null }],
      [{
        ric: "VALE3.SA",
        as_of_date: "2026-07-01",
        last_price: 70,
        price_target: 80,
        rating_label: "Buy",
        upside_pct: 14,
        pe_ratio: 6,
        ev_ebitda: 4,
        dividend_yield: 8,
        revenue: 1,
        ebitda: 1,
        net_income: 1,
        roic: 10,
        roic_calc: 99,
        roe: 20,
        analyst_count: 12,
      }],
      []
    );
    expect(inputs[0]!.roic).toBe(10);
    expect(inputs[0]!.qualityReturn).toBeNull();
  });

  it("quality do screening vem do FY1, não do snapshot", () => {
    const inputs = buildFactorInputs(
      [{ ticker: "PETR4", ric: "PETR4.SA", sector: "Energy", name: "Petrobras", gics_industry: null, updated_at: null }],
      [{
        ric: "PETR4.SA",
        as_of_date: "2026-10-19",
        last_price: 57,
        price_target: null,
        rating_label: null,
        upside_pct: null,
        pe_ratio: 6,
        ev_ebitda: 4,
        dividend_yield: 6,
        revenue: 1,
        ebitda: 1,
        net_income: 1,
        roic: null,
        roic_calc: 14.06,
        roe: 38,
        analyst_count: 12,
      }],
      [
        {
          ric: "PETR4.SA",
          as_of_date: "2026-10-19",
          fiscal_year: 2028,
          eps_mean: 1,
          dps_mean: null,
          quality_return_mean: 13.63,
          quality_return_source: "roic_calc",
        },
        {
          ric: "PETR4.SA",
          as_of_date: "2026-10-19",
          fiscal_year: 2026,
          eps_mean: 1,
          dps_mean: null,
          quality_return_mean: 20.97,
          quality_return_source: "roic_calc",
          ebit_mean: 248_466_077_140,
          tax_rate_mean: 30.6,
          equity_mean: 537_279_651_200,
          net_debt_mean: 284_997_998_570,
        },
      ]
    );
    expect(inputs[0]!.qualityReturn).toBe(20.97);
    expect(inputs[0]!.qualitySource).toBe("roic_calc");
    expect(inputs[0]!.roicEbit).toBe(248_466_077_140);
    expect(inputs[0]!.roicTaxRate).toBe(30.6);
    expect(inputs[0]!.roic).toBeCloseTo(14.06, 2);
  });

  it("P/E fwd do value vem do FY1", () => {
    const inputs = buildFactorInputs(
      [{ ticker: "ITUB4", ric: "ITUB4.SA", sector: "Banks", name: "Itau", gics_industry: null, updated_at: null }],
      [{
        ric: "ITUB4.SA",
        as_of_date: "2026-10-19",
        last_price: 48,
        price_target: null,
        rating_label: null,
        upside_pct: null,
        pe_ratio: 10,
        ev_ebitda: null,
        dividend_yield: 5,
        revenue: 1,
        ebitda: 1,
        net_income: 1,
        roic: null,
        roe: 24,
        analyst_count: 12,
      }],
      [
        { ric: "ITUB4.SA", as_of_date: "2026-10-19", fiscal_year: 2028, eps_mean: 1, dps_mean: null, pe_fwd: 8.75 },
        { ric: "ITUB4.SA", as_of_date: "2026-10-19", fiscal_year: 2026, eps_mean: 1, dps_mean: null, pe_fwd: 10.55 },
      ]
    );
    expect(inputs[0]!.peFwd).toBe(10.55);
  });

  it("DY fwd do carry vem do FY1", () => {
    const inputs = buildFactorInputs(
      [{ ticker: "PETR4", ric: "PETR4.SA", sector: "Energy", name: "Petrobras", gics_industry: null, updated_at: null }],
      [{
        ric: "PETR4.SA",
        as_of_date: "2026-10-19",
        last_price: 57,
        price_target: null,
        rating_label: null,
        upside_pct: null,
        pe_ratio: 4,
        ev_ebitda: 3,
        dividend_yield: 6,
        revenue: 1,
        ebitda: 1,
        net_income: 1,
        roic: 14,
        roe: 30,
        analyst_count: 12,
      }],
      [
        { ric: "PETR4.SA", as_of_date: "2026-10-19", fiscal_year: 2027, eps_mean: 1, dps_mean: 1, dy_fwd: 7.1 },
        { ric: "PETR4.SA", as_of_date: "2026-10-19", fiscal_year: 2026, eps_mean: 1, dps_mean: 1, dy_fwd: 8.72 },
      ]
    );
    expect(inputs[0]!.dyFwd).toBe(8.72);
  });

  it("EV/EBITDA do value vem do FY1 e ignora o snapshot", () => {
    const inputs = buildFactorInputs(
      [{ ticker: "LREN3", ric: "LREN3.SA", sector: "Retail", name: "Renner", gics_industry: null, updated_at: null }],
      [{
        ric: "LREN3.SA",
        as_of_date: "2026-10-19",
        last_price: 15,
        price_target: null,
        rating_label: null,
        upside_pct: null,
        pe_ratio: 9,
        ev_ebitda: 3.6,
        dividend_yield: 4,
        revenue: 1,
        ebitda: 1,
        net_income: 1,
        roic: 13,
        roe: 16,
        analyst_count: 12,
      }],
      [
        { ric: "LREN3.SA", as_of_date: "2026-10-19", fiscal_year: 2028, eps_mean: 1, dps_mean: null, ev_ebitda_mean: 5.1 },
        { ric: "LREN3.SA", as_of_date: "2026-10-19", fiscal_year: 2026, eps_mean: 1, dps_mean: null, ev_ebitda_mean: 4.2 },
      ]
    );
    expect(inputs[0]!.evEbitda).toBe(4.2);
  });

  it("usa day_volume do snapshot anterior se o mais recente vier vazio", () => {
    const company = {
      ticker: "PETR4",
      ric: "PETR4.SA",
      sector: "Energy",
      name: "Petrobras",
      gics_industry: null,
      updated_at: null,
    };
    const baseSnap = {
      ric: "PETR4.SA",
      last_price: 48,
      price_target: 56,
      rating_label: "Buy",
      upside_pct: 16,
      pe_ratio: 6,
      ev_ebitda: 4,
      dividend_yield: 8,
      revenue: 1,
      ebitda: 1,
      net_income: 1,
      roic: 10,
      roe: 20,
      analyst_count: 12,
    };
    const inputs = buildFactorInputs(
      [company],
      [
        { ...baseSnap, as_of_date: "2026-09-17", day_volume: 23_808_400 },
        { ...baseSnap, as_of_date: "2026-09-18", day_volume: null },
      ],
      []
    );
    expect(inputs).toHaveLength(1);
    expect(inputs[0]!.asOfDate).toBe("2026-09-18");
    expect(inputs[0]!.dayVolume).toBe(23_808_400);
    expect(inputs[0]!.revenueCagr).toBeNull();
  });
});
