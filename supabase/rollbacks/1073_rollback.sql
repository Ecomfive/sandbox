-- Reversa de 1073_recepcion_correcciones.sql. No deshace los ajustes de inventario que ya se hicieron (quedan en el libro de movimientos).
drop function if exists wms_corregir_recepcion(uuid, integer, text, uuid, text);
delete from compras_avisos_destinatarios where evento = 'recepcion_corregida';
alter table compras_avisos_destinatarios drop constraint if exists compras_avisos_destinatarios_evento_check;
alter table compras_avisos_destinatarios add constraint compras_avisos_destinatarios_evento_check
  check (evento in ('llegada_puerto', 'llegada_bodega', 'pago_adelantado', 'novedad_servientrega'));
drop table if exists wms_recepcion_correcciones;
notify pgrst, 'reload schema';
