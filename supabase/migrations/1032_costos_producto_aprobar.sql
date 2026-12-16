-- Costos de producto: aprobar el costo calculado de una compra (pedido de María José, Oceans, 16 dic 2026).
--   1. Cada fila de la hoja puede quedar «aprobada» o «no aprobada» por quien revisa. Al aprobar, el costo calculado
--      (compra + impuestos + envío + otros + financiamiento) se guarda a 2 decimales en `costo_aprobado` y ese es el costo
--      de la fila aunque el cálculo cambie después (una lectura de Compras o de Financiamientos no lo mueve sola; la hoja
--      avisa para aprobarlo de nuevo). El costo final escrito a mano sigue mandando sobre todo.
--   2. La nota de la carga inicial del 26 nov 2026 decía «costo final del Excel de María José»: ese archivo lo armó técnica
--      con las compras que tenían stock ese día, no es el Excel de María José. Se corrige el texto de la nota.
-- Se puede correr de nuevo. Reversa: supabase/rollbacks/1032_rollback.sql

alter table fin_costos_lotes
  add column if not exists aprobacion text,
  add column if not exists costo_aprobado numeric(14, 2),
  add column if not exists aprobado_por uuid references auth.users(id) on delete set null,
  add column if not exists aprobado_por_nombre text,
  add column if not exists aprobado_en timestamptz;

alter table fin_costos_lotes drop constraint if exists fin_costos_lotes_aprobacion;
alter table fin_costos_lotes add constraint fin_costos_lotes_aprobacion
  check (aprobacion is null or (aprobacion = 'no_aprobado' and costo_aprobado is null) or (aprobacion = 'aprobado' and costo_aprobado > 0));

-- El disparador de la 0995, con el costo aprobado entre el manual y el calculado.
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
  new.costo_total := coalesce(
    new.costo_final_manual,
    case when new.aprobacion = 'aprobado' then new.costo_aprobado end,
    round(new.costo_unitario + new.comisiones + new.impuesto + new.envio + new.financiamiento, 6)
  );
  return new;
end;
$$;

-- 2. La nota de la carga inicial.
update fin_costos_lotes
set asoc_nota = replace(
  asoc_nota,
  'Carga inicial: costo final del Excel de María José (26 nov 2026).',
  'Carga inicial del 26 nov 2026: costo final del archivo que armó técnica con las compras que tenían stock ese día (no es el Excel de María José).'
)
where asoc_nota like 'Carga inicial: costo final del Excel de María José (26 nov 2026).%';

notify pgrst, 'reload schema';

-- Revisión: las filas de la carga inicial que siguen con ese costo final sin desglosar, de la más nueva a la más vieja.
-- Las que llegaron en noviembre son las que María José no tenía en su Excel.
select l.linea as compra, s.numero, s.nombre as producto, l.fecha_llegada, l.cantidad, l.costo_unitario as costo_compra, l.costo_final_manual as costo_final
from fin_costos_lotes l
join skus_maestros s on s.id = l.sku_maestro_id
where l.en_hoja_costos and l.costo_final_excel and l.costo_final_manual is not null
order by l.fecha_llegada desc nulls last, l.linea
limit 200;
