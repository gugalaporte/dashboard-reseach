import "server-only";

import { getResearchSupabase, hasResearchServiceKey } from "./supabase-research";
import { fetchAllRows } from "./supabase-page";
import { loadForward, loadSnapshots } from "./factor-queries";
import { buildFactorInputs } from "./factor-build";
import {
  DEFAULT_ELIGIBILITY,
  DEFAULT_WEIGHT_PCT,
  minVolumeForTop,
  scoreFactors,
  weightsFromPct,
} from "./factor-scoring";
import {
  buildPortfolioWeeks,
  rebalanceDates,
  summarizeTickers,
  type DayRanking,
  type PortfolioWeek,
  type TickerStat,
} from "./factor-history";
import {
  computeReturns,
  priceOnOrBefore,
  type PricePoint,
  type ReturnsResult,
} from "./factor-returns";
import type { LsegCompanyRow, LsegHistoricalSeriesRow } from "./lseg-transform";

export const CYCLE_START = "2026-04-01";
export const TOP_N = 20;
/** Mínimo de papéis elegíveis para a data valer como rebalanceamento. */
export const MIN_UNIVERSE = 30;
const IBOV_RIC = ".BVSP";

export type PortfolioHistory = {
  from: string;
  topN: number;
  weeks: PortfolioWeek[];
  tickers: TickerStat[];
  /** Datas sem dados suficientes para montar a carteira. */
  skipped: { date: string; eligible: number }[];
  returns: ReturnsResult;
};

type Db = ReturnType<typeof getResearchSupabase>;

/** Preço do Ibovespa (market_prices) a partir de uma data. */
async function loadIbovSeries(db: Db, since: string): Promise<PricePoint[]> {
  const rows = await fetchAllRows<{ trade_date: string; value: number | string | null }>(
    (a, b) =>
      db
        .from("market_prices")
        .select("trade_date,value")
        .eq("ric", IBOV_RIC)
        .gte("trade_date", since)
        .order("trade_date")
        .range(a, b)
  );
  return rows
    .map((r) => ({ date: r.trade_date.slice(0, 10), price: Number(r.value) }))
    .filter((p) => Number.isFinite(p.price));
}

/** Recalcula o ranking como ele era em cada data de rebalanceamento. */
export async function loadPortfolioHistory(
  from: string = CYCLE_START,
  n: number = TOP_N
): Promise<PortfolioHistory> {
  if (!hasResearchServiceKey()) {
    throw new Error("SUPABASE_RESEARCH_SERVICE_KEY não configurada.");
  }
  const db = getResearchSupabase();

  // Estimativas podem ter sido publicadas antes do início do ciclo: pega 30 dias antes.
  const forwardSince = new Date(`${from}T00:00:00Z`);
  forwardSince.setUTCDate(forwardSince.getUTCDate() - 30);

  const [companies, snapshots, forward, historical, ibovSeries] = await Promise.all([
    fetchAllRows<LsegCompanyRow>((a, b) =>
      db
        .from("companies")
        .select("ticker,ric,sector,name,gics_industry,updated_at,in_portfolio")
        .order("ric")
        .range(a, b)
    ),
    loadSnapshots(db, from),
    loadForward(db, forwardSince.toISOString().slice(0, 10)),
    fetchAllRows<LsegHistoricalSeriesRow>((a, b) =>
      db
        .from("historical_series")
        .select("ric,as_of_date,period_type,period_year,revenue")
        .eq("period_type", "ANNUAL")
        .not("revenue", "is", null)
        .order("ric")
        .order("period_year")
        .range(a, b)
    ),
    loadIbovSeries(db, from),
  ]);

  const dates = rebalanceDates(snapshots.map((s) => s.as_of_date ?? "").filter(Boolean));
  const weights = weightsFromPct(DEFAULT_WEIGHT_PCT);

  const days: DayRanking[] = dates.map((date) => {
    // Só o que existia até a data: evita "olhar o futuro".
    const inputs = buildFactorInputs(
      companies,
      snapshots.filter((s) => (s.as_of_date ?? "") <= date),
      forward.filter((f) => (f.as_of_date ?? "") <= date),
      historical
    );
    const cfg = { ...DEFAULT_ELIGIBILITY, minDayVolume: minVolumeForTop(inputs) };
    const ranked = scoreFactors(inputs, cfg, weights)
      .filter((r) => r.eligible && r.score != null)
      .map((r) => ({ ticker: r.ticker, ric: r.ric, score: r.score as number }));
    return { date, ranked };
  });

  // Datas com poucos elegíveis têm dado incompleto (ex.: sem estimativas ou sem
  // cobertura de analistas). Ficam de fora para não gerar entradas/saídas falsas.
  const valid = days.filter((d) => d.ranked.length >= MIN_UNIVERSE);
  const skipped = days
    .filter((d) => d.ranked.length < MIN_UNIVERSE)
    .map((d) => ({ date: d.date, eligible: d.ranked.length }));

  const weeks = buildPortfolioWeeks(valid, n);

  // Preço de cada papel = fechamento do snapshot (mesma regra de lseg-series).
  const priceByRic = new Map<string, PricePoint[]>();
  for (const s of snapshots) {
    const px = s.price_close ?? s.last_price;
    if (px == null || !s.as_of_date) continue;
    const list = priceByRic.get(s.ric) ?? [];
    list.push({ date: s.as_of_date, price: Number(px) });
    priceByRic.set(s.ric, list);
  }
  const returns = computeReturns(
    weeks,
    (ric, date) => priceOnOrBefore(priceByRic.get(ric), date),
    (date) => priceOnOrBefore(ibovSeries, date)
  );

  const tickers = summarizeTickers(weeks).map((t) => ({
    ...t,
    returnPct: returns.byTicker[t.ticker] ?? null,
  }));
  return { from, topN: n, weeks, tickers, skipped, returns };
}
