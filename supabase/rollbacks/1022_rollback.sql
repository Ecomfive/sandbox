-- Reversa de la 1022: quita la pareja línea ↔ línea (pagos de tarjeta). Las líneas conciliadas así vuelven a pendiente.
update conc_lineas set estado = 'pendiente', conciliada_en = null, conciliada_por = null
  where id in (select linea_id from conc_pares where clase = 'tarjeta' and estado = 'confirmado');
delete from conc_pares where clase = 'tarjeta';
drop index if exists conc_pares_linea_par_una_vez;
drop index if exists conc_pares_sin_repetir;
alter table conc_pares drop constraint if exists conc_pares_clase_check;
alter table conc_pares drop constraint if exists conc_pares_partes_check;
alter table conc_pares drop column if exists linea_par_id;
alter table conc_pares add constraint conc_pares_clase_check check (clase in ('movimiento', 'cobro', 'orden', 'delivery', 'retiro', 'pago_compra', 'pago_financiamiento'));
alter table conc_pares add constraint conc_pares_partes_check check (
  (case clase
    when 'movimiento' then movimiento_id is not null
    when 'cobro' then cobro_id is not null
    when 'orden' then orden_id is not null
    when 'delivery' then del_repartidor_id is not null and del_semana is not null
    when 'retiro' then retiro_id is not null
    when 'pago_compra' then pago_compra_id is not null
    when 'pago_financiamiento' then pago_financiamiento_id is not null
    else false
  end)
  and num_nonnulls(movimiento_id, cobro_id, orden_id, del_repartidor_id, retiro_id, pago_compra_id, pago_financiamiento_id) = 1
);
create unique index if not exists conc_pares_sin_repetir on conc_pares (
  linea_id,
  coalesce(movimiento_id::text, cobro_id::text, orden_id::text, retiro_id::text, pago_compra_id::text, pago_financiamiento_id::text, del_repartidor_id::text || '|' || (del_semana - date '2000-01-01')::text || '|' || coalesce(del_unidad_id::text, ''))
) where estado <> 'descartado';
notify pgrst, 'reload schema';
