-- Reversa de 1236: el margen de cada pedido vuelve a buscar el costo línea por línea (0920, en dólares por la 1223).
create or replace view cli_ordenes_margen
with (security_invoker = true) as
with costo as (
  select orden_id, sum(costo) as costo from ven_lineas_costo group by orden_id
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
