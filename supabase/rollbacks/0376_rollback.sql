-- Reversa de 0376 (pedidos programados). Se pierden las fechas guardadas; las líneas de la cronología quedan.
drop table if exists tienda_programados;
notify pgrst, 'reload schema';
