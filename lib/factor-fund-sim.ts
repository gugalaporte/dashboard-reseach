// Simula a Top N como um fundo: cota inicial, variação diária, rebalance semanal.
import type { PortfolioWeek } from "./factor-history";
import { change, type PriceLookup } from "./factor-returns";

export const INITIAL_QUOTA = 1;

export type QuotaPoint = {
  date: string;
  quota: number;
  ibovQuota: number | null;
};

export type FundSimResult = {
  initialQuota: number;
  /** Cota em cada dia útil (ordem crescente). */
  series: QuotaPoint[];
  returnPct: number | null;
  ibovReturnPct: number | null;
};

/** Carteira vigente no fechamento de `asOf` (último rebalanceamento com data <= asOf). */
export function membersAsOf(weeks: PortfolioWeek[], asOf: string) {
  let members = weeks[0]?.members ?? [];
  for (const w of weeks) {
    if (w.date <= asOf) members = w.members;
    else break;
  }
  return members;
}

/** Retorno médio (peso igual) dos papéis entre duas datas. */
function equalWeightReturn(
  members: { ric: string; ticker: string }[],
  from: string,
  to: string,
  priceOf: PriceLookup
): number | null {
  const rets: number[] = [];
  for (const m of members) {
    const r = change(priceOf(m.ric, from), priceOf(m.ric, to));
    if (r != null) rets.push(r);
  }
  if (rets.length === 0) return null;
  return rets.reduce((a, b) => a + b, 0) / rets.length;
}

/**
 * Cota diária: a carteira da data de rebalanceamento R vale de R até o dia
 * anterior ao próximo rebalanceamento. No dia do próximo rebalance, o retorno
 * do dia ainda usa a carteira antiga; a nova vale a partir do dia seguinte.
 */
export function computeDailyQuota(
  weeks: PortfolioWeek[],
  tradingDates: string[],
  priceOf: PriceLookup,
  ibovOf: (date: string) => number | null,
  initialQuota: number = INITIAL_QUOTA
): FundSimResult {
  if (weeks.length === 0 || tradingDates.length === 0) {
    return { initialQuota, series: [], returnPct: null, ibovReturnPct: null };
  }

  // Depois do último rebalance a carteira continua marcada a mercado todo pregão.
  const start = weeks[0].date;
  const days = tradingDates.filter((d) => d >= start);
  if (days.length === 0) {
    return { initialQuota, series: [], returnPct: null, ibovReturnPct: null };
  }

  let quota = initialQuota;
  let ibovQuota: number | null = initialQuota;
  const series: QuotaPoint[] = [{ date: days[0], quota, ibovQuota }];

  for (let i = 1; i < days.length; i++) {
    const prev = days[i - 1];
    const d = days[i];
    // Retorno do dia `d` usa a carteira vigente no fechamento do dia anterior.
    const members = membersAsOf(weeks, prev);
    const ret = equalWeightReturn(members, prev, d, priceOf);
    quota *= 1 + (ret ?? 0);

    const ib = change(ibovOf(prev), ibovOf(d));
    ibovQuota = ibovQuota != null && ib != null ? ibovQuota * (1 + ib) : null;
    series.push({ date: d, quota, ibovQuota });
  }

  const last = series.at(-1)!;
  return {
    initialQuota,
    series,
    returnPct: ((last.quota / initialQuota) - 1) * 100,
    ibovReturnPct:
      last.ibovQuota != null ? ((last.ibovQuota / initialQuota) - 1) * 100 : null,
  };
}
