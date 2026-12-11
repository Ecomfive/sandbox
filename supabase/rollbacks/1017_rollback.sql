-- Reversa de la 1017 (Retiros de bodega). Antes, vaciar el almacén «despacho-retiros» desde Storage si ya tiene archivos.
drop table if exists despacho_retiros_bodega;
delete from storage.buckets where id = 'despacho-retiros';
notify pgrst, 'reload schema';
