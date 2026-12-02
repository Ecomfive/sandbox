-- Reversa de 0995 (Costos de producto: comisiones fuera del costo, financiamiento a mano, productos quitados y precios a tiendas).
-- Devuelve las filas quitadas a la hoja, vuelve a sumar las comisiones al costo y pasa el financiamiento a mano a «ninguno».

update fin_costos_lotes set en_hoja_costos = true, excluido_en = null where excluido_en is not null;
alter table fin_costos_lotes drop column if exists excluido_en;
drop table if exists fin_costos_excluidos;
drop table if exists fin_precios_tienda;

update fin_costos_lotes set financiamiento_tipo = 'ninguno' where financiamiento_tipo = 'manual';
alter table fin_costos_lotes drop constraint if exists fin_costos_lotes_financiamiento_tipo;
alter table fin_costos_lotes add constraint fin_costos_lotes_financiamiento_tipo
  check (financiamiento_tipo is null or financiamiento_tipo in ('real', 'estimado', 'ninguno'));

create or replace function fin_costos_hoja_calcular() returns trigger
language plpgsql
set search_path = public
as $$
declare
  q numeric := nullif(new.cantidad, 0);
begin
  if not new.en_hoja_costos then return new; end if;
  new.comisiones := case when q is null then 0 else round((new.asoc_comision_banco_1 + new.asoc_comision_banco_2 + new.asoc_comision_cambio + new.asoc_otros) / q, 6) end;
  new.impuesto := case when q is null then 0 else round(new.asoc_impuesto / q, 6) end;
  new.envio := case when q is null then 0 else round(new.asoc_envio / q, 6) end;
  new.costo_total := coalesce(new.costo_final_manual, round(new.costo_unitario + new.comisiones + new.impuesto + new.envio + new.financiamiento, 6));
  return new;
end;
$$;

update fin_costos_lotes set actualizado_en = actualizado_en
where en_hoja_costos and (asoc_comision_banco_1 > 0 or asoc_comision_banco_2 > 0 or asoc_comision_cambio > 0);

notify pgrst, 'reload schema';
