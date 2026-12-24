-- Reversa de 1214: quita la función y los registros de «baja total» (los movimientos que hicieron quedan en el libro, que no se edita) y vuelve a las listas de 1210.
drop function if exists wms_baja_total(jsonb, text, uuid, text);
delete from wms_diferencias where origen = 'baja_total';
alter table wms_diferencias drop constraint if exists wms_diferencias_origen_check;
alter table wms_diferencias add constraint wms_diferencias_origen_check
  check (origen in ('recepcion', 'despacho', 'devolucion', 'muestra', 'perdida', 'vencido', 'uso_interno', 'otro', 'reembolso_sin_retiro'));
alter table wms_diferencias drop constraint if exists wms_diferencias_motivo_check;
alter table wms_diferencias add constraint wms_diferencias_motivo_check
  check (motivo in ('lote_parcial', 'faltante', 'danado', 'de_mas', 'cambiado', 'vencido', 'uso_interno', 'otro', 'sin_retiro'));
