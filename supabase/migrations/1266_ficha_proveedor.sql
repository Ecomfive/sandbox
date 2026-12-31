-- Foto real y especificaciones que anota el proveedor (30 dic 2026, pedido de Hernán): mientras el pedido está en producción, Shen Zhen sube la foto real del producto y anota el contenido
-- neto, el peso y las medidas de una unidad con su empaque, que es lo que pide Dropi. Sin eso no puede marcar el pedido como enviado (lo revisa `aplicarEnvio`).
-- La foto ya tenía su columna (`foto_real_ruta`) y además queda en `wms_compras.foto_url` («Foto real» de Compras). El disparador `proveedor_sincronizar` no toca estas columnas.
-- Solo agrega columnas a `proveedor_pedidos`, que ya está protegida por espacio: no hace falta `espacio_proteger`.
-- Se puede correr más de una vez. Reversa: supabase/rollbacks/1266_rollback.sql
alter table proveedor_pedidos
  add column if not exists contenido_cantidad numeric(10, 2) check (contenido_cantidad > 0),
  add column if not exists contenido_unidad text check (contenido_unidad in ('ml', 'g', 'kg', 'capsulas', 'softgels', 'tabletas', 'gomitas', 'sobres', 'parches', 'piezas')),
  add column if not exists peso_g numeric(10, 2) check (peso_g > 0),
  add column if not exists largo_cm numeric(8, 2) check (largo_cm > 0),
  add column if not exists ancho_cm numeric(8, 2) check (ancho_cm > 0),
  add column if not exists alto_cm numeric(8, 2) check (alto_cm > 0);

notify pgrst, 'reload schema';

-- Revisión: debe decir «QUEDÓ».
select
  case when count(*) = 6 then 'QUEDÓ: foto real y especificaciones del proveedor' else 'FALTA: vuelve a correrla' end as resultado,
  count(*) as columnas_de_6,
  (select count(*) from proveedor_pedidos where visible and etapa = 'produccion') as pedidos_en_produccion
from information_schema.columns
where table_schema = 'public' and table_name = 'proveedor_pedidos' and column_name in ('contenido_cantidad', 'contenido_unidad', 'peso_g', 'largo_cm', 'ancho_cm', 'alto_cm');
