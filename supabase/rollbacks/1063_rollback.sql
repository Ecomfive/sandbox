-- Reversa de 1063: quita las tablas de salidas por venta del WMS (las salidas ya descontadas del inventario quedan en el libro wms_movimientos).
drop table if exists wms_venta_control;
drop table if exists wms_tienda_bodega;
notify pgrst, 'reload schema';
