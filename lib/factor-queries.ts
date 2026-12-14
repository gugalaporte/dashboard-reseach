import "server-only";

import { getResearchSupabase, hasResearchServiceKey } from "./supabase-research";
import { fetchAllRows } from "./supabase-page";
import type {
  LsegCompanyRow,
  LsegDailySnapshotRow,
  LsegForwardEstimateRow,
  LsegHistoricalSeriesRow,
} from "./lseg-transform";
import {
  DEFAULT_ELIGIBILITY,
  DEFAULT_WEIGHT_PCT,
  minVolumeForTop,
  scoreFactors,
  weightsFromPct,
  type FactorEligibility,
  type FactorRow,
  type FactorWeightPct,
} from "./factor-scoring";
import { buildFactorInputs } from "./factor-build";

const SNAPSHOT_BASE =
  "ric,as_of_date,last_price,price_close,roe,roic,roic_calc,net_margin,ebitda_margin,current_ratio,net_debt_ebitda,pe_ratio,pb_ratio,ev_ebitda,upside_pct,ret_3m,ret_6m,dividend_yield,market_cap,day_volume,num_buys,num_holds,num_sells";

const FORWARD_BASE =
  "ric,as_of_date,fiscal_year,pe_fwd,dy_fwd,quality_return_mean,quality_return_source,ebit_mean,tax_rate_mean,equity_mean,net_debt_mean,ev_ebitda_mean";

export type FactorPayload = {
  asOfDate: string | null;
  eligibility: FactorEligibility;
  weights: FactorWeightPct;
  rows: FactorRow[];
  sectors: string[];
};

type ResearchDb = ReturnType<typeof getResearchSupabase>;

// `since` (opcional): só datas a partir dela. Ordem fixa evita perder/repetir linhas
// entre páginas.
export async function loadSnapshots(db: ResearchDb, since?: string) {
  const page = (cols: string) => (from: number, to: number) => {
    let q = db.from("daily_snapshot").select(cols);
    if (since) q = q.gte("as_of_date", since);
    return q.order("as_of_date").order("ric").range(from, to);
  };
  try {
    return await fetchAllRows<LsegDailySnapshotRow>(page(`${SNAPSHOT_BASE},analyst_count`));
  } catch {
    console.warn("[factors] analyst_count indisponível, usando num_buys/holds/sells");
    return fetchAllRows<LsegDailySnapshotRow>(page(SNAPSHOT_BASE));
  }
}

export async function loadForward(db: ResearchDb, since?: string) {
  const page = (cols: string) => (from: number, to: number) => {
    let q = db.from("forward_estimates").select(cols);
    if (since) q = q.gte("as_of_date", since);
    return q.order("as_of_date").order("ric").order("fiscal_year").range(from, to);
  };
  try {
    return await fetchAllRows<LsegForwardEstimateRow>(page(`${FORWARD_BASE},eps_rev_4w_pct`));
  } catch {
    console.warn("[factors] eps_rev_4w_pct indisponível");
    return fetchAllRows<LsegForwardEstimateRow>(page(FORWARD_BASE));
  }
}

/** Carrega dados LSEG e calcula ranking (somente leitura). */
export async function loadFactorRanking(
  eligibility: FactorEligibility = DEFAULT_ELIGIBILITY,
  weightPct: FactorWeightPct = DEFAULT_WEIGHT_PCT,
  options?: { autoMinVolume?: boolean }
): Promise<FactorPayload> {
  if (!hasResearchServiceKey()) {
    throw new Error(
      "SUPABASE_RESEARCH_SERVICE_KEY não configurada — necessária para ler tabelas LSEG."
    );
  }

  const db = getResearchSupabase();
  const [companies, snapshots, forward, historical] = await Promise.all([
    fetchAllRows<LsegCompanyRow>((from, to) =>
      db
        .from("companies")
        .select("ticker,ric,sector,name,gics_industry,updated_at,in_portfolio")
        .range(from, to)
    ),
    loadSnapshots(db),
    loadForward(db),
    fetchAllRows<LsegHistoricalSeriesRow>((from, to) =>
      db
        .from("historical_series")
        .select("ric,as_of_date,period_type,period_year,revenue")
        .eq("period_type", "ANNUAL")
        .not("revenue", "is", null)
        .range(from, to)
    ),
  ]);

  const inputs = buildFactorInputs(companies, snapshots, forward, historical);
  const applied = options?.autoMinVolume
    ? { ...eligibility, minDayVolume: minVolumeForTop(inputs) }
    : eligibility;
  const rows = scoreFactors(inputs, applied, weightsFromPct(weightPct));

  let asOfDate: string | null = null;
  for (const r of rows) {
    if (r.asOfDate && (!asOfDate || r.asOfDate > asOfDate)) asOfDate = r.asOfDate;
  }

  const sectors = [
    ...new Set(rows.map((r) => r.sector).filter((s): s is string => !!s?.trim())),
  ].sort();

  return { asOfDate, eligibility: applied, weights: weightPct, rows, sectors };
}
