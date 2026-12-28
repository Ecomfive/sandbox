-- 1236: Clientes y marketing vuelve a abrir (28 dic 2026).
--
-- `cli_ordenes_margen` seguía leyendo `ven_lineas_costo`, que busca el producto y el costo una vez por cada línea vendida: con todas las ventas pasaba de los 8 segundos
-- con que la base corta, y la pantalla decía que faltaba la migración 0920. Ahora lee `ven_lineas_costo_todas` (1224 y 1233), que los busca todos de una vez.
-- Ningún costo cambia: es la misma regla. No toca ningún dato. Se puede correr más de una vez.

create or replace view cli_ordenes_margen
with (security_invoker = true) as
with costo as (
  select orden_id, sum(costo) as costo from ven_lineas_costo_todas group by orden_id
)
select
  o.id as orden_id,
  co.cliente_id,
  co.calidad,
  o.unidad_id,
  o.fecha,
  o.periodo,
  o.estado_entrega,
  o.estado_entrega = 'entregada' as entregada,
  case when o.estado_entrega = 'entregada' then o.total else 0 end as ventas,
  case when o.estado_entrega = 'entregada' then coalesce(c.costo, 0) else 0 end as costo_mercancia,
  o.costo_envio,
  (case when o.estado_entrega = 'entregada' then o.total - coalesce(c.costo, 0) else 0 end) - o.costo_envio as margen
from ven_ordenes_usd o
left join cli_cliente_ordenes co on co.orden_id = o.id
left join costo c on c.orden_id = o.id;

notify pgrst, 'reload schema';

-- Revisión: 1 fila «ok», con los pedidos que lee la pantalla.
select 'Clientes y marketing' as que,
  case when pg_get_viewdef('cli_ordenes_margen'::regclass) ~ 'ven_lineas_costo_todas' then 'ok' else 'FALTA' end as resultado,
  (select count(*) from cli_ordenes_margen) as pedidos;
