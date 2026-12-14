"use client";

import * as React from "react";
import { Pct } from "@/components/factor-portfolio-tables";
import { formatDateShort } from "@/lib/format";
import type { FundReturn } from "@/lib/fund-quota";

const QUOTA = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Card com a variação da cota do fundo Mauritsstad e a comparação com a carteira. */
export function FundCard({ from, portfolioPct }: { from: string; portfolioPct: number | null }) {
  const [fund, setFund] = React.useState<FundReturn | null | undefined>(undefined);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    fetch(`/api/factors/fund?from=${from}`, { cache: "no-store" })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
        setFund(json.fund as FundReturn | null);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Erro ao carregar"));
  }, [from]);

  const diff = fund && portfolioPct != null ? portfolioPct - fund.returnPct : null;

  return (
    <div className="border border-line bg-white px-4 py-3">
      <div className="text-[10px] uppercase tracking-[0.14em] text-ink/50">Fundo Mauritsstad</div>
      <div className="text-xl font-display mt-1">
        {fund ? <Pct value={fund.returnPct} /> : <span className="text-ink/30">—</span>}
      </div>
      {error && <div className="text-[11px] text-destructive mt-0.5">{error}</div>}
      {fund === undefined && !error && <div className="text-[11px] text-ink/45 mt-0.5">Carregando…</div>}
      {fund === null && <div className="text-[11px] text-ink/45 mt-0.5">Sem cotas no período</div>}
      {fund && (
        <div className="text-[11px] text-ink/45 mt-0.5 space-y-0.5">
          <div>
            Cota {QUOTA.format(fund.start.share)} → {QUOTA.format(fund.latest.share)}
          </div>
          <div>
            {formatDateShort(fund.start.date)} a {formatDateShort(fund.latest.date)}
          </div>
          <div>
            Carteira vs fundo: <Pct value={diff} /> p.p.
          </div>
        </div>
      )}
    </div>
  );
}
