import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { noStoreFetch } from "./supabase-fetch";

let client: SupabaseClient | null = null;

/** true quando a service role está disponível (server-only). */
export function hasResearchServiceKey(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_RESEARCH_SERVICE_KEY
  );
}

/** Cliente Supabase Research com service role (server-only, tabelas LSEG). */
export function getResearchSupabase(): SupabaseClient {
  if (client) return client;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_RESEARCH_SERVICE_KEY;
  if (!url || !key) {
    throw new Error(
      "Variáveis NEXT_PUBLIC_SUPABASE_URL e SUPABASE_RESEARCH_SERVICE_KEY não configuradas."
    );
  }

  client = createClient(url, key, {
    auth: { persistSession: false },
    global: { fetch: noStoreFetch },
  });
  return client;
}
