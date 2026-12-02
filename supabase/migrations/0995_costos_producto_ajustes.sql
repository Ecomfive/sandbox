-- Costos de producto: ajustes pedidos por María José (Oceans) el 2 dic 2026, después de trabajar la hoja (0992).
--   1. Las comisiones bancarias y de cambio de los pagos al proveedor ya no van al costo del producto: una transferencia
--      paga varias compras y se llevan como gasto financiero («Comisiones por pagos a proveedores»). El disparador ya no
--      las suma. Las columnas y lo que ya se haya escrito en ellas se conservan (la reversa las vuelve a sumar).
--   2. `financiamiento_tipo = 'manual'`: el financiamiento por unidad escrito a mano en la hoja. La sincronización con
--      Compras no lo pisa.
--   3. `fin_costos_excluidos`: productos que se quitan de la hoja (duplicados, marcas que ya no se traen, inventario mal
--      cargado). Sus filas pasan a `en_hoja_costos = false` con `excluido_en` (así se pueden devolver), la sincronización
--      no los vuelve a traer y no salen en «Con stock y sin costo».
--   4. `fin_precios_tienda`: el precio de venta que se le da a Kenku y a ClickSi por producto (lo llevan Francis y María José).
-- Se puede correr de nuevo. Reversa: supabase/rollbacks/0995_rollback.sql

-- 2. Financiamiento escrito a mano.
alter table fin_costos_lotes drop constraint if exists fin_costos_lotes_financiamiento_tipo;
alter table fin_costos_lotes add constraint fin_costos_lotes_financiamiento_tipo
  check (financiamiento_tipo is null or financiamiento_tipo in ('real', 'estimado', 'ninguno', 'manual'));

-- 3. Productos quitados de la hoja.
alter table fin_costos_lotes add column if not exists excluido_en timestamptz;

create table if not exists fin_costos_excluidos (
  sku_maestro_id uuid primary key references skus_maestros(id) on delete cascade,
  motivo text not null check (length(trim(motivo)) between 3 and 300),
  por uuid references auth.users(id) on delete set null,
  por_nombre text,
  creado_en timestamptz not null default now()
);
alter table fin_costos_excluidos enable row level security;

-- 4. Precio de venta a las tiendas.
create table if not exists fin_precios_tienda (
  sku_maestro_id uuid not null references skus_maestros(id) on delete cascade,
  tienda text not null check (tienda in ('kenku', 'clicksi')),
  precio numeric(14, 2) not null check (precio >= 0 and precio <= 1000000),
  por uuid references auth.users(id) on delete set null,
  por_nombre text,
  actualizado_en timestamptz not null default now(),
  primary key (sku_maestro_id, tienda)
);
alter table fin_precios_tienda enable row level security;

-- 1. El disparador: sin las comisiones bancarias ni de cambio.
create or replace function fin_costos_hoja_calcular() returns trigger
language plpgsql
set search_path = public
as $$
declare
  q numeric := nullif(new.cantidad, 0);
begin
  if not new.en_hoja_costos then return new; end if;
  -- Las comisiones bancarias y de cambio (asoc_comision_*) son gasto financiero desde la 0995: no entran al costo.
  new.comisiones := case when q is null then 0 else round(new.asoc_otros / q, 6) end;
  new.impuesto := case when q is null then 0 else round(new.asoc_impuesto / q, 6) end;
  new.envio := case when q is null then 0 else round(new.asoc_envio / q, 6) end;
  new.costo_total := coalesce(new.costo_final_manual, round(new.costo_unitario + new.comisiones + new.impuesto + new.envio + new.financiamiento, 6));
  return new;
end;
$$;

-- Recalcula las filas de la hoja que tenían comisiones cargadas (el disparador corre con cualquier update).
update fin_costos_lotes set actualizado_en = actualizado_en
where en_hoja_costos and (asoc_comision_banco_1 > 0 or asoc_comision_banco_2 > 0 or asoc_comision_cambio > 0);

notify pgrst, 'reload schema';

-- Revisión: las filas que tenían comisiones cargadas (su costo total cambió) y que existan las tablas nuevas.
select count(*) filter (where asoc_comision_banco_1 > 0 or asoc_comision_banco_2 > 0 or asoc_comision_cambio > 0) as filas_con_comisiones,
       count(*) filter (where costo_final_manual is not null) as filas_con_costo_final_manual,
       (select count(*) from fin_costos_excluidos) as productos_quitados,
       (select count(*) from fin_precios_tienda) as precios_tienda
from fin_costos_lotes
where en_hoja_costos;
