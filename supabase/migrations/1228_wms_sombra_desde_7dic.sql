-- WMS · la «sombra» vuelve a anotar desde el 7 dic 2026 (26 dic 2026, pedido de Hernán). Solo cambia datos.
--
-- Al apagar el descuento automático (24 dic) las tres tiendas quedaron con corte 2099-01-01 y la sombra dejó de revisar pedidos. Aquí se
-- devuelve el corte al conteo del 7 dic. No descuenta nada: el descuento sigue apagado en el código (WMS_ACTIVO_DESDE = null) y las
-- tiendas siguen en 'sombra'.

update wms_tienda_bodega
   set desde = date '2026-12-07', actualizado_en = now()
 where desde = date '2099-01-01' and modo = 'sombra';

-- Revisión: deben salir tres tiendas (Kenku, Nuvo, Oferfy), en sombra y con desde = 2026-12-07.
select u.nombre as tienda, b.nombre as bodega, t.desde, t.modo
from wms_tienda_bodega t
join fin_unidades u on u.id = t.unidad_id
join wms_bodegas b on b.id = t.bodega_id
order by u.nombre;
