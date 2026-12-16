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
import { shiftIsoDate } from "./iso-date";
import { lastCompletedYear } from "./revenue-cagr";

export { shiftIsoDate } from "./iso-date";

const SNAPSHOT_BASE =
  "ric,as_of_date,last_price,price_close,roe,roic,roic_calc,net_margin,ebitda_margin,current_ratio,net_debt_ebitda,pe_ratio,pb_ratio,ev_ebitda,upside_pct,ret_3m,ret_6m,dividend_yield,market_cap,day_volume,num_buys,num_holds,num_sells";

const FORWARD_BASE =
  "ric,as_of_date,fiscal_year,pe_fwd,dy_fwd,quality_return_mean,quality_return_source,ebit_mean,tax_rate_mean,equity_mean,net_debt_mean,ev_ebitda_mean";

/** Quantos pregões atrás tentar até achar snapshot (feriado/atraso). */
const SNAP_LOOKBACK = 12;
/** Dias de estimativas recentes para o screening. */
const SCREEN_FWD_DAYS = 45;

export type FactorPayload = {
  asOfDate: string | null;
  eligibility: FactorEligibility;
  weights: FactorWeightPct;
  rows: FactorRow[];
  sectors: string[];
};

type ResearchDb = ReturnType<typeof getResearchSupabase>;

// Colunas opcionais: se faltarem, não insistimos a cada request.
let useAnalystCount = true;
let useEpsRev4w = true;
/** Última data que já retornou linhas — próximo request tenta ela primeiro. */
let lastKnownSnapDate: string | null = null;

function isMissingColumn(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /column|does not exist|schema cache|Could not find/i.test(msg);
}

function snapshotCols() {
  return useAnalystCount ? `${SNAPSHOT_BASE},analyst_count` : SNAPSHOT_BASE;
}

function forwardCols() {
  return useEpsRev4w ? `${FORWARD_BASE},eps_rev_4w_pct` : FORWARD_BASE;
}

/** Uma data exata — evita ordenar a tabela inteira. */
export async function fetchSnapshotsOnDate(
  db: ResearchDb,
  date: string
): Promise<LsegDailySnapshotRow[]> {
  const run = async (cols: string) => {
    const { data, error } = await db
      .from("daily_snapshot")
      .select(cols)
      .eq("as_of_date", date);
    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as LsegDailySnapshotRow[];
  };

  try {
    return await run(snapshotCols());
  } catch (err) {
    if (!useAnalystCount || !isMissingColumn(err)) throw err;
    useAnalystCount = false;
    console.warn("[factors] analyst_count indisponível, usando num_buys/holds/sells");
    return run(SNAPSHOT_BASE);
  }
}

/**
 * Screening: acha o pregão mais recente (hoje → para trás) e traz
 * alguns dias antes só para preencher day_volume quando o último veio vazio.
 */
export async function loadScreeningSnapshots(db: ResearchDb): Promise<LsegDailySnapshotRow[]> {
  const today = new Date().toISOString().slice(0, 10);
  // Tenta a data que já funcionou (1 query). Sem isso, cada dia vazio
  // pode seq-scan a tabela inteira (~1 min) e estourar o timeout.
  const candidates: string[] = [];
  if (lastKnownSnapDate) candidates.push(lastKnownSnapDate);
  for (let i = 0; i < SNAP_LOOKBACK; i++) {
    const d = shiftIsoDate(today, -i);
    if (!candidates.includes(d)) candidates.push(d);
  }

  let latest: string | null = null;
  let latestRows: LsegDailySnapshotRow[] = [];
  for (const d of candidates) {
    const rows = await fetchSnapshotsOnDate(db, d);
    if (rows.length > 0) {
      latest = d;
      latestRows = rows;
      lastKnownSnapDate = d;
      break;
    }
  }
  if (!latest) return [];

  // Um dia a mais só para day_volume — se falhar, segue com o último pregão.
  try {
    const prev = await fetchSnapshotsOnDate(db, shiftIsoDate(latest, -1));
    return [...prev, ...latestRows];
  } catch (err) {
    console.warn("[factors] snapshot do dia anterior falhou", err);
    return latestRows;
  }
}

const PRICE_COLS = "ric,as_of_date,price_close,last_price";

/**
 * Só preços (leve). Usado na cota diária / retornos da carteira.
 * `since` opcional. Ordem fixa evita perder/repetir linhas entre páginas.
 */
export async function loadSnapshotPrices(db: ResearchDb, since?: string) {
  return fetchAllRows<LsegDailySnapshotRow>((from, to) => {
    let q = db.from("daily_snapshot").select(PRICE_COLS);
    if (since) q = q.gte("as_of_date", since);
    return q.order("as_of_date").order("ric").range(from, to);
  });
}

// Snapshots completos desde `since` (pesado — preferir fetchSnapshotsOnDate).
export async function loadSnapshots(db: ResearchDb, since?: string) {
  const page = (cols: string) => (from: number, to: number) => {
    let q = db.from("daily_snapshot").select(cols);
    if (since) q = q.gte("as_of_date", since);
    return q.order("as_of_date").order("ric").range(from, to);
  };

  try {
    return await fetchAllRows<LsegDailySnapshotRow>(page(snapshotCols()));
  } catch (err) {
    if (!useAnalystCount || !isMissingColumn(err)) throw err;
    useAnalystCount = false;
    console.warn("[factors] analyst_count indisponível, usando num_buys/holds/sells");
    return fetchAllRows<LsegDailySnapshotRow>(page(SNAPSHOT_BASE));
  }
}

/** Métricas completas só nas datas de rebalance (bem menos I/O que o histórico inteiro). */
export async function loadSnapshotsOnDates(db: ResearchDb, dates: string[]) {
  const out: LsegDailySnapshotRow[] = [];
  for (const d of dates) {
    out.push(...(await fetchSnapshotsOnDate(db, d)));
  }
  return out;
}

export async function loadForward(db: ResearchDb, since?: string) {
  const page = (cols: string) => (from: number, to: number) => {
    let q = db.from("forward_estimates").select(cols);
    if (since) q = q.gte("as_of_date", since);
    return q.order("as_of_date").order("ric").order("fiscal_year").range(from, to);
  };

  try {
    return await fetchAllRows<LsegForwardEstimateRow>(page(forwardCols()));
  } catch (err) {
    if (!useEpsRev4w || !isMissingColumn(err)) throw err;
    useEpsRev4w = false;
    console.warn("[factors] eps_rev_4w_pct indisponível");
    return fetchAllRows<LsegForwardEstimateRow>(page(FORWARD_BASE));
  }
}

/** Receita anual para CAGR (só anos recentes; ordenado para paginar certo). */
export async function loadAnnualRevenue(db: ResearchDb, minYear: number) {
  return fetchAllRows<LsegHistoricalSeriesRow>((from, to) =>
    db
      .from("historical_series")
      .select("ric,as_of_date,period_type,period_year,revenue")
      .eq("period_type", "ANNUAL")
      .gte("period_year", minYear)
      .not("revenue", "is", null)
      .order("ric")
      .order("period_year")
      .range(from, to)
  );
}

async function loadCompanies(db: ResearchDb) {
  return fetchAllRows<LsegCompanyRow>((from, to) =>
    db
      .from("companies")
      .select("ticker,ric,sector,name,gics_industry,updated_at,in_portfolio,ibovespa")
      .order("ric")
      .range(from, to)
  );
}

/** Evita martelar o banco em reload (dev) enquanto o índice não existe. */
let screenCache: { key: string; at: number; payload: FactorPayload } | null = null;
const SCREEN_CACHE_MS = 60_000;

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

  const cacheKey = JSON.stringify({
    eligibility,
    weightPct,
    auto: Boolean(options?.autoMinVolume),
  });
  if (screenCache && screenCache.key === cacheKey && Date.now() - screenCache.at < SCREEN_CACHE_MS) {
    return screenCache.payload;
  }

  const db = getResearchSupabase();

  // Sequencial: em paralelo o PostgREST estoura statement_timeout
  // com daily_snapshot inchada pelo histórico da Top 20.
  const companies = await loadCompanies(db);
  const snapshots = await loadScreeningSnapshots(db);

  let maxAsOf: string | null = null;
  for (const s of snapshots) {
    if (s.as_of_date && (!maxAsOf || s.as_of_date > maxAsOf)) maxAsOf = s.as_of_date.slice(0, 10);
  }
  if (maxAsOf) lastKnownSnapDate = maxAsOf;
  const fwdSince = shiftIsoDate(maxAsOf ?? new Date().toISOString().slice(0, 10), -SCREEN_FWD_DAYS);

  let forward: LsegForwardEstimateRow[] = [];
  try {
    forward = await loadForward(db, fwdSince);
  } catch (err) {
    console.warn("[factors] forward_estimates falhou; ranking sem estimativas", err);
  }

  let historical: LsegHistoricalSeriesRow[] = [];
  try {
    historical = await loadAnnualRevenue(db, lastCompletedYear(maxAsOf) - 3);
  } catch (err) {
    console.warn("[factors] historical_series falhou; ranking sem CAGR", err);
  }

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

  const payload = { asOfDate, eligibility: applied, weights: weightPct, rows, sectors };
  screenCache = { key: cacheKey, at: Date.now(), payload };
  return payload;
}
