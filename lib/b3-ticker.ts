// Padrão de ticker da base: B3 (4 letras + 1 ou 2 dígitos, inclui BDR e units)
// e poucas brasileiras listadas só no exterior.
const B3_PATTERN = /^[A-Z]{4}\d{1,2}$/;

const BRAZILIAN_ABROAD = new Set(["XP", "VTEX", "AFYA", "CINT", "AGBK", "PICS", "VINP", "PAX"]);

/** True se o ticker segue o padrão da base. ADR e empresa estrangeira ficam de fora. */
export function isTrackedTicker(ticker: string | null | undefined): boolean {
  const t = (ticker ?? "").trim().toUpperCase();
  return B3_PATTERN.test(t) || BRAZILIAN_ABROAD.has(t);
}
