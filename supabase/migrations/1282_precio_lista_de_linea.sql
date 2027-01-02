-- Pedidos de tienda: el precio de lista de cada línea, como lo muestra Shopify (2 ene 2027, pedido de Jhokser: en NV2301 de Nuvo Costa Rica Shopify decía ₡19.900 y ₡15.900 y la ficha
-- ₡13.785,47 y ₡11.014,53; el total sí coincidía). `ven_orden_lineas.precio` es el precio por unidad YA con su parte de los descuentos del pedido (la Reportería lo usa para el margen)
-- y no se toca: esta columna guarda el precio de lista, para que la ficha diga lo mismo que Shopify. Se llena al leer el pedido y, para los de diciembre, con la pasada de `rellenarPrecios`.
-- Se puede correr más de una vez. Reversa: supabase/rollbacks/1282_rollback.sql
alter table ven_orden_lineas add column if not exists precio_lista numeric(14, 2) check (precio_lista is null or precio_lista >= 0);

select 'quedó: precio de lista de cada línea' as resultado
where exists (select 1 from information_schema.columns where table_name = 'ven_orden_lineas' and column_name = 'precio_lista');
