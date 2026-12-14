-- Test productos › testeo automático (14 dic 2026, pedido de Hernán: «sacar más winners gastando menos»).
-- El sistema lee de Meta las métricas de cada test en «Testeando» (el link de su campaña), avisa cuándo pausarlo y, al terminar, lo marca winner o fallido.
-- Solo LEE Meta: no crea ni pausa campañas (eso queda para después, con Jhokser).
--   * wms_productos_test: el id de la campaña encontrada, cuándo se leyó, el último error de Meta y cuándo lo decidió el sistema.
--   * testing_topes: el cupo de cada país al mes (máximo de tests y de gasto). Vacío = sin tope.
-- Se puede correr de nuevo sin efecto. Reversa: supabase/rollbacks/1019_rollback.sql

alter table wms_productos_test
  add column if not exists meta_campana_id text,
  add column if not exists meta_leido_en timestamptz,
  add column if not exists meta_error text,
  add column if not exists decidido_automatico_en timestamptz;

create table if not exists testing_topes (
  pais_id uuid primary key references paises(id) on delete cascade,
  tests_mes integer check (tests_mes is null or tests_mes >= 0),
  gasto_mes numeric(12, 2) check (gasto_mes is null or gasto_mes >= 0),
  actualizado_por uuid,
  actualizado_por_nombre text,
  actualizado_en timestamptz not null default now()
);
-- Solo el servidor (como meta_ajustes): RLS activado y sin políticas.
alter table testing_topes enable row level security;

-- Revisión: debe decir «1019 lista: 4 columnas y la tabla de topes».
select case
  when (select count(*) from information_schema.columns where table_name = 'wms_productos_test' and column_name in ('meta_campana_id', 'meta_leido_en', 'meta_error', 'decidido_automatico_en')) = 4
   and to_regclass('public.testing_topes') is not null
  then '1019 lista: 4 columnas y la tabla de topes'
  else '1019 INCOMPLETA'
end as resultado;
