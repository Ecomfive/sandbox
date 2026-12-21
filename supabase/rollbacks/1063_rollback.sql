-- Reversa de 1063_reporteria_costos_rapido.sql: quita la función. La Reportería vuelve sola a leer `ven_lineas_costo` (más lenta, mismos números).
drop function if exists ven_reporteria_costos(uuid[], date);
notify pgrst, 'reload schema';
