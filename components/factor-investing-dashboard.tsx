"use client";

import * as React from "react";
import { AppHeader } from "@/components/app-header";
import { SectorFilter } from "@/components/sector-filter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  DEFAULT_ELIGIBILITY,
  DEFAULT_WEIGHT_PCT,
  FEW_FACTORS_REASON,
  scoreFactors,
  weightsFromPct,
  type FactorClass,
  type FactorRow,
  type FactorWeightPct,
} from "@/lib/factor-scoring";
import {
  FactorWeightInputs,
  defaultWeightInputs,
} from "@/components/factor-weight-inputs";
import {
  ClassCell,
  CompositeScoreCell,
  FactorScoreCell,
} from "@/components/factor-cell-tip";
import { FactorMobileList } from "@/components/factor-mobile-list";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { empresaHref } from "@/lib/empresa";
import { scoreRanks } from "@/lib/factor-display";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { downloadFactorPdf } from "@/lib/factor-pdf";
import { Search, Star } from "lucide-react";
import {
  FINACAP_BOOKS,
  sectorForFilter,
  type SectorSource,
} from "@/lib/finacap-book";
import { BOVESPA_SUBSECTORS } from "@/lib/bovespa-subsector";

type FactorPayload = {
  asOfDate: string | null;
  eligibility: { minDayVolume: number; maxNetDebtEbitda: number };
  weights: FactorWeightPct;
  rows: FactorRow[];
  sectors: string[];
};

type SortKey =
  | "rank"
  | "score"
  | "quality"
  | "value"
  | "momentum"
  | "carry"
  | "liquidity"
  | "ticker";

const STICKY_HEAD = "sticky top-0 z-10 bg-navy";

function SortHead({
  label,
  active,
  dir,
  onClick,
  align = "center",
}: {
  label: string;
  active: boolean;
  dir: "asc" | "desc";
  onClick: () => void;
  align?: "left" | "center" | "right";
}) {
  return (
    <TableHead
      className={cn(
        STICKY_HEAD,
        "text-[9px] uppercase tracking-[0.14em] font-medium h-9 cursor-pointer select-none text-surface-soft/80 hover:text-surface-soft",
        align === "left" && "text-left",
        align === "center" && "text-center",
        align === "right" && "text-right"
      )}
      onClick={onClick}
    >
      {label}
      {active ? (dir === "desc" ? " ↓" : " ↑") : ""}
    </TableHead>
  );
}

export function FactorInvestingDashboard() {
  const [data, setData] = React.useState<FactorPayload | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [query, setQuery] = React.useState("");
  const [setor, setSetor] = React.useState<string | undefined>();
  const [sectorSource, setSectorSource] = React.useState<SectorSource>("bovespa");
  const [classFilter, setClassFilter] = React.useState<FactorClass | "all">("all");
  const [onlyEligible, setOnlyEligible] = React.useState(true);
  const [onlyPortfolio, setOnlyPortfolio] = React.useState(false);
  const [onlyIbovespa, setOnlyIbovespa] = React.useState(false);
  const [minVol, setMinVol] = React.useState("");
  const [volEdited, setVolEdited] = React.useState(false);
  const customVol = React.useRef(false);
  const [maxNd, setMaxNd] = React.useState(String(DEFAULT_ELIGIBILITY.maxNetDebtEbitda));
  const [weightInputs, setWeightInputs] = React.useState(defaultWeightInputs);
  const [sortKey, setSortKey] = React.useState<SortKey>("score");
  const [sortDir, setSortDir] = React.useState<"asc" | "desc">("desc");
  const [savingPdf, setSavingPdf] = React.useState(false);
  const router = useRouter();
  const openEmpresa = (row: FactorRow) => router.push(empresaHref(row.ticker));

  const fetchData = React.useCallback(async (override?: {
    volume?: "auto" | number;
    maxNd?: string;
    weights?: ReturnType<typeof defaultWeightInputs>;
  }) => {
    setLoading(true);
    setError(null);
    const volume = override?.volume ?? "auto";
    const nd = override?.maxNd ?? maxNd;
    const weights = override?.weights ?? weightInputs;
    const minDayVolume = volume === "auto"
      ? (customVol.current ? Number(minVol) || 0 : "auto")
      : volume;
    try {
      const params = new URLSearchParams({
        maxNetDebtEbitda: String(Number(nd) || DEFAULT_ELIGIBILITY.maxNetDebtEbitda),
        wQuality: weights.quality,
        wValue: weights.value,
        wCarry: weights.carry,
        wMomentum: weights.momentum,
      });
      if (minDayVolume !== "auto") params.set("minDayVolume", String(minDayVolume));
      const res = await fetch(`/api/factors?${params}`, { cache: "no-store" });
      const json = (await res.json()) as FactorPayload & { error?: string };
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      if (minDayVolume === "auto") {
        setMinVol(String(json.eligibility.minDayVolume));
      }
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao carregar");
    } finally {
      setLoading(false);
    }
  }, [minVol, maxNd, weightInputs]);

  React.useEffect(() => {
    void fetchData();
    // Primeira carga calcula o volume das 100 mais líquidas. Recalcular aplica os campos.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    else {
      setSortKey(key);
      setSortDir(key === "ticker" ? "asc" : "desc");
    }
  };

  const scored = React.useMemo(() => {
    if (!data) return [];
    let list = data.rows;
    if (onlyEligible) {
      list = list.filter(
        (r) =>
          (r.eligible || r.inPortfolio || r.inIbovespa) &&
          r.ineligibleReason !== FEW_FACTORS_REASON
      );
    }
    if (onlyPortfolio) list = list.filter((r) => r.inPortfolio);
    if (onlyIbovespa) list = list.filter((r) => r.inIbovespa);
    if (setor) {
      list = list.filter(
        (r) => sectorForFilter(r.ticker, r.sector, sectorSource) === setor
      );
    }
    return scoreFactors(
      list.map((r) => r.raw),
      data.eligibility,
      weightsFromPct(data.weights)
    );
  }, [data, onlyEligible, onlyPortfolio, onlyIbovespa, setor, sectorSource]);

  const listed = React.useMemo(() => {
    if (classFilter === "all") return scored;
    return scored.filter((r) => r.factorClass === classFilter);
  }, [scored, classFilter]);

  const scoreRankByRic = React.useMemo(() => scoreRanks(listed), [listed]);

  const rows = React.useMemo(() => {
    const dir = sortDir === "asc" ? 1 : -1;
    const RANK_KEYS = new Set(["quality", "value", "momentum", "carry"]);
    return [...listed].sort((a, b) => {
      if (sortKey === "ticker") return dir * a.ticker.localeCompare(b.ticker);
      if (sortKey === "rank") {
        const ar = scoreRankByRic.get(a.ric);
        const br = scoreRankByRic.get(b.ric);
        if (ar == null && br == null) return a.ticker.localeCompare(b.ticker);
        if (ar == null) return 1;
        if (br == null) return -1;
        // desc = melhor primeiro = menor posição
        return (sortDir === "desc" ? 1 : -1) * (ar - br);
      }
      if (RANK_KEYS.has(sortKey)) {
        const av = a[`${sortKey}Rank` as "qualityRank"];
        const bv = b[`${sortKey}Rank` as "qualityRank"];
        if (av == null && bv == null) return a.ticker.localeCompare(b.ticker);
        if (av == null) return 1;
        if (bv == null) return -1;
        // desc = melhor primeiro = menor posição
        return (sortDir === "desc" ? 1 : -1) * (Number(av) - Number(bv));
      }
      const av = a[sortKey];
      const bv = b[sortKey];
      if (av == null && bv == null) return a.ticker.localeCompare(b.ticker);
      if (av == null) return 1;
      if (bv == null) return -1;
      return dir * (Number(av) - Number(bv));
    });
  }, [listed, scoreRankByRic, sortKey, sortDir]);

  const shown = React.useMemo(() => {
    const q = query.trim().toUpperCase();
    if (!q) return rows;
    return rows.filter((r) => r.ticker.toUpperCase().includes(q));
  }, [rows, query]);

  const counts = React.useMemo(() => {
    const eligible = scored.filter((r) => r.eligible);
    return {
      total: eligible.length,
      A: eligible.filter((r) => r.factorClass === "A").length,
      B: eligible.filter((r) => r.factorClass === "B").length,
      C: eligible.filter((r) => r.factorClass === "C").length,
    };
  }, [scored]);

  const sectorOptions = React.useMemo(() => {
    if (sectorSource === "lseg") return data?.sectors ?? [];
    const present = new Set<string>();
    for (const r of data?.rows ?? []) {
      const label = sectorForFilter(r.ticker, r.sector, sectorSource);
      if (label) present.add(label);
    }
    if (sectorSource === "bovespa") {
      return BOVESPA_SUBSECTORS.filter((s) => present.has(s));
    }
    return FINACAP_BOOKS.filter((b) => present.has(b));
  }, [data, sectorSource]);

  const appliedWeights = data?.weights ?? DEFAULT_WEIGHT_PCT;

  const hasFilters =
    query.trim() !== "" ||
    setor !== undefined ||
    classFilter !== "all" ||
    !onlyEligible ||
    onlyPortfolio ||
    onlyIbovespa ||
    volEdited ||
    maxNd !== String(DEFAULT_ELIGIBILITY.maxNetDebtEbitda) ||
    weightInputs.quality !== String(DEFAULT_WEIGHT_PCT.quality) ||
    weightInputs.value !== String(DEFAULT_WEIGHT_PCT.value) ||
    weightInputs.carry !== String(DEFAULT_WEIGHT_PCT.carry) ||
    weightInputs.momentum !== String(DEFAULT_WEIGHT_PCT.momentum);

  function clearFilters() {
    setQuery("");
    setSetor(undefined);
    setClassFilter("all");
    setOnlyEligible(true);
    setOnlyPortfolio(false);
    setOnlyIbovespa(false);
    customVol.current = false;
    setVolEdited(false);
    setMinVol("");
    const nd = String(DEFAULT_ELIGIBILITY.maxNetDebtEbitda);
    const weights = defaultWeightInputs();
    setMaxNd(nd);
    setWeightInputs(weights);
    void fetchData({ volume: "auto", maxNd: nd, weights });
  }

  async function savePdf() {
    if (shown.length === 0 || savingPdf) return;
    setSavingPdf(true);
    try {
      await downloadFactorPdf({
        rows: shown,
        asOfDate: data?.asOfDate ?? null,
        weights: appliedWeights,
        sectorLabel: (r) =>
          sectorForFilter(r.ticker, r.sector, sectorSource) ?? "–",
        includeReason: !onlyEligible,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao salvar PDF");
    } finally {
      setSavingPdf(false);
    }
  }

  return (
    <div className="min-h-screen md:min-h-0 md:h-dvh md:overflow-hidden flex flex-col">
      <AppHeader
        active="factors"
        subtitle="Screening"
        lastUpdate={data?.asOfDate}
      />

      <div className="bg-surface-soft border-b border-line shrink-0 sticky top-14 z-[35] md:static">
        <div className="mx-auto max-w-[1600px] px-4 sm:px-6 lg:px-8 py-3 md:py-4 flex flex-wrap items-center gap-2 md:gap-3">
          <div className="relative w-full sm:w-[180px]">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-ink/40 pointer-events-none" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar papel"
              aria-label="Buscar papel"
              className="h-8 pl-8 text-xs bg-surface border-line"
            />
          </div>
          <div className="flex items-center gap-1 rounded-md bg-surface p-1 w-full sm:w-auto">
            <TogglePill
              active={sectorSource === "lseg"}
              onClick={() => {
                setSectorSource("lseg");
                setSetor(undefined);
              }}
              label="LSEG"
              className="flex-1 sm:flex-none"
            />
            <TogglePill
              active={sectorSource === "bovespa"}
              onClick={() => {
                setSectorSource("bovespa");
                setSetor(undefined);
              }}
              label="Bovespa"
              className="flex-1 sm:flex-none"
            />
            <TogglePill
              active={sectorSource === "finacap"}
              onClick={() => {
                setSectorSource("finacap");
                setSetor(undefined);
              }}
              label="Book Finacap"
              className="flex-1 sm:flex-none"
            />
          </div>
          <div className="w-full sm:w-auto">
            <SectorFilter
              options={sectorOptions}
              value={setor}
              onChange={setSetor}
            />
          </div>
          <div className="hidden sm:block h-6 w-px bg-line shrink-0" />
          <ClassFilter value={classFilter} onChange={setClassFilter} />
          <div className="hidden sm:block h-6 w-px bg-line shrink-0" />
          <div className="flex items-center gap-1 rounded-md bg-surface p-1 w-full sm:w-auto">
            <TogglePill
              active={onlyEligible}
              onClick={() => setOnlyEligible((v) => !v)}
              label="Só elegíveis"
              className="flex-1 sm:flex-none"
            />
            <TogglePill
              active={onlyPortfolio}
              onClick={() => setOnlyPortfolio((v) => !v)}
              label="Em carteira"
              className="flex-1 sm:flex-none"
            />
            <TogglePill
              active={onlyIbovespa}
              onClick={() => setOnlyIbovespa((v) => !v)}
              label="Ibovespa"
              className="flex-1 sm:flex-none"
            />
          </div>
          <div className="hidden md:block flex-1" />
          <div className="flex items-center justify-between gap-3 w-full md:w-auto text-[11px] uppercase tracking-[0.12em] text-ink/45">
            <div className="flex items-center gap-3 min-w-0">
              <span className="tabular shrink-0">{counts.total} elegíveis</span>
              <span className="text-brand tabular">A {counts.A}</span>
              <span className="tabular">B {counts.B}</span>
              <span className="text-destructive tabular">C {counts.C}</span>
            </div>
            {hasFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="text-xs text-ink/60 hover:text-brand underline-offset-4 hover:underline transition shrink-0"
              >
                Limpar filtros
              </button>
            )}
          </div>
        </div>

        <div className="mx-auto max-w-[1600px] px-4 sm:px-6 lg:px-8 pb-3 flex flex-wrap items-center gap-2 md:gap-3">
          <span className="text-[10px] uppercase tracking-[0.18em] text-ink/50 font-medium w-full sm:w-auto shrink-0">
            Elegibilidade
          </span>
          <label className="flex items-center gap-2 text-xs text-ink/55 flex-1 sm:flex-none min-w-0">
            <span className="shrink-0">Vol. mín.</span>
            <Input
              className="h-8 w-full sm:w-[7.5rem] text-xs tabular border-line bg-surface"
              value={minVol}
              onChange={(e) => {
                customVol.current = true;
                setVolEdited(true);
                setMinVol(e.target.value);
              }}
              inputMode="numeric"
            />
          </label>
          <label className="flex items-center gap-2 text-xs text-ink/55 flex-1 sm:flex-none min-w-0">
            <span className="shrink-0">ND/EBITDA máx.</span>
            <Input
              className="h-8 w-full sm:w-16 text-xs tabular border-line bg-surface"
              value={maxNd}
              onChange={(e) => setMaxNd(e.target.value)}
              inputMode="decimal"
            />
          </label>
          <Button
            type="button"
            size="sm"
            className="h-8 text-[11px] uppercase tracking-[0.08em] w-full sm:w-auto"
            onClick={() => fetchData()}
            disabled={loading}
          >
            Recalcular
          </Button>
        </div>

        <div className="mx-auto max-w-[1600px] px-4 sm:px-6 lg:px-8 pb-3">
          <FactorWeightInputs
            values={weightInputs}
            onChange={(key, value) =>
              setWeightInputs((prev) => ({ ...prev, [key]: value }))
            }
          />
        </div>
      </div>

      <main className="mx-auto max-w-[1600px] w-full px-4 sm:px-6 lg:px-8 py-5 md:py-8 flex-1 md:min-h-0 md:flex md:flex-col">
        {error && (
          <p className="text-sm text-destructive bg-destructive/5 border border-destructive/20 px-4 py-3 mb-4 shrink-0">
            {error}
          </p>
        )}

        <section className="md:flex-1 md:min-h-0 md:flex md:flex-col">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-3 shrink-0">
            <div className="min-w-0">
              <h2 className="font-display text-lg text-ink tracking-tight">
                Screening multifatorial
                <span className="ml-2 font-sans text-sm text-ink/45 tabular font-normal tracking-normal">
                  {formatNumber(shown.length)} {shown.length === 1 ? "empresa" : "empresas"}
                </span>
              </h2>
              <p className="text-xs text-ink/45 mt-0.5 leading-relaxed">
                Quality {appliedWeights.quality}% · Value {appliedWeights.value}% · Carry{" "}
                {appliedWeights.carry}% · Momentum {appliedWeights.momentum}% — score =
                soma ponderada dos pontos (1º vira a última posição, maior é melhor) ·
                ND/EBITDA ignore bancos/financeiras
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button
                asChild
                variant="outline"
                size="sm"
                className="h-8 text-[11px] uppercase tracking-[0.08em]"
              >
                <Link href="/factors/carteira">Carteira Top 20</Link>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-[11px] uppercase tracking-[0.08em]"
                disabled={loading || shown.length === 0 || savingPdf}
                onClick={() => void savePdf()}
              >
                {savingPdf ? "Salvando…" : "Salvar PDF"}
              </Button>
            </div>
          </div>

          <FactorMobileList
            data={shown}
            isLoading={loading}
            onRowClick={openEmpresa}
            scoreRank={scoreRankByRic}
            sectorLabel={(r) =>
              sectorForFilter(r.ticker, r.sector, sectorSource) ?? "Sem setor"
            }
          />

          {/* A lista rola nesta caixa. Os nomes das colunas ficam grudados no topo. */}
          <div className="hidden md:block flex-1 min-h-0 overflow-auto scrollbar-thin border border-line bg-white">
            <Table className="border-separate border-spacing-0">
              <TableHeader className="sticky top-0 z-10">
                <TableRow className="bg-navy hover:bg-navy border-none">
                  <SortHead label="Posição" active={sortKey === "rank"} dir={sortDir} onClick={() => toggleSort("rank")} />
                  <SortHead label="Papel" active={sortKey === "ticker"} dir={sortDir} onClick={() => toggleSort("ticker")} align="left" />
                  <TableHead className={cn(STICKY_HEAD, "text-[9px] uppercase tracking-[0.14em] text-surface-soft/80 font-medium h-9 text-left")}>
                    Setor
                  </TableHead>
                  <SortHead label="Quality" active={sortKey === "quality"} dir={sortDir} onClick={() => toggleSort("quality")} />
                  <SortHead label="Value" active={sortKey === "value"} dir={sortDir} onClick={() => toggleSort("value")} />
                  <SortHead label="Carry" active={sortKey === "carry"} dir={sortDir} onClick={() => toggleSort("carry")} />
                  <SortHead label="Momentum" active={sortKey === "momentum"} dir={sortDir} onClick={() => toggleSort("momentum")} />
                  <SortHead label="Score" active={sortKey === "score"} dir={sortDir} onClick={() => toggleSort("score")} />
                  <TableHead className={cn(STICKY_HEAD, "text-[9px] uppercase tracking-[0.14em] text-surface-soft/80 font-medium h-9 text-center")}>
                    Classe
                  </TableHead>
                  {!onlyEligible && (
                    <TableHead className={cn(STICKY_HEAD, "text-[9px] uppercase tracking-[0.14em] text-surface-soft/80 font-medium h-9 text-left")}>
                      Motivo
                    </TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody className="[&_td]:border-b [&_td]:border-line">
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={onlyEligible ? 9 : 10} className="py-8">
                      <Skeleton className="h-6 w-full" />
                    </TableCell>
                  </TableRow>
                ) : shown.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={onlyEligible ? 9 : 10}
                      className="text-center text-ink/50 py-10 text-sm"
                    >
                      Nenhuma empresa no filtro atual.
                    </TableCell>
                  </TableRow>
                ) : (
                  shown.map((r, i) => (
                    <TableRow
                      key={r.ric}
                      className={cn(
                        "border-line cursor-pointer",
                        i % 2 === 0 ? "bg-surface-soft" : "bg-white",
                        "hover:bg-brand/5"
                      )}
                      onClick={() => openEmpresa(r)}
                    >
                      <TableCell className="text-center tabular text-sm font-medium text-ink/70">
                        {scoreRankByRic.get(r.ric) ?? "–"}
                      </TableCell>
                      <TableCell className="font-medium text-ink tabular text-sm">
                        {r.ticker}
                        {r.inPortfolio && (
                          <span title="Em carteira" aria-label="Em carteira">
                            <Star className="inline ml-1 h-3 w-3 text-amber-500 fill-amber-400" />
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-[11px] text-ink/55 max-w-[140px] truncate">
                        {sectorForFilter(r.ticker, r.sector, sectorSource) ?? "–"}
                      </TableCell>
                      <TableCell className="text-center" onClick={(e) => e.stopPropagation()}>
                        <FactorScoreCell row={r} factor="quality" />
                      </TableCell>
                      <TableCell className="text-center" onClick={(e) => e.stopPropagation()}>
                        <FactorScoreCell row={r} factor="value" />
                      </TableCell>
                      <TableCell className="text-center" onClick={(e) => e.stopPropagation()}>
                        <FactorScoreCell row={r} factor="carry" />
                      </TableCell>
                      <TableCell className="text-center" onClick={(e) => e.stopPropagation()}>
                        <FactorScoreCell row={r} factor="momentum" />
                      </TableCell>
                      <TableCell className="text-center" onClick={(e) => e.stopPropagation()}>
                        <CompositeScoreCell row={r} weights={appliedWeights} />
                      </TableCell>
                      <TableCell className="text-center" onClick={(e) => e.stopPropagation()}>
                        <ClassCell row={r} />
                      </TableCell>
                      {!onlyEligible && (
                        <TableCell className="text-[11px] text-ink/45 max-w-[180px] truncate">
                          {r.eligible ? (
                            <span className="text-ink/25">–</span>
                          ) : (
                            <span title={r.ineligibleReason ?? "Inelegível"}>
                              {r.ineligibleReason ?? "Inelegível"}
                            </span>
                          )}
                        </TableCell>
                      )}
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </section>
      </main>

    </div>
  );
}

function TogglePill({
  active,
  onClick,
  label,
  className,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "px-3 h-8 rounded text-[11px] font-medium uppercase tracking-[0.08em] transition",
        active
          ? "bg-navy text-surface-soft"
          : "text-ink/60 hover:text-ink",
        className
      )}
    >
      {label}
    </button>
  );
}

function ClassFilter({
  value,
  onChange,
}: {
  value: FactorClass | "all";
  onChange: (v: FactorClass | "all") => void;
}) {
  const options: Array<{ value: FactorClass | "all"; label: string }> = [
    { value: "all", label: "Todas" },
    { value: "A", label: "A" },
    { value: "B", label: "B" },
    { value: "C", label: "C" },
  ];
  return (
    <div className="flex items-center gap-1 rounded-md bg-surface p-1 w-full sm:w-auto">
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          onClick={() => onChange(opt.value)}
          className={cn(
            "px-3 h-8 rounded text-[11px] font-medium uppercase tracking-[0.08em] transition flex-1 sm:flex-none min-w-[2.25rem]",
            value === opt.value
              ? "bg-navy text-surface-soft"
              : "text-ink/60 hover:text-ink"
          )}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}
