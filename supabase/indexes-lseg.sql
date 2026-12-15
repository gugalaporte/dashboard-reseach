-- Acelera Screening e Carteira Top 20 depois do upload do histórico.
-- Rodar no SQL Editor do Supabase (project research / LSEG).
-- CONCURRENTLY não trava escrita; pode demorar alguns minutos.

create index concurrently if not exists daily_snapshot_as_of_date_idx
  on daily_snapshot (as_of_date);

create index concurrently if not exists daily_snapshot_as_of_ric_idx
  on daily_snapshot (as_of_date, ric);

create index concurrently if not exists forward_estimates_as_of_date_idx
  on forward_estimates (as_of_date);

create index concurrently if not exists forward_estimates_as_of_ric_idx
  on forward_estimates (as_of_date, ric, fiscal_year);

create index concurrently if not exists historical_series_annual_year_idx
  on historical_series (period_type, period_year);

create index concurrently if not exists historical_series_ric_year_idx
  on historical_series (ric, period_type, period_year);
