// Rentabilidade da carteira Top N: peso igual, retorno de preço entre rebalanceamentos.
import type { PortfolioWeek } from "./factor-history";

export type PricePoint = { date: string; price: number };

/** Último preço com data <= date. A série deve vir em ordem crescente de data. */
export function priceOnOrBefore(series: PricePoint[] | undefined, date: string): number | null {
  if (!series) return null;
  let found: number | null = null;
  for (const p of series) {
    if (p.date > date) break;
    found = p.price;
  }
  return found;
}

export type PeriodReturn = {
  from: string;
  to: string;
  /** Retorno médio dos papéis (peso igual). Null se nenhum tinha preço. */
  ret: number | null;
  /** Quantos papéis entraram na média e quantos havia na carteira. */
  counted: number;
  total: number;
  ibov: number | null;
};

export type CumulativePoint = { date: string; portfolio: number; ibov: number | null };

export type ReturnsResult = {
  periods: PeriodReturn[];
  cumulative: CumulativePoint[];
  /** Retorno composto de cada papel enquanto esteve na carteira (%). */
  byTicker: Record<string, number>;
};

export type PriceLookup = (ric: string, date: string) => number | null;

export function change(p0: number | null, p1: number | null): number | null {
  if (p0 == null || p1 == null || p0 <= 0 || p1 <= 0) return null;
  return p1 / p0 - 1;
}

/**
 * Carteira de cada data é mantida até a próxima.
 * priceOf(ric, date) e ibovOf(date) devolvem o preço naquela data (ou null).
 */
export function computeReturns(
  weeks: PortfolioWeek[],
  priceOf: (ric: string, date: string) => number | null,
  ibovOf: (date: string) => number | null
): ReturnsResult {
  const periods: PeriodReturn[] = [];
  const cumulative: CumulativePoint[] = [];
  const growth: Record<string, number> = {};
  let port = 1;
  let ibov: number | null = 1;
  if (weeks.length > 0) cumulative.push({ date: weeks[0].date, portfolio: 1, ibov: 1 });

  for (let i = 0; i + 1 < weeks.length; i++) {
    const { date: from, members } = weeks[i];
    const to = weeks[i + 1].date;
    const rets: number[] = [];
    for (const m of members) {
      const r = change(priceOf(m.ric, from), priceOf(m.ric, to));
      if (r == null) continue;
      rets.push(r);
      growth[m.ticker] = (growth[m.ticker] ?? 1) * (1 + r);
    }
    const ret = rets.length > 0 ? rets.reduce((a, b) => a + b, 0) / rets.length : null;
    const ib = change(ibovOf(from), ibovOf(to));
    periods.push({ from, to, ret, counted: rets.length, total: members.length, ibov: ib });

    port *= 1 + (ret ?? 0);
    ibov = ibov != null && ib != null ? ibov * (1 + ib) : null;
    cumulative.push({ date: to, portfolio: port, ibov });
  }

  const byTicker: Record<string, number> = {};
  for (const [t, g] of Object.entries(growth)) byTicker[t] = (g - 1) * 100;
  return { periods, cumulative, byTicker };
}
