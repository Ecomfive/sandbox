-- WMS · corte en el conteo del 7 dic 2026 y las otras tiendas en sombra (22 dic 2026, decisión de Hernán: «Conteo del 7 dic»).
--
--   * Kenku pasa de contar desde el 21 dic a contar desde el 7 dic (el día del último conteo general de Despacho Plaza 100).
--   * Nuvo y Oferfy (Panamá) entran en modo sombra sobre la misma bodega, también desde el 7 dic. Solo anota: no toca el inventario.
--     Falta que Yiletsi confirme que despachan de Despacho Plaza 100.
--   * ClickSi no entra todavía: sus pedidos no tienen fase (todavía no están en el ciclo de pedidos).
-- Nada descuenta: las tres siguen en 'sombra'. Pasar a 'activo' lo decide Hernán desde Inventario › Salidas por venta.

update wms_tienda_bodega
   set desde = date '2026-12-07', actualizado_en = now()
 where unidad_id = 'ed450605-35e7-4153-8474-8c87a0a90560' and modo = 'sombra';

insert into wms_tienda_bodega (unidad_id, bodega_id, desde, modo, creado_por)
select u.id, b.id, date '2026-12-07', 'sombra', 'Hernán (22 dic 2026)'
from fin_unidades u, wms_bodegas b
where u.id in ('32b50711-1498-4d91-a006-4d7b469b228c', '026ee6f2-7989-4f98-88e6-e802e3230f5d')
  and b.nombre = 'Despacho Plaza 100'
on conflict (unidad_id) do nothing;

-- Revisión: deben salir tres tiendas (Kenku, Nuvo, Oferfy), las tres en sombra y con desde = 2026-12-07.
select u.nombre as tienda, b.nombre as bodega, t.desde, t.modo
from wms_tienda_bodega t
join fin_unidades u on u.id = t.unidad_id
join wms_bodegas b on b.id = t.bodega_id
order by u.nombre;
