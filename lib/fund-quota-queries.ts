import "server-only";

import { getAssetSupabase, hasAssetServiceKey } from "./supabase-asset";
import { fetchAllRows } from "./supabase-page";
import { MAURITSSTAD_DESK } from "./trade-targets";
import { pickFundReturn, type FundReturn, type QuotaRow } from "./fund-quota";

/** Cota do Mauritsstad: início do período (primeira data >= fromIso) e a mais recente. */
export async function loadMauritsstadReturn(fromIso: string): Promise<FundReturn | null> {
  if (!hasAssetServiceKey()) throw new Error("BancoAsset não configurado.");
  const sb = getAssetSupabase();

  // valdate é texto (MM/DD/YYYY): filtra por ano. Anos de fromIso até hoje.
  const firstYear = Number(fromIso.slice(0, 4));
  const lastYear = new Date().getFullYear();
  const rows: QuotaRow[] = [];
  for (let year = firstYear; year <= lastYear; year++) {
    const part = await fetchAllRows<QuotaRow>((a, b) =>
      sb
        .from("historical_nav_share")
        .select("id,valdate,share")
        .eq("tradingdesk", MAURITSSTAD_DESK)
        .like("valdate", `%/${year}`)
        .order("id", { ascending: true })
        .range(a, b)
    );
    rows.push(...part);
  }
  return pickFundReturn(rows, fromIso);
}
