import "server-only";

import { getResearchSupabase, hasResearchServiceKey } from "./supabase-research";
import { fetchAllRows } from "./supabase-page";
import {
  loadAnnualRevenue,
  loadForward,
  loadSnapshotPrices,
  loadSnapshotsOnDates,
} from "./factor-queries";
import { shiftIsoDate } from "./iso-date";
import { lastCompletedYear } from "./revenue-cagr";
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
import { computeDailyQuota, type FundSimResult } from "./factor-fund-sim";
import type { LsegCompanyRow } from "./lseg-transform";

export const CYCLE_START = "2026-01-01";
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
  /** Cota diária do fundo simulado (rebalance semanal). */
  fund: FundSimResult;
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

  // 1) Preços leves → calendário e cota diária.
  // 2) Métricas completas só nas datas de rebalance (não o histórico inteiro).
  const forwardSince = shiftIsoDate(from, -30);
  const minYear = lastCompletedYear(from) - 3;

  const companies = await fetchAllRows<LsegCompanyRow>((a, b) =>
    db
      .from("companies")
      .select("ticker,ric,sector,name,gics_industry,updated_at,in_portfolio,ibovespa")
      .order("ric")
      .range(a, b)
  );
  const priceRows = await loadSnapshotPrices(db, from);
  const dates = rebalanceDates(priceRows.map((s) => s.as_of_date ?? "").filter(Boolean));
  const snapshots = await loadSnapshotsOnDates(db, dates);
  const forward = await loadForward(db, forwardSince);
  const historical = await loadAnnualRevenue(db, minYear);
  const ibovSeries = await loadIbovSeries(db, from);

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

  const priceByRic = new Map<string, PricePoint[]>();
  for (const s of priceRows) {
    const px = s.price_close ?? s.last_price;
    if (px == null || !s.as_of_date) continue;
    const list = priceByRic.get(s.ric) ?? [];
    list.push({ date: s.as_of_date, price: Number(px) });
    priceByRic.set(s.ric, list);
  }
  const priceOf = (ric: string, date: string) =>
    priceOnOrBefore(priceByRic.get(ric), date);
  const ibovOf = (date: string) => priceOnOrBefore(ibovSeries, date);

  const returns = computeReturns(weeks, priceOf, ibovOf);

  const tradingDates =
    ibovSeries.length > 0
      ? ibovSeries.map((p) => p.date)
      : [...new Set([...priceByRic.values()].flatMap((s) => s.map((p) => p.date)))].sort();

  const fund = computeDailyQuota(weeks, tradingDates, priceOf, ibovOf);

  const tickers = summarizeTickers(weeks).map((t) => ({
    ...t,
    returnPct: returns.byTicker[t.ticker] ?? null,
  }));
  return { from, topN: n, weeks, tickers, skipped, returns, fund };
}
