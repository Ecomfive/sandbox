-- 1243 · Solicitud de inventario: «Productos nuevos» (28 dic 2026, pedido de Dinora vía Jhokser).
-- Reversa: supabase/rollbacks/1243_rollback.sql. Se puede correr dos veces.
--
-- Inventario también hace pedidos hacia despacho: lo que recién llega y se lleva a despacho, para que despacho confirme lo que llegó y reporte novedades (falta o sobra algo).
-- Es el mismo pedido de siempre (solicitud → en proceso → enviado → recibido); la columna dice quién lo originó: 'solicitud' = lo pidió despacho, 'nuevos' = lo manda inventario.
set local lock_timeout = '5s';

alter table despacho_pedidos_inventario add column if not exists tipo text not null default 'solicitud';
alter table despacho_pedidos_inventario drop constraint if exists despacho_pedidos_inventario_tipo_check;
alter table despacho_pedidos_inventario add constraint despacho_pedidos_inventario_tipo_check check (tipo in ('solicitud', 'nuevos'));

notify pgrst, 'reload schema';

select case
  when exists (select 1 from information_schema.columns where table_name = 'despacho_pedidos_inventario' and column_name = 'tipo')
  then 'quedó: pedidos de inventario con tipo (solicitud o productos nuevos)'
  else 'NO quedó: revisa el error de arriba'
end as resultado;
