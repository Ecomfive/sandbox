-- Reversa de 1280: se pierden las metas por país de Desempeño › Proveeduría (las ventas no cambian).
drop function if exists ordenes_por_estado(uuid, date, date);
drop table if exists desempeno_metas;
notify pgrst, 'reload schema';
