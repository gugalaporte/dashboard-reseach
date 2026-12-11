// fetch sem cache para o Supabase.
// O Next.js (Vercel) guarda respostas de fetch no "Data Cache", que sobrevive ao redeploy.
// Sem isto, dados antigos (ex.: carteira) continuam aparecendo no site.
export const noStoreFetch: typeof fetch = (input, init) =>
  fetch(input, { ...init, cache: "no-store" });
