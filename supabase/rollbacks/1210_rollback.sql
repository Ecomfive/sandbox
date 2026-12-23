-- Reversa de 1210: quita los registros de «reembolso sin retiro» (no mueven inventario) y vuelve a las listas de 1072.
delete from wms_diferencias where origen = 'reembolso_sin_retiro';
drop index if exists wms_diferencias_postventa_unico;
alter table wms_diferencias drop column if exists postventa_item_id;
alter table wms_diferencias drop constraint if exists wms_diferencias_origen_check;
alter table wms_diferencias add constraint wms_diferencias_origen_check
  check (origen in ('recepcion', 'despacho', 'devolucion', 'muestra', 'perdida', 'vencido', 'uso_interno', 'otro'));
alter table wms_diferencias drop constraint if exists wms_diferencias_motivo_check;
alter table wms_diferencias add constraint wms_diferencias_motivo_check
  check (motivo in ('lote_parcial', 'faltante', 'danado', 'de_mas', 'cambiado', 'vencido', 'uso_interno', 'otro'));
