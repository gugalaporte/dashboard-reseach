// Cota de fundo (BancoAsset.historical_nav_share). Funções puras.

/** valdate vem como MM/DD/YYYY. Devolve yyyy-mm-dd ou null. */
export function parseNavDate(raw: string): string | null {
  const m = raw.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const month = Number(m[1]);
  const day = Number(m[2]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${m[3]}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export type QuotaRow = { id: number; valdate: string | null; share: string | number | null };

export type QuotaPoint = { date: string; share: number };

export type FundReturn = {
  start: QuotaPoint;
  latest: QuotaPoint;
  /** Variação da cota entre start e latest, em %. */
  returnPct: number;
};

/**
 * Cota inicial = primeira data a partir de fromIso. Cota final = data mais recente.
 * Se a mesma data vier em mais de um arquivo, vale a linha de maior id (carga mais nova).
 */
export function pickFundReturn(rows: QuotaRow[], fromIso: string): FundReturn | null {
  const byDate = new Map<string, { id: number; share: number }>();
  for (const row of rows) {
    const date = parseNavDate(String(row.valdate ?? ""));
    const share = Number(row.share);
    if (!date || date < fromIso || !(share > 0)) continue;
    const prev = byDate.get(date);
    if (!prev || row.id > prev.id) byDate.set(date, { id: row.id, share });
  }
  const dates = [...byDate.keys()].sort();
  if (dates.length < 2) return null;

  const start = { date: dates[0], share: byDate.get(dates[0])!.share };
  const lastDate = dates[dates.length - 1];
  const latest = { date: lastDate, share: byDate.get(lastDate)!.share };
  return { start, latest, returnPct: (latest.share / start.share - 1) * 100 };
}
