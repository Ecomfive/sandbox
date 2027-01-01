-- «Notas del producto» del proveedor (31 dic 2026, pedido de Hernán): una sola nota libre («60 ml, 90 cap, incluye cable USB…») reemplaza el contenido, el peso y las medidas de la 1266, que
-- Shen Zhen no alcanzaba a llenar. La nota y la foto real se piden al pasar de Enviado a cotización a Cotizado; lo que ya está más adelante no se frena.
-- `notas_producto` es lo que escribió; `notas_producto_es`, su traducción si la escribió en chino (la usan Compras y Prepublicación).
-- Las seis columnas de la 1266 quedan sin uso y vacías: no se quitan aquí porque la versión publicada todavía las lee.
-- Solo agrega columnas a `proveedor_pedidos`, que ya está protegida por espacio: no hace falta `espacio_proteger`.
-- Se puede correr más de una vez. Reversa: supabase/rollbacks/1278_rollback.sql
alter table proveedor_pedidos
  add column if not exists notas_producto text check (char_length(notas_producto) between 1 and 600),
  add column if not exists notas_producto_es text;

notify pgrst, 'reload schema';

-- Revisión: debe decir «QUEDÓ».
select
  case when count(*) = 2 then 'QUEDÓ: notas del producto del proveedor' else 'FALTA: vuelve a correrla' end as resultado,
  count(*) as columnas_de_2,
  (select count(*) from proveedor_pedidos where visible and etapa = 'por_cotizar') as pedidos_por_cotizar
from information_schema.columns
where table_schema = 'public' and table_name = 'proveedor_pedidos' and column_name in ('notas_producto', 'notas_producto_es');
