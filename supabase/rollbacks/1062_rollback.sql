-- Reversa de 1062: la 8405 vuelve al producto principal #328.
update dropi_publicaciones p
set sku_maestro_id = (select s.id from skus_maestros s where s.numero = 328), actualizado_en = now()
where p.pais_id = (select id from paises where codigo = 'PA') and p.dropi_id = '8405'
  and p.sku_maestro_id = (select s.id from skus_maestros s where s.numero = 26);
notify pgrst, 'reload schema';
