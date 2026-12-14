import { NextResponse } from "next/server";
import { loadMauritsstadReturn } from "@/lib/fund-quota-queries";
import { CYCLE_START } from "@/lib/factor-history-queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Retorno da cota do fundo Mauritsstad desde o início do ciclo. */
export async function GET(req: Request) {
  try {
    const raw = new URL(req.url).searchParams.get("from") ?? "";
    const from = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : CYCLE_START;
    const fund = await loadMauritsstadReturn(from);
    return NextResponse.json({ fund }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[api/factors/fund]", e);
    const message = e instanceof Error ? e.message : "Erro ao ler a cota do fundo";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
