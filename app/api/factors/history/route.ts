import { NextResponse } from "next/server";
import { CYCLE_START, TOP_N, loadPortfolioHistory } from "@/lib/factor-history-queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Recalcular ~30 semanas é pesado: dá mais tempo à função no Vercel.
export const maxDuration = 60;

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const rawFrom = searchParams.get("from") ?? "";
    const from = /^\d{4}-\d{2}-\d{2}$/.test(rawFrom) ? rawFrom : CYCLE_START;
    const n = Math.min(Math.max(Number(searchParams.get("top")) || TOP_N, 1), 50);

    const history = await loadPortfolioHistory(from, n);
    return NextResponse.json(history, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[api/factors/history]", e);
    const message = e instanceof Error ? e.message : "Erro ao montar a carteira";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
