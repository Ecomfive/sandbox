-- Reversa de 1032_costos_producto_aprobar.sql: el disparador vuelve al de la 0995 y se quitan las columnas de aprobación.
-- Las filas aprobadas vuelven a su costo calculado (6 decimales). La nota corregida de la carga inicial no se devuelve.

create or replace function fin_costos_hoja_calcular() returns trigger
language plpgsql
set search_path = public
as $$
declare
  q numeric := nullif(new.cantidad, 0);
begin
  if not new.en_hoja_costos then return new; end if;
  new.comisiones := case when q is null then 0 else round(new.asoc_otros / q, 6) end;
  new.impuesto := case when q is null then 0 else round(new.asoc_impuesto / q, 6) end;
  new.envio := case when q is null then 0 else round(new.asoc_envio / q, 6) end;
  new.costo_total := coalesce(new.costo_final_manual, round(new.costo_unitario + new.comisiones + new.impuesto + new.envio + new.financiamiento, 6));
  return new;
end;
$$;

alter table fin_costos_lotes drop constraint if exists fin_costos_lotes_aprobacion;
update fin_costos_lotes set actualizado_en = actualizado_en where en_hoja_costos and aprobacion = 'aprobado';
alter table fin_costos_lotes
  drop column if exists aprobacion,
  drop column if exists costo_aprobado,
  drop column if exists aprobado_por,
  drop column if exists aprobado_por_nombre,
  drop column if exists aprobado_en;

notify pgrst, 'reload schema';
