-- Comunicación despacho › Solicitud de inventario › Novedades (10 dic 2026, pedido de Jhokser): lo que llegó distinto a lo pedido o con un comentario
-- de despacho, para que inventario lo gestione.
--   * `novedad_cero`: cuando despacho confirma que de un producto llegaron 0, al recibir se borra esa confirmación; aquí queda lo que se dijo.
--   * `novedad_gestion` (qué se hizo), cuándo y quién; `novedad_huella` es lo que se gestionó: si después llega algo distinto, vuelve a quedar pendiente.
--
-- Se puede correr de nuevo sin efecto. Reversa: supabase/rollbacks/1015_rollback.sql

alter table despacho_pedidos_inventario_items add column if not exists novedad_cero jsonb;
alter table despacho_pedidos_inventario_items add column if not exists novedad_gestion text check (novedad_gestion is null or length(novedad_gestion) <= 300);
alter table despacho_pedidos_inventario_items add column if not exists novedad_gestionada_en timestamptz;
alter table despacho_pedidos_inventario_items add column if not exists novedad_gestionada_por_nombre text;
alter table despacho_pedidos_inventario_items add column if not exists novedad_huella text;

notify pgrst, 'reload schema';
