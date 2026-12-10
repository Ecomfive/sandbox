-- Reversa de 1012 · Conciliación bancaria: pagos de compras. Quita los vínculos con pagos de compras (las líneas vuelven a
-- pendiente al recalcular). El desglose ya creado en el libro (origen_clave «conc-pago:…») y los dos tipos se conservan.
delete from conc_pares where clase in ('pago_compra', 'pago_financiamiento');
drop index if exists conc_pares_pago_compra_una_vez;
drop index if exists conc_pares_pago_financiamiento_una_vez;
drop index if exists conc_pares_sin_repetir;
alter table conc_pares drop constraint if exists conc_pares_clase_check;
alter table conc_pares drop constraint if exists conc_pares_partes_check;
alter table conc_pares add constraint conc_pares_clase_check check (clase in ('movimiento', 'cobro', 'orden', 'delivery', 'retiro'));
alter table conc_pares add constraint conc_pares_partes_check check (
  (clase = 'movimiento' and movimiento_id is not null and cobro_id is null and orden_id is null and del_repartidor_id is null and retiro_id is null)
  or (clase = 'cobro' and cobro_id is not null and movimiento_id is null and orden_id is null and del_repartidor_id is null and retiro_id is null)
  or (clase = 'orden' and orden_id is not null and movimiento_id is null and cobro_id is null and del_repartidor_id is null and retiro_id is null)
  or (clase = 'delivery' and del_repartidor_id is not null and del_semana is not null and movimiento_id is null and cobro_id is null and orden_id is null and retiro_id is null)
  or (clase = 'retiro' and retiro_id is not null and movimiento_id is null and cobro_id is null and orden_id is null and del_repartidor_id is null)
);
alter table conc_pares drop column if exists pago_compra_id;
alter table conc_pares drop column if exists pago_financiamiento_id;
create unique index if not exists conc_pares_sin_repetir on conc_pares (
  linea_id,
  coalesce(movimiento_id::text, cobro_id::text, orden_id::text, retiro_id::text, del_repartidor_id::text || '|' || (del_semana - date '2000-01-01')::text || '|' || coalesce(del_unidad_id::text, ''))
) where estado <> 'descartado';
notify pgrst, 'reload schema';
-- Los tres tipos de importación vuelven a su nombre de antes.
update fin_tipos set nombre = 'Importación - Compra de mercancia' where nombre = 'Importación - Pago directo al proveedor';
update fin_tipos set nombre = 'Importación - Compra de mercancia FINANCIAMIENTO' where nombre = 'Importación - Pagado por financista';
update fin_tipos set nombre = 'Importación - Compra de mercancia PAGO PRESTAMO' where nombre = 'Importación - Devolución al financista';
