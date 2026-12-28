-- Guías de Servientrega con varios pedidos en la factura (28 dic 2026, pedido de Jhokser): despacho a veces junta dos pedidos del mismo cliente en una sola guía y escribe los dos
-- números en la «Factura» de SISCORE («#45800,#45802»). `tienda_guias.orden_id` guarda un solo pedido; `otras_ordenes` guarda los demás de esa guía, para que el estado de la
-- guía (entregada, devuelta, con novedad) llegue a todos. Lo llena `unirGuiasPorFactura`. Reversa: `supabase/rollbacks/1248_rollback.sql`.

alter table tienda_guias add column if not exists otras_ordenes uuid[] not null default '{}';
create index if not exists tienda_guias_otras_ordenes on tienda_guias using gin (otras_ordenes);

notify pgrst, 'reload schema';

select case
  when exists (select 1 from information_schema.columns where table_name = 'tienda_guias' and column_name = 'otras_ordenes')
  then 'quedó: guías con varios pedidos'
  else 'NO quedó: revisa el error de arriba'
end as resultado;
