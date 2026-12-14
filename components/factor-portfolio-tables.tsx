"use client";

import Link from "next/link";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { empresaHref } from "@/lib/empresa";
import { formatDateShort } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { PortfolioWeek, TickerStat } from "@/lib/factor-history";
import type { PeriodReturn } from "@/lib/factor-returns";

const HEAD = "text-[10px] uppercase tracking-[0.14em]";

/** Percentual com sinal e cor (verde/vermelho). `value` já em %. */
export function Pct({ value }: { value: number | null | undefined }) {
  if (value == null || !Number.isFinite(value)) return <span className="text-ink/30">—</span>;
  const text = `${value > 0 ? "+" : ""}${value.toFixed(1).replace(".", ",")}%`;
  return (
    <span className={cn("tabular", value > 0 ? "text-emerald-700" : value < 0 ? "text-red-700" : "")}>
      {text}
    </span>
  );
}

function Tickers({ list, tone }: { list: string[]; tone: "in" | "out" }) {
  if (list.length === 0) return <span className="text-ink/30">—</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {list.map((t) => (
        <Link
          key={t}
          href={empresaHref(t)}
          className={cn(
            "px-1.5 py-0.5 text-xs font-medium border",
            tone === "in"
              ? "bg-emerald-50 text-emerald-800 border-emerald-200"
              : "bg-red-50 text-red-800 border-red-200"
          )}
        >
          {t}
        </Link>
      ))}
    </div>
  );
}

/** Uma linha por rebalanceamento (mais recente primeiro): o que entrou e saiu. */
export function WeeklyChangesTable({
  weeks,
  periods,
}: {
  weeks: PortfolioWeek[];
  periods: PeriodReturn[];
}) {
  const rows = [...weeks].reverse();
  // Retorno que a carteira anterior fez até esta data.
  const byEnd = new Map(periods.map((p) => [p.to, p]));
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className={HEAD}>Data</TableHead>
          <TableHead className={HEAD}>Entrou</TableHead>
          <TableHead className={HEAD}>Saiu</TableHead>
          <TableHead className={cn(HEAD, "text-right")}>Carteira no período</TableHead>
          <TableHead className={cn(HEAD, "text-right")}>Ibovespa</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((w, i) => {
          const isStart = i === rows.length - 1;
          const p = byEnd.get(w.date);
          return (
            <TableRow key={w.date}>
              <TableCell className="tabular whitespace-nowrap">
                {formatDateShort(w.date)}
              </TableCell>
              <TableCell>
                {isStart ? (
                  <span className="text-xs text-ink/50">Carteira inicial</span>
                ) : (
                  <Tickers list={w.entered} tone="in" />
                )}
              </TableCell>
              <TableCell>
                <Tickers list={w.exited} tone="out" />
              </TableCell>
              <TableCell className="text-right">
                <Pct value={p?.ret != null ? p.ret * 100 : null} />
              </TableCell>
              <TableCell className="text-right">
                <Pct value={p?.ibov != null ? p.ibov * 100 : null} />
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

/** Uma linha por papel que já esteve na carteira. */
export function TickerHistoryTable({ stats }: { stats: TickerStat[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className={HEAD}>Papel</TableHead>
          <TableHead className={HEAD}>Situação</TableHead>
          <TableHead className={HEAD}>Entrou em</TableHead>
          <TableHead className={HEAD}>Saiu em</TableHead>
          <TableHead className={cn(HEAD, "text-right")}>Semanas</TableHead>
          <TableHead className={cn(HEAD, "text-right")}>Retorno na carteira</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {stats.map((s) => (
          <TableRow key={s.ticker}>
            <TableCell className="font-medium">
              <Link href={empresaHref(s.ticker)} className="hover:underline">
                {s.ticker}
              </Link>
            </TableCell>
            <TableCell className={s.active ? "text-emerald-700" : "text-ink/50"}>
              {s.active ? "Na carteira" : "Fora"}
            </TableCell>
            <TableCell className="tabular">{formatDateShort(s.firstEntry)}</TableCell>
            <TableCell className="tabular">
              {s.lastExit ? formatDateShort(s.lastExit) : "—"}
            </TableCell>
            <TableCell className="tabular text-right">{s.weeksIn}</TableCell>
            <TableCell className="text-right">
              <Pct value={s.returnPct} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

