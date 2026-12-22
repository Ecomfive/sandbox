-- Pedidos de despacho: de qué bodega sale cada producto queda guardado (22 dic 2026). Antes la bodega y la cantidad que elegía inventario solo vivían en la pantalla: al recargar
-- volvía la sugerida. No mueve inventario. Se puede correr de nuevo sin efecto. Reversa: supabase/rollbacks/1071_rollback.sql

alter table despacho_pedidos_inventario_items add column if not exists salida_elegida jsonb;

notify pgrst, 'reload schema';

-- Revisión: debe decir «salida elegida lista».
select case when count(*) = 1 then 'salida elegida lista' else 'FALTA la columna' end as revision
from information_schema.columns
where table_name = 'despacho_pedidos_inventario_items' and column_name = 'salida_elegida';
