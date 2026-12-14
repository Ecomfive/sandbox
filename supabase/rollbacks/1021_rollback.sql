-- Reversa de 1021 (catálogo de destinos y etiquetas de Compras). MELI no vuelve a las 2 compras (queda en su Actividad).
drop trigger if exists wms_compras_catalogos on wms_compras;
drop function if exists wms_compras_catalogos();
delete from wms_compras_tiendas where color is null;
delete from wms_compras_etiquetas where color is null;
alter table wms_compras_tiendas alter column color set not null;
alter table wms_compras_etiquetas alter column color set not null;
alter table wms_compras_tiendas drop column if exists orden;
alter table wms_compras_tiendas drop column if exists paises;
notify pgrst, 'reload schema';
