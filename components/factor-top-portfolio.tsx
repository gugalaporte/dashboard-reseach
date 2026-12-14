"use client";

import * as React from "react";
import Link from "next/link";
import { AppHeader } from "@/components/app-header";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Pct,
  TickerHistoryTable,
  WeeklyChangesTable,
} from "@/components/factor-portfolio-tables";
import { FundCard } from "@/components/factor-fund-card";
import type { ReturnsResult } from "@/lib/factor-returns";
import { empresaHref } from "@/lib/empresa";
import { formatDateShort } from "@/lib/format";
import type { PortfolioWeek, TickerStat } from "@/lib/factor-history";

type History = {
  from: string;
  topN: number;
  weeks: PortfolioWeek[];
  tickers: TickerStat[];
  skipped: { date: string; eligible: number }[];
  returns: ReturnsResult;
};

function Card({ label, value, hint }: { label: string; value: number | null; hint?: string }) {
  return (
    <div className="border border-line bg-white px-4 py-3">
      <div className="text-[10px] uppercase tracking-[0.14em] text-ink/50">{label}</div>
      <div className="text-xl font-display mt-1">
        <Pct value={value} />
      </div>
      {hint && <div className="text-[11px] text-ink/45 mt-0.5">{hint}</div>}
    </div>
  );
}

export function FactorTopPortfolio() {
  const [data, setData] = React.useState<History | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    fetch("/api/factors/history", { cache: "no-store" })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
        setData(json as History);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Erro ao carregar"));
  }, []);

  const first = data?.weeks[0];
  const last = data?.weeks.at(-1);
  const cycleStart = data ? formatDateShort(data.from) : "";
  const cum = data?.returns.cumulative.at(-1);
  const portTotal = cum ? (cum.portfolio - 1) * 100 : null;
  const ibovTotal = cum?.ibov != null ? (cum.ibov - 1) * 100 : null;

  return (
    <div className="min-h-screen flex flex-col">
      <AppHeader active="factors" subtitle="Screening" lastUpdate={last?.date} />
      <main className="mx-auto max-w-[1200px] w-full px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="font-display text-xl text-ink tracking-tight">
            Carteira Top {data?.topN ?? 20} do Screening
            <span className="ml-2 font-sans text-sm text-ink/45 font-normal">
              rebalanceada semana a semana
            </span>
          </h2>
          <Link href="/factors" className="text-xs text-ink/60 hover:text-brand hover:underline">
            ← Voltar ao Screening
          </Link>
        </div>

        {error && (
          <p className="text-sm text-destructive bg-destructive/5 border border-destructive/20 px-4 py-3">
            {error}
          </p>
        )}
        {!data && !error && <Skeleton className="h-64 w-full" />}

        {data && first && last && (
          <>
            <p className="text-xs text-ink/55 leading-relaxed">
              Pedido: desde {cycleStart}. Há dados completos a partir de{" "}
              <b>{formatDateShort(first.date)}</b> ({data.weeks.length} datas). Cada data usa só o
              que existia até ela, com os pesos padrão (30/30/30/10) e só papéis elegíveis.
              {data.skipped.length > 0 && (
                <>
                  {" "}
                  Sem dados suficientes e ignoradas: {data.skipped.length} datas (
                  {data.skipped
                    .map((s) => formatDateShort(s.date))
                    .slice(-4)
                    .join(", ")}
                  {data.skipped.length > 4 ? "…" : ""}).
                </>
              )}
            </p>

            <section className="space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Card
                  label={`Carteira Top ${data.topN}`}
                  value={portTotal}
                  hint={`${formatDateShort(first.date)} a ${formatDateShort(last.date)}`}
                />
                <FundCard from={data.from} portfolioPct={portTotal} />
                <Card label="Ibovespa" value={ibovTotal} hint="mesmo período" />
              </div>
              <p className="text-[11px] text-ink/45">
                Retorno de preço, peso igual, sem dividendos e sem custos de negociação. Cada
                carteira é mantida até a próxima data. O fundo usa a variação da cota (já líquida
                de taxas e custos), da 1ª data a partir do início do ciclo até a mais recente.
              </p>
            </section>

            <section>
              <h3 className="text-sm font-medium text-ink mb-2">
                Carteira atual · {formatDateShort(last.date)}
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {last.members.map((m) => (
                  <Link
                    key={m.ticker}
                    href={empresaHref(m.ticker)}
                    className="px-2 py-1 text-xs border border-line bg-white hover:border-navy"
                  >
                    <span className="text-ink/40 mr-1">{m.rank}</span>
                    <span className="font-medium">{m.ticker}</span>
                  </Link>
                ))}
              </div>
            </section>

            <section className="border border-line bg-white">
              <h3 className="text-sm font-medium text-ink px-3 pt-3">O que entrou e saiu</h3>
              <WeeklyChangesTable weeks={data.weeks} periods={data.returns.periods} />
            </section>

            <section className="border border-line bg-white">
              <h3 className="text-sm font-medium text-ink px-3 pt-3">Histórico por papel</h3>
              <TickerHistoryTable stats={data.tickers} />
            </section>
          </>
        )}
      </main>
    </div>
  );
}
