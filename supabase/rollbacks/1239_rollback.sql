-- Reversa de la 1239 (varios archivos por retiro). Los archivos adicionales quedan en el almacén «despacho-retiros», pero dejan de verse.
drop table if exists despacho_retiros_bodega_archivos;
notify pgrst, 'reload schema';
