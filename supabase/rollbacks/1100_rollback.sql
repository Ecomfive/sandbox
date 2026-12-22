-- Reversa de la 1100: se quita el resumen «Se vende en» (se vuelve a calcular con el código, sin perder nada).
drop table if exists producto_competencia;
notify pgrst, 'reload schema';
