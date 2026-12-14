// Carteira Top N do Screening, rebalanceada semana a semana.
// Funções puras: recebem o ranking de cada data e devolvem o que entrou e saiu.

export type RankedName = { ticker: string; ric: string; score: number };

export type DayRanking = { date: string; ranked: RankedName[] };

export type PortfolioWeek = {
  date: string;
  members: { ticker: string; ric: string; rank: number; score: number }[];
  entered: string[];
  exited: string[];
};

export type TickerStat = {
  ticker: string;
  firstEntry: string;
  lastExit: string | null;
  weeksIn: number;
  active: boolean;
  /** Retorno de preço acumulado enquanto esteve na carteira (preenchido depois). */
  returnPct?: number | null;
};

/** Segunda-feira da semana da data (yyyy-mm-dd). Serve de chave da semana. */
export function weekKey(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  const daysFromMonday = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - daysFromMonday);
  return d.toISOString().slice(0, 10);
}

/**
 * Datas de rebalanceamento: a primeira data (início da carteira)
 * e a última data disponível de cada semana.
 */
export function rebalanceDates(dates: string[]): string[] {
  const sorted = [...new Set(dates)].sort();
  if (sorted.length === 0) return [];
  const lastOfWeek = new Map<string, string>();
  for (const d of sorted) lastOfWeek.set(weekKey(d), d);
  return [...new Set([sorted[0], ...lastOfWeek.values()])].sort();
}

/** Top N por score (maior primeiro). Desempate por ticker para ser estável. */
export function topN(ranked: RankedName[], n: number): RankedName[] {
  return [...ranked]
    .sort((a, b) => b.score - a.score || a.ticker.localeCompare(b.ticker))
    .slice(0, n);
}

/** Monta a carteira de cada data e compara com a data anterior. */
export function buildPortfolioWeeks(days: DayRanking[], n: number): PortfolioWeek[] {
  const weeks: PortfolioWeek[] = [];
  let prev = new Set<string>();
  for (const day of days) {
    const top = topN(day.ranked, n);
    const now = new Set(top.map((r) => r.ticker));
    weeks.push({
      date: day.date,
      members: top.map((r, i) => ({ ticker: r.ticker, ric: r.ric, rank: i + 1, score: r.score })),
      // Na primeira data não há "entrada": é a carteira inicial.
      entered: weeks.length === 0 ? [] : top.map((r) => r.ticker).filter((t) => !prev.has(t)),
      exited: weeks.length === 0 ? [] : [...prev].filter((t) => !now.has(t)).sort(),
    });
    prev = now;
  }
  return weeks;
}

/** Resumo por papel: quando entrou, quando saiu e quantas semanas ficou. */
export function summarizeTickers(weeks: PortfolioWeek[]): TickerStat[] {
  const stats = new Map<string, TickerStat>();
  for (const w of weeks) {
    for (const m of w.members) {
      const s = stats.get(m.ticker);
      if (s) {
        s.weeksIn += 1;
        s.active = true;
        s.lastExit = null;
      } else {
        stats.set(m.ticker, {
          ticker: m.ticker,
          firstEntry: w.date,
          lastExit: null,
          weeksIn: 1,
          active: true,
        });
      }
    }
    for (const t of w.exited) {
      const s = stats.get(t);
      if (s) {
        s.active = false;
        s.lastExit = w.date;
      }
    }
  }
  return [...stats.values()].sort(
    (a, b) => Number(b.active) - Number(a.active) || b.weeksIn - a.weeksIn || a.ticker.localeCompare(b.ticker)
  );
}

