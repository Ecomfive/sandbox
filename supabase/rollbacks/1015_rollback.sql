-- Reversa de la 1015: quita el archivo de la factura de cada compra. Los archivos ya subidos quedan en Storage
-- («wms-compras/facturas-compras/») y las copias ya hechas al libro siguen en sus movimientos.
alter table wms_compras drop column if exists factura_ruta;
alter table wms_compras drop column if exists factura_nombre;
alter table wms_compras drop column if exists factura_subida_en;
alter table wms_compras drop column if exists factura_subida_por_nombre;
notify pgrst, 'reload schema';
