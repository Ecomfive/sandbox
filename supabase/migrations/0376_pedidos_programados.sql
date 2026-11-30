-- Pedidos programados por el cliente (30 nov 2026, pedido de Beatriz; prototipo aprobado por Hernán): el cliente dice «para el 15», «para el 30» o «para
-- enero». El pedido queda vivo en Shopify con «novedad» y aquí la fecha que pidió, para la vista «Programados» de Pedidos de tienda (de la fecha más
-- próxima a la más lejana). Al confirmarlo cuenta como recuperado; al anularlo, como perdido.
--   * Una fila por pedido: si el cliente cambia otra vez la fecha, se actualiza (`veces` suma; la fecha anterior queda en la cronología del pedido).
--   * `resultado` y `cerrado_en`: vacíos mientras espera.
-- Solo el servidor (clave de servicio) la lee y la escribe. Se puede correr más de una vez. Reversa: supabase/rollbacks/0376_rollback.sql

create table if not exists tienda_programados (
  orden_id uuid primary key references ven_ordenes (id) on delete cascade,
  unidad_id uuid references fin_unidades (id) on delete set null,
  fecha date not null,
  dijo text check (length(dijo) <= 500),
  asesora_id uuid references perfiles (id) on delete set null,
  asesora_nombre text,
  veces integer not null default 1,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  resultado text check (resultado in ('recuperado', 'perdido')),
  cerrado_en timestamptz
);
create index if not exists tienda_programados_abiertos on tienda_programados (unidad_id, fecha) where resultado is null;
create index if not exists tienda_programados_cerrados on tienda_programados (unidad_id, cerrado_en) where resultado is not null;
alter table tienda_programados enable row level security;

notify pgrst, 'reload schema';

-- Revisión: debe decir «sí».
select case when to_regclass('public.tienda_programados') is not null then 'sí' else 'NO' end as tabla_programados;
