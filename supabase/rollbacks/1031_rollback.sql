-- Deshace 1031 (solo si no hay filas con fuente 'competencia').
drop index if exists wms_seleccion_productos_competencia_uidx;
alter table wms_seleccion_productos drop column if exists competencia_clave;
delete from wms_fuente_correlativos where fuente = 'competencia';
alter table wms_seleccion_productos drop constraint if exists wms_seleccion_productos_fuente_check;
alter table wms_seleccion_productos add constraint wms_seleccion_productos_fuente_check
  check (fuente in ('drop_killer', 'tu_winner', 'scraping_proveedores', 'manual', 'sugerencia_cliente'));
alter table wms_fuente_correlativos drop constraint if exists wms_fuente_correlativos_fuente_check;
alter table wms_fuente_correlativos add constraint wms_fuente_correlativos_fuente_check
  check (fuente in ('drop_killer', 'tu_winner', 'scraping_proveedores', 'manual', 'sugerencia_cliente'));
notify pgrst, 'reload schema';
