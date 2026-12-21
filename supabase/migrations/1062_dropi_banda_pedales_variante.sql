-- Corrección de la 1061 (21 dic 2026): la publicación 8405 de Panamá quedó vinculada a «Banda de Ejercicio con Pedales» (#328), que es el producto
-- principal. Pero la compra con costo (ECOM01-0228, US$ 2,26) está en sus variantes (#26 Azul, #27 Morado, #28 Rosa) y un producto principal no
-- toma el costo de sus variantes (la variante toma el del principal). Se pasa a la variante #26: las tres cuestan lo mismo.
-- Solo se toca si la 8405 sigue apuntando al #328. Reversa: supabase/rollbacks/1062_rollback.sql.
update dropi_publicaciones p
set sku_maestro_id = (select s.id from skus_maestros s where s.numero = 26), actualizado_en = now()
where p.pais_id = (select id from paises where codigo = 'PA') and p.dropi_id = '8405'
  and p.sku_maestro_id = (select s.id from skus_maestros s where s.numero = 328);

notify pgrst, 'reload schema';

-- Revisión: la 8405 debe apuntar al producto 26.
select (select s.numero from dropi_publicaciones p join skus_maestros s on s.id = p.sku_maestro_id
        where p.pais_id = (select id from paises where codigo = 'PA') and p.dropi_id = '8405') as producto_de_la_8405;
